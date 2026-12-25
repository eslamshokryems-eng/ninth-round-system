/**
 * LOCAL DEV ONLY. Member logins for the Challenges pilot, end to end:
 *   A. the two staff routes (/api/staff/create-member-login, /api/staff/reset-member-password)
 *      called directly with real tokens: who may call them, input checks, duplicates,
 *      and that reset can never touch a staff or ordinary-email account;
 *   S. /api/staff/set-password and set-active-status refuse a target above the caller's role;
 *   B. a Branch Manager creates a member login on /challenges/member-logins in the browser;
 *   C. that member signs in on /login with the mobile number, lands on /my-challenges,
 *      sets a display name and asks to join an open competition.
 *
 * Needs a freshly seeded DB (acceptance.sh, which leaves a GLOBAL competition open for registration), gateway.mjs, mail-sink.mjs and the web app on :3000
 * (`next dev`, so the device-verification code reaches the mail sink).
 *
 *   node tools/local-dev-stack/browser/member-login.mjs
 */
import { readFileSync } from "node:fs";
import { ACCOUNTS, BASE, chromium, login, newSession, note, realErrors, shot, sql, summarize, text, tokenFor } from "./common.mjs";

const GATEWAY = process.env.GATEWAY_BASE ?? "http://127.0.0.1:54321";
const ANON = readFileSync(new URL("../../../apps/web/.env.local", import.meta.url), "utf8").match(/NEXT_PUBLIC_SUPABASE_ANON_KEY=(.*)/)[1].trim();

async function post(path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: json };
}

async function signInRaw(email, password) {
  const res = await fetch(`${GATEWAY}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: ANON, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return res.ok ? (await res.json()).access_token : null;
}

async function rpcWithToken(token, name, args = {}) {
  const res = await fetch(`${GATEWAY}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  let body = null;
  try { body = await res.json(); } catch { /* void */ }
  return { ok: res.ok, status: res.status, body };
}

const CREATE = "/api/staff/create-member-login";
const RESET = "/api/staff/reset-member-password";

// ---------------------------------------------------------------- A. routes
const manager = await tokenFor(ACCOUNTS.manager);
const admin = await tokenFor(ACCOUNTS.admin);
const coach = await tokenFor(ACCOUNTS.coach1);
const seededMember = await tokenFor(ACCOUNTS.member01);

const managerBranch = sql(`select branch_id from profiles where id = '${ACCOUNTS.manager.id}'`);
let r = await post(CREATE, { fullName: "Api Member", phone: "01012345678", password: "pilot123" });
note("A1 no session is refused", r.status === 401, `status ${r.status}`);
r = await post(CREATE, { fullName: "Api Member", phone: "01012345678", password: "pilot123" }, coach);
note("A2 coach is refused", r.status === 403, `status ${r.status}`);
r = await post(CREATE, { fullName: "Api Member", phone: "01012345678", password: "pilot123" }, seededMember);
note("A3 member is refused", r.status === 403, `status ${r.status}`);
r = await post(CREATE, { fullName: "", phone: "01012345678", password: "pilot123" }, manager);
note("A4 empty name is refused", r.status === 400 && r.body?.error?.code === "FULL_NAME_REQUIRED", JSON.stringify(r.body));
r = await post(CREATE, { fullName: "Api Member", phone: "0101234", password: "pilot123" }, manager);
note("A5 bad mobile is refused", r.status === 400 && r.body?.error?.code === "INVALID_MOBILE", JSON.stringify(r.body));
r = await post(CREATE, { fullName: "Api Member", phone: "01012345678", password: "12345" }, manager);
note("A6 short password is refused", r.status === 400 && r.body?.error?.code === "INVALID_PASSWORD", JSON.stringify(r.body));

r = await post(CREATE, { fullName: "Api Member", phone: "+20 101 234 5678", password: "pilot123" }, manager);
const apiMemberId = r.body?.profileId;
note("A7 manager creates a login (number normalised)", r.status === 200 && r.body?.phone === "01012345678" && !!apiMemberId, JSON.stringify(r.body));
r = await post(CREATE, { fullName: "Someone Else", phone: "٠١٠١٢٣٤٥٦٧٨", password: "other123", branchId: managerBranch }, admin);
note("A8 same number again (other form, super admin) is refused as duplicate", r.status === 409 && r.body?.error?.code === "MEMBER_LOGIN_EXISTS", JSON.stringify(r.body));

const prof = sql(`select role || '|' || coalesce(phone,'') || '|' || coalesce(full_name,'') || '|' || coalesce(branch_id::text,'') || '|' || coalesce(employee_code,'') from profiles where id = '${apiMemberId}'`);
note("A9 profile is a plain member with the phone and name, the manager's branch, no Employee ID", prof === `member|01012345678|Api Member|${managerBranch}|`, prof);
const audit = sql(`select count(*) from admin_audit_log where action = 'create_member_login' and target_id::text = '${apiMemberId}' and admin_id::text = '${ACCOUNTS.manager.id}'`);
note("A10 creation is in the audit log, attributed to the manager", audit === "1", `rows ${audit}`);

let memberToken = await signInRaw("m01012345678@member.9thround.internal", "pilot123");
note("A11 the new member can sign in with the password", !!memberToken);
r = await post(CREATE, { fullName: "X", phone: "01099999999", password: "pilot123" }, memberToken);
note("A12 the new member cannot create logins", r.status === 403, `status ${r.status}`);

r = await post(RESET, { phone: "01012345678", password: "newpass9" }, coach);
note("A13 coach cannot reset", r.status === 403, `status ${r.status}`);
r = await post(RESET, { phone: "01012345678", password: "newpass9" }, manager);
note("A14 manager resets the member password", r.status === 200 && r.body?.ok === true, JSON.stringify(r.body));
note("A15 old password no longer works", (await signInRaw("m01012345678@member.9thround.internal", "pilot123")) === null);
memberToken = await signInRaw("m01012345678@member.9thround.internal", "newpass9");
note("A16 new password works", !!memberToken);

// Reset must never reach an account that is not a member login.
sql(`update profiles set phone = '01111111111' where id = '${ACCOUNTS.coach1.id}'`);
sql(`update profiles set phone = '01222222222' where id = '${ACCOUNTS.member02.id}'`);
r = await post(RESET, { phone: "01111111111", password: "hijack99" }, manager);
note("A17 reset by a coach's phone number is refused (staff untouched)", r.status === 404 && r.body?.error?.code === "MEMBER_LOGIN_NOT_FOUND", JSON.stringify(r.body));
note("A18 coach password unchanged", !!(await signInRaw(ACCOUNTS.coach1.email, "demo1234")));
r = await post(RESET, { phone: "01222222222", password: "hijack99" }, manager);
note("A19 reset of an ordinary-email member found only by phone is refused", r.status === 404, `status ${r.status}`);
r = await post(RESET, { phone: "01055555555", password: "whatever9" }, manager);
note("A20 reset of an unknown number is refused", r.status === 404, `status ${r.status}`);

// The member reaches Challenges as any other member.
const dn = await rpcWithToken(memberToken, "set_challenge_display_name", { p_display_name: "ApiRunner" });
note("A21 member sets a display name", dn.ok, JSON.stringify(dn.body));


// The member joins an open competition, through the same RPC /my-challenges uses.
{
  const open = sql(`select c.id from challenges c where c.status = 'registration_open' and c.scope = 'GLOBAL' order by c.created_at desc limit 1`);
  const join = await rpcWithToken(memberToken, "request_challenge_participation", { p_challenge_id: open, p_branch_id: null });
  note("A22 member asks to join an open GLOBAL competition", join.ok && !!open, JSON.stringify(join.body));
  const row = sql(`select status from challenge_participants where challenge_id = '${open}' and participant_profile_id = '${apiMemberId}'`);
  note("A23 the request is recorded for this member", row.length > 0, row);
}

// Staff routes: a branch manager may not reset or deactivate an account above them.
{
  const SET_PW = "/api/staff/set-password";
  const SET_ACTIVE = "/api/staff/set-active-status";
  let x = await post(SET_PW, { profileId: ACCOUNTS.admin.id, password: "takeover1" }, manager);
  note("S1 manager cannot reset the super admin's password", x.status === 403, `status ${x.status}`);
  note("S2 super admin password unchanged", !!(await signInRaw(ACCOUNTS.admin.email, "demo1234")));
  x = await post(SET_ACTIVE, { profileId: ACCOUNTS.admin.id, isActive: false }, manager);
  note("S3 manager cannot deactivate the super admin", x.status === 403, `status ${x.status}`);
  x = await post(SET_PW, { profileId: ACCOUNTS.coach2.id, password: "coachpw2" }, manager);
  note("S4 manager can still reset a coach's password", x.status === 200, `status ${x.status}`);
  x = await post(SET_PW, { profileId: ACCOUNTS.manager.id, password: "managerpw" }, admin);
  note("S5 super admin can still reset a manager's password", x.status === 200, `status ${x.status}`);
  x = await post(SET_PW, { profileId: "00000000-0000-4000-8000-000000000000", password: "nobody12" }, admin);
  note("S6 unknown account is refused", x.status === 404, `status ${x.status}`);
  // S4/S5 changed two staff passwords; put them back so the browser part (B, C) can sign in as the manager.
  x = await post(SET_PW, { profileId: ACCOUNTS.coach2.id, password: "demo1234" }, admin);
  const y = await post(SET_PW, { profileId: ACCOUNTS.manager.id, password: "demo1234" }, admin);
  note("S7 demo passwords restored for the browser part", x.status === 200 && y.status === 200 && !!(await signInRaw(ACCOUNTS.manager.email, "demo1234")), `status ${x.status}/${y.status}`);
}

if (process.env.SKIP_BROWSER === "1") {
  console.log("SKIP_BROWSER=1: browser part (B, C) not run");
  process.exit(summarize("member-login"));
}

// ---------------------------------------------------------------- B + C. browser
const browser = await chromium.launch();
try {
  const mgr = await newSession(browser, "manager");
  await login(mgr.page, ACCOUNTS.manager);
  await mgr.page.goto(`${BASE}/challenges`, { waitUntil: "networkidle" });
  note("B1 Competitions shows a Member logins link to the manager", (await mgr.page.locator('a[href="/challenges/member-logins"]').count()) === 1);
  await mgr.page.goto(`${BASE}/challenges/member-logins`, { waitUntil: "networkidle" });
  await mgr.page.getByLabel("Full name").fill("Pilot Member");
  await mgr.page.getByLabel("Mobile number").first().fill("010 7777 8888");
  await mgr.page.getByLabel("Password to give the member").fill("ring2027");
  await mgr.page.getByRole("button", { name: "Create member login" }).click();
  await mgr.page.waitForSelector("text=Login created for Pilot Member", { timeout: 15000 }).catch(() => {});
  const createdText = await text(mgr.page);
  note("B2 manager creates a login on the page", /Login created for Pilot Member/.test(createdText) && /01077778888/.test(createdText));
  await shot(mgr.page, "member-logins-created");
  note("B3 no unexpected console errors (manager)", realErrors(mgr.errors).length === 0, realErrors(mgr.errors).join(" | "));

  const coachS = await newSession(browser, "coach");
  await login(coachS.page, ACCOUNTS.coach1);
  await coachS.page.goto(`${BASE}/challenges/member-logins`, { waitUntil: "networkidle" });
  note("B4 a coach sees the refusal notice, not the form", /Only a Branch Manager or Super Admin/.test(await text(coachS.page)) && (await coachS.page.getByRole("button", { name: "Create member login" }).count()) === 0);

  const mem = await newSession(browser, "member");
  await mem.page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await mem.page.locator('input[autocomplete="username"]').fill("01077778888");
  await mem.page.locator('input[type="password"]').fill("ring2027");
  await mem.page.locator('button[type="submit"]').click();
  await mem.page.waitForURL(/\/my-challenges/, { timeout: 30000 }).catch(() => {});
  note("C1 member signs in with the mobile number and lands on /my-challenges", /\/my-challenges/.test(mem.page.url()), mem.page.url());
  await mem.page.waitForTimeout(2000);
  await shot(mem.page, "member-login-my-challenges");

  const wrong = await newSession(browser, "wrong");
  await wrong.page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await wrong.page.locator('input[autocomplete="username"]').fill("01077778888");
  await wrong.page.locator('input[type="password"]').fill("wrongpass");
  await wrong.page.locator('button[type="submit"]').click();
  await wrong.page.waitForTimeout(3000);
  note("C2 wrong password shows the sign-in error and stays on /login", /Incorrect Employee ID, mobile number or password/.test(await text(wrong.page)) && /\/login/.test(wrong.page.url()));

  note("C3 no unexpected console errors (member)", realErrors(mem.errors).length === 0, realErrors(mem.errors).join(" | "));
} finally {
  await browser.close();
}

process.exit(summarize("member-login"));
