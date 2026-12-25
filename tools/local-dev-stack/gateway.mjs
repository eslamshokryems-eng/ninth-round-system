#!/usr/bin/env node
/**
 * LOCAL DEV ONLY — a small stand-in for the two Supabase HTTP services the
 * web app talks to, so the REAL application can be run and operated against
 * the REAL migrations on a plain local PostgreSQL server, with no Docker and
 * no network access to a Supabase project.
 *
 *   /auth/v1/*   a minimal GoTrue: password sign-in, token refresh, get user,
 *                sign out, and the admin users calls /api/staff/* makes
 *                (create, get, set password, delete; service role only).
 *   /rest/v1/*   a minimal PostgREST: table/view reads with the subset of the
 *                query grammar this application actually uses, and RPC calls.
 *
 * It has NO security value and must never be pointed at real data:
 *   * the JWT secret is a constant in this file;
 *   * passwords are a salted SHA-256, matching 10_seed_demo.sql;
 *   * nothing is rate-limited and CORS is wide open.
 *
 * What makes it worth having is that it does NOT fake the database. Every
 * request runs against the real local database, inside a transaction, as the
 * real client role, with request.jwt.claims set exactly as PostgREST sets it:
 *
 *     begin;
 *       set local role authenticated;
 *       set local request.jwt.claims = '{"sub":"...","role":"authenticated"}';
 *       <the query>
 *     commit;
 *
 * so auth.uid(), auth_role(), every RLS policy and every SECURITY DEFINER
 * RPC behave here exactly as they do in production. A screen that works
 * against this gateway is a screen that worked against the real policies.
 *
 * Zero dependencies on purpose: it shells out to `psql` and signs tokens with
 * node:crypto, so there is nothing to install and nothing added to the repo's
 * lockfile.
 *
 * Usage:  node gateway.mjs            (listens on 54321)
 *         PORT=5555 node gateway.mjs
 */
import http from "node:http";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { writeFileSync, mkdtempSync, chmodSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT ?? 54321);
const DB = process.env.LOCAL_DB ?? "ninth_round_local";
const JWT_SECRET = "local-dev-only-not-a-secret";
const ACCESS_TOKEN_TTL_SECONDS = 3600;
const SQL_DIR = mkdtempSync(join(tmpdir(), "ninth-gateway-"));
// mkdtemp creates the directory 0700, which the `postgres` OS user cannot
// traverse, so psql would fail with "Permission denied" on every query file.
chmodSync(SQL_DIR, 0o755);
// psql needs to read the files we hand it, and on this box it runs as the
// `postgres` OS user via `su`.
const PSQL_AS_POSTGRES = process.getuid?.() === 0;

let sqlFileCounter = 0;

// ---------------------------------------------------------------------------
// psql plumbing
// ---------------------------------------------------------------------------

/** Runs one SQL script and returns its single-value output, or throws. */
async function runSql(sql) {
  const file = join(SQL_DIR, `q${++sqlFileCounter}.sql`);
  writeFileSync(file, sql, { mode: 0o644 });
  const args = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", DB, "-f", file];
  try {
    const { stdout } = PSQL_AS_POSTGRES
      ? await execFileAsync("su", ["postgres", "-c", `psql ${args.map(shellQuote).join(" ")}`], { maxBuffer: 64 * 1024 * 1024 })
      : await execFileAsync("psql", args, { maxBuffer: 64 * 1024 * 1024 });
    return stdout.trim();
  } catch (e) {
    throw new SqlError(String(e.stderr ?? e.message ?? e));
  }
}

function shellQuote(s) {
  return `'${String(s).replaceAll("'", "'\\''")}'`;
}

class SqlError extends Error {
  constructor(raw) {
    const m = /ERROR:\s+(.*)/.exec(raw);
    super(m ? m[1].trim() : raw.trim());
    this.raw = raw;
    const code = /ERROR:\s+(?:.*\n)?.*?\n?.*?SQLSTATE[^0-9A-Z]*([0-9A-Z]{5})/.exec(raw);
    this.sqlstate = code ? code[1] : /permission denied/i.test(raw) ? "42501" : "P0001";
  }
}

/** A dollar-quoting tag that cannot appear inside `value`. */
function dq(value) {
  const s = String(value);
  let tag = "v";
  while (s.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${s}$${tag}$`;
}

function lit(value, type) {
  if (value === null || value === undefined) return type ? `null::${type}` : "null";
  // A JSON array sent for an ARRAY-typed parameter (uuid[], text[]) is a
  // Postgres array literal, exactly as PostgREST treats it — not jsonb.
  if (type && type.endsWith("[]") && Array.isArray(value)) {
    const items = value.map((v) => `"${String(v).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`).join(",");
    return `${dq(`{${items}}`)}::${type}`;
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "object") return `${dq(JSON.stringify(value))}::jsonb`;
  return type ? `${dq(value)}::${type}` : dq(value);
}

/** Wraps a query so it runs as the request's role, with PostgREST's GUCs. */
function asRequest(claims, body) {
  const role = claims?.role ?? "anon";
  const roleName = role === "service_role" ? "service_role" : role === "authenticated" ? "authenticated" : "anon";
  return [
    "begin;",
    `set local role ${roleName};`,
    `set local request.jwt.claims = ${dq(JSON.stringify(claims ?? { role: "anon" }))};`,
    body,
    "commit;",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Catalog: function signatures and foreign keys, read once at startup.
// ---------------------------------------------------------------------------
let FUNCTIONS = new Map();
let FOREIGN_KEYS = new Map(); // "child->parent" -> {childColumn, parentColumn}
const FOREIGN_KEYS_BY_NAME = new Map(); // constraint name -> same record

async function loadCatalog() {
  // Argument names, types and modes come from the catalog rather than from
  // parsing pg_get_function_identity_arguments: a TABLE-returning function
  // lists its OUT columns in proargnames too, and only proargmodes says
  // which entries are real inputs.
  const fnJson = await runSql(`
    select coalesce(json_agg(json_build_object(
      'name', f.proname,
      'retset', f.proretset,
      'isvoid', f.rettype = 'void',
      'args', f.args
    )), '[]'::json)::text
    from (
      select p.proname, p.proretset, pg_get_function_result(p.oid) as rettype,
             coalesce((
               select json_agg(json_build_object('name', a.name, 'type', format_type(a.atype, null)) order by a.ord)
               from unnest(
                      coalesce(p.proargnames, array[]::text[]),
                      coalesce(p.proallargtypes, p.proargtypes::oid[]),
                      coalesce(p.proargmodes,
                               array_fill('i'::"char", array[coalesce(array_length(p.proargnames, 1), 0)]))
                    ) with ordinality as a(name, atype, amode, ord)
               where a.amode in ('i', 'b') and a.name is not null and a.name <> ''
             ), '[]'::json) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prokind = 'f'
    ) f;
  `);
  for (const f of JSON.parse(fnJson)) {
    // Keep the LAST definition seen for an overloaded name only if it has the
    // most arguments — the app always calls the fullest signature.
    const prev = FUNCTIONS.get(f.name);
    if (!prev || f.args.length > prev.args.length) FUNCTIONS.set(f.name, f);
  }

  const fkJson = await runSql(`
    select coalesce(json_agg(json_build_object(
      'child', c.relname, 'parent', pc.relname, 'name', k.conname,
      'childColumn', ca.attname, 'parentColumn', pa.attname
    )), '[]'::json)::text
    from pg_constraint k
    join pg_class c  on c.oid  = k.conrelid
    join pg_class pc on pc.oid = k.confrelid
    join pg_attribute ca on ca.attrelid = k.conrelid  and ca.attnum = k.conkey[1]
    join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = k.confkey[1]
    where k.contype = 'f' and array_length(k.conkey, 1) = 1;
  `);
  for (const fk of JSON.parse(fkJson)) {
    FOREIGN_KEYS.set(`${fk.child}->${fk.parent}`, fk);
    FOREIGN_KEYS_BY_NAME.set(fk.name, fk); // PostgREST's `target!constraint_name(...)` disambiguation hint
  }
  console.log(`[gateway] catalog: ${FUNCTIONS.size} functions, ${FOREIGN_KEYS.size} single-column foreign keys`);
}

// ---------------------------------------------------------------------------
// JWT (HS256)
// ---------------------------------------------------------------------------
const b64url = (buf) => Buffer.from(buf).toString("base64url");

function signJwt(payload) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token) {
  if (!token || token.split(".").length !== 3) return null;
  const [header, body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return { ...payload, expired: true };
    return payload;
  } catch {
    return null;
  }
}

export const ANON_KEY = signJwt({ role: "anon", iss: "ninth-round-local-gateway" });
export const SERVICE_ROLE_KEY = signJwt({ role: "service_role", iss: "ninth-round-local-gateway" });

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
function hashPassword(password, salt) {
  return `sha256$${salt}$${crypto.createHash("sha256").update(`${salt}:${password}`).digest("hex")}`;
}

async function findUserByEmail(email) {
  const json = await runSql(
    `select coalesce(to_json(u), 'null')::text from (
       select id, email, encrypted_password, raw_user_meta_data, created_at
       from auth.users where lower(email) = lower(${dq(email)}) limit 1
     ) u;`,
  );
  return JSON.parse(json || "null");
}

async function findUserById(id) {
  const json = await runSql(
    `select coalesce(to_json(u), 'null')::text from (
       select id, email, raw_user_meta_data, created_at
       from auth.users where id = ${dq(id)}::uuid limit 1
     ) u;`,
  );
  return JSON.parse(json || "null");
}

function publicUser(row) {
  return {
    id: row.id,
    aud: "authenticated",
    role: "authenticated",
    email: row.email,
    email_confirmed_at: row.created_at,
    phone: "",
    confirmed_at: row.created_at,
    last_sign_in_at: new Date().toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: row.raw_user_meta_data ?? {},
    identities: [],
    created_at: row.created_at,
    updated_at: row.created_at,
    is_anonymous: false,
  };
}

function makeSession(row) {
  const now = Math.floor(Date.now() / 1000);
  const access_token = signJwt({
    sub: row.id,
    email: row.email,
    role: "authenticated",
    aud: "authenticated",
    iat: now,
    exp: now + ACCESS_TOKEN_TTL_SECONDS,
    iss: "ninth-round-local-gateway",
  });
  return {
    access_token,
    token_type: "bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    expires_at: now + ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: `local-refresh-${row.id}`,
    user: publicUser(row),
  };
}

// ---------------------------------------------------------------------------
// PostgREST query translation
// ---------------------------------------------------------------------------
const OPERATORS = {
  eq: (c, v) => `${c} = ${dq(v)}`,
  neq: (c, v) => `${c} <> ${dq(v)}`,
  gt: (c, v) => `${c} > ${dq(v)}`,
  gte: (c, v) => `${c} >= ${dq(v)}`,
  lt: (c, v) => `${c} < ${dq(v)}`,
  lte: (c, v) => `${c} <= ${dq(v)}`,
  like: (c, v) => `${c} like ${dq(v)}`,
  ilike: (c, v) => `${c} ilike ${dq(v)}`,
  is: (c, v) =>
    v === "null" ? `${c} is null`
      : v === "true" ? `${c} is true`
      : v === "false" ? `${c} is false`
      : `${c} is ${dq(v)}`,
  in: (c, v) => {
    const inner = v.replace(/^\(/, "").replace(/\)$/, "");
    const items = inner.length === 0 ? [] : splitTopLevel(inner).map((s) => dq(stripQuotes(s)));
    return items.length === 0 ? "false" : `${c} in (${items.join(", ")})`;
  },
};

/** One PostgREST filter, `op.operand` or negated `not.op.operand`. */
function filterSql(relation, key, value) {
  // PostgREST logical OR: or=(col.op.value,col.op.value,...) — used by the Members search and its Excel export.
  if (key === "or") {
    const inner = /^\((.*)\)$/s.exec(value);
    if (!inner) throw new SqlError(`ERROR:  the local gateway does not understand the filter "or=${value}"`);
    const parts = splitTopLevel(inner[1]).map((part) => {
      const m = /^([a-z_][a-z0-9_]*)\.(.*)$/s.exec(part.trim());
      if (!m) throw new SqlError(`ERROR:  the local gateway does not understand the filter "or=${value}"`);
      return filterSql(relation, m[1], m[2]);
    });
    return `(${parts.join(" or ")})`;
  }
  let negate = false;
  let rest = value;
  if (rest.startsWith("not.")) { negate = true; rest = rest.slice(4); }
  const match = /^([a-z]+)\.(.*)$/s.exec(rest);
  if (!match) throw new SqlError(`ERROR:  the local gateway does not understand the filter "${key}=${value}"`);
  const [, op, operand] = match;
  const build = OPERATORS[op];
  if (!build) throw new SqlError(`ERROR:  the local gateway does not implement the PostgREST operator "${op}" (used on "${key}")`);
  const sql = build(`${ident(relation)}.${ident(key)}`, operand);
  return negate ? `not (${sql})` : sql;
}

function stripQuotes(s) {
  const t = s.trim();
  return t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
}

/** Splits on commas that are not inside quotes or parentheses. */
function splitTopLevel(s) {
  const out = [];
  let depth = 0, quoted = false, current = "";
  for (const ch of s) {
    if (ch === '"') { quoted = !quoted; current += ch; continue; }
    if (!quoted && ch === "(") depth++;
    if (!quoted && ch === ")") depth--;
    if (!quoted && ch === "," && depth === 0) { out.push(current); current = ""; continue; }
    current += ch;
  }
  if (current.trim() !== "") out.push(current);
  return out;
}

function ident(name) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new SqlError(`ERROR:  unsupported identifier "${name}"`);
  return `"${name}"`;
}

/**
 * Parses a PostgREST `select=` into plain columns and embeds (recursive). An embed is to-one (this relation holds the
 * foreign key: child -> parent) or to-many (the target holds a foreign key to this relation, e.g. members -> memberships).
 */
function parseSelect(select, relation) {
  if (!select || select.trim() === "*") return { columns: ["*"], embeds: [] };
  const columns = [];
  const embeds = [];
  for (const part of splitTopLevel(select)) {
    const piece = part.trim().replace(/\s+/g, " ");
    // alias:target(cols)  |  target(cols)  |  target!hint(cols)
    // `target` is either a table name or the name of the foreign-key COLUMN
    // on this relation (PostgREST accepts both).
    const embed = /^(?:([a-zA-Z_][a-zA-Z0-9_]*):)?([a-zA-Z_][a-zA-Z0-9_]*)(?:!([a-zA-Z0-9_]+))?\s*\((.*)\)$/s.exec(piece);
    if (embed) {
      const [, alias, target, hint, inner] = embed;
      // with a hint, use exactly that constraint (a table can have several foreign keys to the same parent, e.g. leads -> profiles)
      const hinted = hint ? FOREIGN_KEYS_BY_NAME.get(hint) : undefined;
      let fk = hinted && hinted.child === relation && hinted.parent === target ? hinted : FOREIGN_KEYS.get(`${relation}->${target}`);
      let table = target, many = false;
      if (!fk) {
        for (const candidate of FOREIGN_KEYS.values()) {
          if (candidate.child === relation && candidate.childColumn === target) { fk = candidate; table = candidate.parent; break; }
        }
      }
      if (!fk) {
        // to-many: the target table references this relation (exactly one such key, or the hinted one)
        const back = hinted && hinted.child === target && hinted.parent === relation ? [hinted]
          : [...FOREIGN_KEYS_BY_NAME.values()].filter((c) => c.child === target && c.parent === relation);
        if (back.length === 1) { fk = back[0]; many = true; }
      }
      if (!fk) throw new SqlError(`ERROR:  the local gateway cannot embed "${target}" in "${relation}" (no single-column foreign key between them)`);
      embeds.push({ table, alias: alias ?? table, many, fk, parsed: parseSelect(inner, table) });
      continue;
    }
    columns.push(piece);
  }
  if (columns.length === 0) columns.push("*");
  return { columns, embeds };
}

let EMBED_SEQ = 0;
/** `source` = the SQL alias of `relation` in the enclosing query; `embedOrder` = {alias: "col asc|desc"} from `<alias>.order=`. */
function buildSelectList(relation, parsed, source = ident(relation), embedOrder = {}) {
  const cols = parsed.columns.map((c) => (c === "*" ? `${source}.*` : `${source}.${ident(c)}`));
  for (const e of parsed.embeds) {
    const a = `_e${EMBED_SEQ++}`;
    const inner = buildSelectList(e.table, e.parsed, a, {});
    if (e.many) {
      const order = embedOrder[e.alias] ? ` order by ${embedOrder[e.alias]}` : "";
      cols.push(
        `(select coalesce(json_agg(row_to_json(_r)), '[]'::json) from (select ${inner} from public.${ident(e.table)} ${a} ` +
          `where ${a}.${ident(e.fk.childColumn)} = ${source}.${ident(e.fk.parentColumn)}${order}) _r) as ${ident(e.alias)}`,
      );
    } else {
      cols.push(
        `(select row_to_json(_r) from (select ${inner} from public.${ident(e.table)} ${a} ` +
          `where ${a}.${ident(e.fk.parentColumn)} = ${source}.${ident(e.fk.childColumn)}) _r) as ${ident(e.alias)}`,
      );
    }
  }
  return cols.join(", ");
}

function buildRestQuery(relation, params) {
  const parsed = parseSelect(params.get("select"), relation);
  const embedOrder = {};
  const where = [];
  const order = [];
  let limit = null, offset = null;

  for (const [key, value] of params.entries()) {
    if (key === "select") continue;
    if (/^[a-zA-Z_][a-zA-Z0-9_]*\.order$/.test(key)) {
      const [col, ...mods] = value.split(",")[0].trim().split(".");
      embedOrder[key.slice(0, -6)] = `${ident(col)} ${mods.includes("desc") ? "desc" : "asc"}`;
      continue;
    }
    if (key === "order") {
      for (const spec of splitTopLevel(value)) {
        const [col, ...mods] = spec.trim().split(".");
        const desc = mods.includes("desc");
        const nulls = mods.includes("nullslast") ? " nulls last" : mods.includes("nullsfirst") ? " nulls first" : "";
        order.push(`${ident(relation)}.${ident(col)} ${desc ? "desc" : "asc"}${nulls}`);
      }
      continue;
    }
    if (key === "limit") { limit = Number(value); continue; }
    if (key === "offset") { offset = Number(value); continue; }
    if (key === "apikey" || key === "columns" || key === "on_conflict") continue;

    where.push(filterSql(relation, key, value));
  }

  let sql = `select ${buildSelectList(relation, parsed, ident(relation), embedOrder)} from public.${ident(relation)}`;
  if (where.length) sql += ` where ${where.join(" and ")}`;
  if (order.length) sql += ` order by ${order.join(", ")}`;
  if (Number.isFinite(limit)) sql += ` limit ${limit}`;
  if (Number.isFinite(offset)) sql += ` offset ${offset}`;
  return sql;
}

async function restSelect(relation, params, claims) {
  const inner = buildRestQuery(relation, params);
  const out = await runSql(asRequest(claims, `select coalesce(json_agg(_t), '[]'::json)::text from (${inner}) _t;`));
  return JSON.parse(out || "[]");
}

/** Builds the WHERE clause shared by GET, PATCH and DELETE. */
function buildWhere(relation, params) {
  const where = [];
  for (const [key, value] of params.entries()) {
    if (["select", "order", "limit", "offset", "apikey", "columns", "on_conflict"].includes(key)) continue;
    where.push(filterSql(relation, key, value));
  }
  return where;
}

async function restInsert(relation, body, params, claims, wantsRepresentation) {
  const rows = Array.isArray(body) ? body : [body];
  if (rows.length === 0) return [];
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const values = rows
    .map((r) => `(${columns.map((c) => (r[c] === undefined ? "default" : lit(r[c]))).join(", ")})`)
    .join(", ");
  const onConflict = params.get("on_conflict");
  const conflict = onConflict
    ? ` on conflict (${onConflict.split(",").map((c) => ident(c.trim())).join(", ")}) do update set ` +
      columns.filter((c) => !onConflict.split(",").map((s) => s.trim()).includes(c))
        .map((c) => `${ident(c)} = excluded.${ident(c)}`).join(", ")
    : "";
  const sql =
    `insert into public.${ident(relation)} (${columns.map(ident).join(", ")}) values ${values}${conflict} returning *`;
  if (!wantsRepresentation) {
    await runSql(asRequest(claims, `with _w as (${sql}) select count(*)::text from _w;`));
    return [];
  }
  const out = await runSql(asRequest(claims, `with _w as (${sql}) select coalesce(json_agg(_w), '[]'::json)::text from _w;`));
  return JSON.parse(out || "[]");
}

async function restUpdate(relation, body, params, claims, wantsRepresentation) {
  const sets = Object.keys(body).map((c) => `${ident(c)} = ${lit(body[c])}`);
  if (sets.length === 0) return [];
  const where = buildWhere(relation, params);
  const sql =
    `update public.${ident(relation)} set ${sets.join(", ")}` +
    (where.length ? ` where ${where.join(" and ")}` : "") +
    " returning *";
  const out = await runSql(asRequest(claims, `with _w as (${sql}) select coalesce(json_agg(_w), '[]'::json)::text from _w;`));
  return wantsRepresentation ? JSON.parse(out || "[]") : [];
}

async function restDelete(relation, params, claims, wantsRepresentation) {
  const where = buildWhere(relation, params);
  const sql =
    `delete from public.${ident(relation)}` +
    (where.length ? ` where ${where.join(" and ")}` : "") +
    " returning *";
  const out = await runSql(asRequest(claims, `with _w as (${sql}) select coalesce(json_agg(_w), '[]'::json)::text from _w;`));
  return wantsRepresentation ? JSON.parse(out || "[]") : [];
}

async function restRpc(name, body, claims) {
  const fn = FUNCTIONS.get(name);
  if (!fn) throw new SqlError(`ERROR:  function public.${name} does not exist`);
  // Only the arguments the caller actually sent. PostgREST does the same:
  // an omitted argument takes the function's own DEFAULT. Passing an
  // explicit NULL instead would override that default — which is what broke
  // log_audit_event_as(p_metadata default '{}') — and would also make an
  // omitted-vs-null distinction impossible to test.
  const args = fn.args
    .filter((a) => a.name && Object.prototype.hasOwnProperty.call(body ?? {}, a.name))
    .map((a) => `${a.name} := ${lit(body[a.name], a.type)}`)
    .join(", ");
  const call = `public.${name}(${args})`;

  if (fn.isvoid) {
    await runSql(asRequest(claims, `select ${call};`));
    return null;
  }
  if (fn.retset) {
    const out = await runSql(asRequest(claims, `select coalesce(json_agg(_t), '[]'::json)::text from ${call} _t;`));
    return JSON.parse(out || "[]");
  }
  const out = await runSql(asRequest(claims, `select coalesce(to_json(${call}), 'null')::text;`));
  return JSON.parse(out || "null");
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS, HEAD",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, prefer, accept, accept-profile, content-profile, " +
    "x-client-info, x-supabase-api-version, range, range-unit, x-upsert",
  "Access-Control-Expose-Headers": "content-range, content-length",
  "Access-Control-Max-Age": "86400",
};

function send(res, status, payload, extraHeaders = {}) {
  const body = payload === undefined ? "" : JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...CORS,
    ...extraHeaders,
  });
  res.end(body);
}

function sendSqlError(res, e) {
  if (process.env.GATEWAY_LOG !== "0") console.log(`[gateway]   -> ${e.sqlstate}: ${e.message}`);
  const status = e.sqlstate === "42501" ? 403 : 400;
  send(res, status, { message: e.message, code: e.sqlstate, details: null, hint: null });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 8 * 1024 * 1024) reject(new Error("body too large"));
    });
    req.on("end", () => {
      if (data.trim() === "") return resolve({});
      try { resolve(JSON.parse(data)); } catch { resolve({}); }
    });
    req.on("error", reject);
  });
}

// ---------------------------------------------------------------------------
// Storage (minimal, local only): upload / signed URL / download for private buckets. Every upload and every signed
// URL runs an INSERT / SELECT on storage.objects AS THE CALLER, so the real storage RLS policies decide access.
// ---------------------------------------------------------------------------
const STORAGE_DIR = mkdtempSync(join(tmpdir(), "gw-storage-"));

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => { chunks.push(c); size += c.length; if (size > 12 * 1024 * 1024) reject(new Error("body too large")); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** Extracts the file from a multipart/form-data body (storage-js sends Blobs as form data); raw bodies pass through. */
function storageFile(req, raw) {
  const ct = String(req.headers["content-type"] ?? "application/octet-stream");
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ct);
  if (!/multipart\/form-data/i.test(ct) || !m) return { data: raw, type: ct.split(";")[0].trim() };
  const boundary = Buffer.from(`--${m[1] ?? m[2]}`);
  let start = raw.indexOf(boundary);
  while (start !== -1) {
    const next = raw.indexOf(boundary, start + boundary.length);
    if (next === -1) break;
    const part = raw.subarray(start + boundary.length + 2, next - 2);
    const headerEnd = part.indexOf("\r\n\r\n");
    const headers = part.subarray(0, headerEnd).toString("utf8");
    if (/filename=|content-type:/i.test(headers) && !/name="cacheControl"/i.test(headers)) {
      const type = (/content-type:\s*([^\r\n;]+)/i.exec(headers)?.[1] ?? "application/octet-stream").trim();
      return { data: part.subarray(headerEnd + 4), type };
    }
    start = next;
  }
  return { data: raw, type: "application/octet-stream" };
}

const signToken = (bucket, name, exp) => crypto.createHmac("sha256", JWT_SECRET).update(`${bucket}/${name}/${exp}`).digest("base64url");

async function handleStorage(req, res, path, url) {
  const sign = /^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/.exec(path);
  const object = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(path);
  const open = /^\/storage\/v1\/object\/public\/([^/]+)\/([^/]+)$/.exec(path);
  if (open && req.method === "GET") {
    const [, bucket, name] = open.map(decodeURIComponent);
    const file = join(STORAGE_DIR, bucket, name);
    const isPublic = await runSql(`select public from storage.buckets where id = ${lit(bucket)};`);
    if (isPublic.trim() !== "t" || name.includes("..") || !existsSync(file)) return send(res, 404, { message: "Object not found" });
    res.writeHead(200, { "Content-Type": JSON.parse(readFileSync(`${file}.meta.json`, "utf8")).type, ...CORS });
    return res.end(readFileSync(file));
  }
  if (sign && req.method === "GET") {
    const [, bucket, name] = sign.map(decodeURIComponent);
    const [exp, tok] = String(url.searchParams.get("token") ?? "").split(".");
    if (!tok || Number(exp) < Date.now() / 1000 || tok !== signToken(bucket, name, exp)) return send(res, 400, { message: "invalid or expired token" });
    const file = join(STORAGE_DIR, bucket, name);
    if (!existsSync(file)) return send(res, 404, { message: "Object not found" });
    const meta = JSON.parse(readFileSync(`${file}.meta.json`, "utf8"));
    const body = readFileSync(file);
    res.writeHead(200, { "Content-Type": meta.type, "Content-Length": body.length, ...CORS });
    return res.end(body);
  }
  if (sign && req.method === "POST") {
    const [, bucket, name] = sign.map(decodeURIComponent);
    const body = await readBody(req);
    const n = await runSql(asRequest(claimsFor(req), `select count(*) from storage.objects where bucket_id = ${lit(bucket)} and name = ${lit(name)};`));
    if (Number(n) !== 1) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    const exp = Math.floor(Date.now() / 1000) + Number(body.expiresIn ?? 60);
    return send(res, 200, { signedURL: `/object/sign/${encodeURIComponent(bucket)}/${name.split("/").map(encodeURIComponent).join("/")}?token=${exp}.${signToken(bucket, name, exp)}` });
  }
  if (object && req.method === "POST") {
    const [, bucket, name] = object.map(decodeURIComponent);
    if (name.includes("..")) return send(res, 400, { message: "invalid path" });
    const { data, type } = storageFile(req, await readRawBody(req));
    try {
      await runSql(asRequest(claimsFor(req), `insert into storage.objects (bucket_id, name) values (${lit(bucket)}, ${lit(name)});`));
    } catch (e) {
      return send(res, /row-level|permission/i.test(e.message) ? 403 : 400, { statusCode: "403", error: "Unauthorized", message: e.message });
    }
    const file = join(STORAGE_DIR, bucket, name);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, data);
    writeFileSync(`${file}.meta.json`, JSON.stringify({ type, size: data.length }));
    return send(res, 200, { Key: `${bucket}/${name}`, Id: crypto.randomUUID() });
  }
  return send(res, 404, { message: `the local gateway does not implement ${req.method} ${path}` });
}

function claimsFor(req) {
  const auth = req.headers.authorization ?? "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;
  const fromToken = token ? verifyJwt(token) : null;
  if (fromToken && !fromToken.expired) return fromToken;
  const apikey = req.headers.apikey ? verifyJwt(String(req.headers.apikey)) : null;
  if (apikey && !apikey.expired) return apikey;
  return { role: "anon" };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (process.env.GATEWAY_LOG !== "0" && req.method !== "OPTIONS") {
    console.log(`[gateway] ${req.method} ${req.url}`);
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS);
    return res.end();
  }

  try {
    // --- health -----------------------------------------------------------
    if (path.startsWith("/storage/v1/")) return await handleStorage(req, res, path, url);
    if (path === "/" || path === "/health") {
      return send(res, 200, { gateway: "ninth-round-local", database: DB, functions: FUNCTIONS.size });
    }

    // --- auth -------------------------------------------------------------
    if (path === "/auth/v1/settings") {
      return send(res, 200, { external: {}, disable_signup: false, mailer_autoconfirm: true, autoconfirm: true });
    }
    if (path === "/auth/v1/health") return send(res, 200, { name: "ninth-round-local-gateway", version: "0" });

    if (path === "/auth/v1/token" && req.method === "POST") {
      const grant = url.searchParams.get("grant_type") ?? "password";
      const body = await readBody(req);

      if (grant === "password") {
        const email = String(body.email ?? "");
        const row = await findUserByEmail(email);
        if (!row) {
          return send(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials", message: "Invalid login credentials" });
        }
        const [, salt] = String(row.encrypted_password).split("$");
        if (hashPassword(String(body.password ?? ""), salt) !== row.encrypted_password) {
          return send(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials", message: "Invalid login credentials" });
        }
        return send(res, 200, makeSession(row));
      }

      if (grant === "refresh_token") {
        const id = String(body.refresh_token ?? "").replace(/^local-refresh-/, "");
        const row = await findUserById(id);
        if (!row) {
          return send(res, 400, { error: "invalid_grant", error_description: "Invalid Refresh Token", message: "Invalid Refresh Token" });
        }
        return send(res, 200, makeSession(row));
      }
      return send(res, 400, { error: "unsupported_grant_type", message: `the local gateway does not implement grant_type=${grant}` });
    }

    if (path === "/auth/v1/user") {
      const claims = claimsFor(req);
      if (!claims.sub) return send(res, 401, { message: "invalid claim: missing sub claim" });
      const row = await findUserById(claims.sub);
      if (!row) return send(res, 401, { message: "User from sub claim in JWT does not exist" });
      if (req.method === "GET") return send(res, 200, publicUser(row));
      if (req.method === "PUT") return send(res, 200, publicUser(row));
    }

    // --- auth admin (service role only): the subset /api/staff/* uses ----
    // createUser, getUserById, updateUserById (password), deleteUser.
    if (path === "/auth/v1/admin/users" || path.startsWith("/auth/v1/admin/users/")) {
      if (claimsFor(req).role !== "service_role") {
        return send(res, 403, { code: 403, error_code: "not_admin", msg: "User not allowed" });
      }
      const id = path.startsWith("/auth/v1/admin/users/") ? decodeURIComponent(path.slice("/auth/v1/admin/users/".length)) : null;
      if (!id && req.method === "POST") {
        const body = await readBody(req);
        const email = String(body.email ?? "").toLowerCase();
        if (await findUserByEmail(email)) {
          return send(res, 422, { code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" });
        }
        const salt = crypto.randomBytes(6).toString("hex");
        const json = await runSql(
          `with u as (
             insert into auth.users (email, encrypted_password, raw_user_meta_data)
             values (${dq(email)}, ${dq(hashPassword(String(body.password ?? crypto.randomUUID()), salt))}, ${dq(JSON.stringify(body.user_metadata ?? {}))}::jsonb)
             returning id, email, raw_user_meta_data, created_at
           ) select to_json(u)::text from u;`,
        );
        return send(res, 200, publicUser(JSON.parse(json)));
      }
      if (id && /^[0-9a-f-]{36}$/i.test(id)) {
        const row = await findUserById(id);
        if (!row) return send(res, 404, { code: 404, error_code: "user_not_found", msg: "User not found" });
        if (req.method === "GET") return send(res, 200, publicUser(row));
        if (req.method === "PUT") {
          const body = await readBody(req);
          if (body.password !== undefined) {
            const salt = crypto.randomBytes(6).toString("hex");
            await runSql(`update auth.users set encrypted_password = ${dq(hashPassword(String(body.password), salt))}, updated_at = now() where id = ${dq(id)}::uuid;`);
          }
          return send(res, 200, publicUser(row));
        }
        if (req.method === "DELETE") {
          await runSql(`delete from auth.users where id = ${dq(id)}::uuid;`);
          return send(res, 200, {});
        }
      }
      return send(res, 404, { message: `the local gateway does not implement ${req.method} ${path}` });
    }

    if (path === "/auth/v1/logout" && req.method === "POST") {
      res.writeHead(204, CORS);
      return res.end();
    }

    if (path === "/auth/v1/recover" && req.method === "POST") return send(res, 200, {});

    // --- rest -------------------------------------------------------------
    if (path.startsWith("/rest/v1/rpc/") && req.method === "POST") {
      const name = path.slice("/rest/v1/rpc/".length);
      const body = await readBody(req);
      const data = await restRpc(name, body, claimsFor(req));
      // `.single()` sends Accept: application/vnd.pgrst.object+json, and real
      // PostgREST then returns ONE object (or 406 for zero / many rows) for a
      // set-returning function too — not an array.
      if (Array.isArray(data) && String(req.headers.accept ?? "").includes("application/vnd.pgrst.object+json")) {
        if (data.length === 1) return send(res, 200, data[0]);
        return send(res, 406, { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116", details: `Results contain ${data.length} rows`, hint: null });
      }
      return send(res, 200, data);
    }

    if (path.startsWith("/rest/v1/")) {
      const relation = path.slice("/rest/v1/".length);
      if (req.method === "GET" || req.method === "HEAD") {
        const rows = await restSelect(relation, url.searchParams, claimsFor(req));
        const wantsObject = String(req.headers.accept ?? "").includes("application/vnd.pgrst.object+json");
        if (wantsObject) {
          if (rows.length === 1) return send(res, 200, rows[0]);
          return send(res, 406, {
            message: `JSON object requested, multiple (or no) rows returned`,
            code: "PGRST116",
            details: `Results contain ${rows.length} rows`,
            hint: null,
          });
        }
        return send(res, 200, rows, { "Content-Range": `0-${Math.max(rows.length - 1, 0)}/${rows.length}` });
      }
      const prefer = String(req.headers.prefer ?? "");
      const wantsRepresentation = prefer.includes("return=representation");
      const wantsObject = String(req.headers.accept ?? "").includes("application/vnd.pgrst.object+json");
      let rows;
      if (req.method === "POST") rows = await restInsert(relation, await readBody(req), url.searchParams, claimsFor(req), wantsRepresentation || wantsObject);
      else if (req.method === "PATCH" || req.method === "PUT") rows = await restUpdate(relation, await readBody(req), url.searchParams, claimsFor(req), wantsRepresentation || wantsObject);
      else if (req.method === "DELETE") rows = await restDelete(relation, url.searchParams, claimsFor(req), wantsRepresentation || wantsObject);
      else return send(res, 405, { message: `the local gateway does not implement ${req.method} on a relation` });

      if (!wantsRepresentation && !wantsObject) {
        res.writeHead(204, CORS);
        return res.end();
      }
      if (wantsObject) {
        if (rows.length === 1) return send(res, 201, rows[0]);
        return send(res, 406, { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116", details: `Results contain ${rows.length} rows`, hint: null });
      }
      return send(res, 201, rows);
    }

    return send(res, 404, { message: `the local gateway has no route for ${req.method} ${path}` });
  } catch (e) {
    if (e instanceof SqlError) return sendSqlError(res, e);
    console.error("[gateway]", e);
    return send(res, 500, { message: String(e?.message ?? e) });
  }
});

await loadCatalog();
server.listen(PORT, "127.0.0.1", () => {
  console.log(`[gateway] listening on http://127.0.0.1:${PORT}  (database: ${DB})`);
  console.log(`[gateway] NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:${PORT}`);
  console.log(`[gateway] NEXT_PUBLIC_SUPABASE_ANON_KEY=${ANON_KEY}`);
  console.log(`[gateway] SUPABASE_SERVICE_ROLE_KEY=${SERVICE_ROLE_KEY}`);
});
