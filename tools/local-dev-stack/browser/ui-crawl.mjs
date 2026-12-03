/**
 * LOCAL ONLY. UI Phase 1 verification crawl: visits every page per role at desktop (1440) and phone (390) widths,
 * saves screenshots, and fails a page on: horizontal page overflow, low-contrast text (< 3:1 against its real
 * background), or an uncaught page error. Also records each role's sidebar links (NAV_OUT) so the menu can be compared
 * against the live version. MODE=nav only collects the menus (used against the baseline worktree).
 */
import { writeFileSync } from "node:fs";
import { chromium, BASE, ACCOUNTS, newSession, login, sql, note, summarize, realErrors } from "./common.mjs";
const MODE = process.env.MODE ?? "full";
const SHOTS = process.env.SHOTS_DIR;
const ROLES = [
  { key: "admin", acct: ACCOUNTS.admin },
  { key: "manager", acct: ACCOUNTS.manager },
  { key: "reception", acct: { email: "reception1@9thround.local" } },
  { key: "sales", acct: { email: "sales1@9thround.local" } },
  { key: "coach", acct: ACCOUNTS.coach1 },
];
const memberId = sql(`select id from members order by created_at limit 1`);
const leadId = sql(`select id from leads order by created_at limit 1`);
sql(`select set_config('request.jwt.claims','{"role":"authenticated","sub":"${ACCOUNTS.admin.id}"}',false);
     select public.create_expense('11111111-1111-1111-1111-111111111111', (select id from public.expense_categories where name='Rent'), current_date, 'Crawl sample rent', 9000, 'bank_transfer')`);
const expenseId = sql(`select id from expenses order by created_at desc limit 1`);
const ROUTES = ["/dashboard", "/scan", "/check-in-history", "/members", "/members/new", `/members/${memberId}`, "/memberships", "/expiring",
  "/sales", "/sales/leads", "/sales/leads/new", `/sales/leads/${leadId}`, "/sales/followups", "/trainers", "/hr", "/reports",
  "/expenses", "/expenses/new", `/expenses/${expenseId}`, "/expenses/reports", "/expenses/categories", "/receipts", "/performance",
  "/staff", "/audit-log", "/permissions", "/security", "/profile"];
const PAGES_FOR = { admin: ROUTES, manager: ["/dashboard", "/members", `/members/${memberId}`, "/sales", "/expenses", "/reports"],
  reception: ["/dashboard", "/members", "/scan", "/expenses"], sales: ["/dashboard", "/sales", "/sales/leads"], coach: ["/dashboard"] };

async function audit(page) {
  return page.evaluate(() => {
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const bgOf = (el) => { let layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let base = { r: 255, g: 255, b: 255 }; for (const l of layers.reverse()) base = { r: l.r * l.a + base.r * (1 - l.a), g: l.g * l.a + base.g * (1 - l.a), b: l.b * l.a + base.b * (1 - l.a) }; return base; };
    const bad = [];
    for (const el of document.querySelectorAll("body *")) {
      if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      if (cs.visibility === "hidden" || cs.display === "none" || r.width === 0 || r.height === 0 || Number(cs.opacity) < 0.6) continue;
      if (el.closest("[disabled],[aria-disabled=true],option")) continue;
      const fg = parse(cs.color); if (!fg) continue; const bg = bgOf(el);
      const fgm = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
      const [L1, L2] = [lum(fgm), lum(bg)].sort((a, b) => b - a); const ratio = (L1 + 0.05) / (L2 + 0.05);
      if (ratio < 3) bad.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 30)}" ${ratio.toFixed(2)}:1`);
    }
    return { overflow: document.documentElement.scrollWidth - window.innerWidth, lowContrast: bad };
  });
}

const browser = await chromium.launch();
const menus = {};
for (const role of ROLES) {
  const s = await newSession(browser, role.key);
  await login(s.page, role.acct);
  await s.page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  // first visit compiles the page in `next dev`: wait for the menu (or the coach screen) instead of a fixed delay
  await s.page.waitForFunction(() => document.querySelectorAll("aside a").length > 0 || /Check-In/.test(document.querySelector("main")?.textContent ?? ""), null, { timeout: 60000 }).catch(() => {});
  menus[role.key] = await s.page.locator("aside").first().locator("a").allInnerTexts().catch(() => []);
  if (!menus[role.key].length && role.key !== "coach") menus[role.key] = [`(no menu; url=${s.page.url()})`];
  if (role.key === "coach") menus.coach = [(await s.page.textContent("main"))?.includes("Check-In") ? "(coach check-in screen only)" : "(unexpected)"];
  if (MODE === "nav") { await s.ctx.close(); continue; }
  for (const route of PAGES_FOR[role.key]) {
    for (const width of [1440, 390]) {
      const before = s.errors.length;
      await s.page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await s.page.goto(`${BASE}${route}`, { waitUntil: "networkidle" }).catch(() => {}); await s.page.waitForTimeout(1800);
      const a = await audit(s.page);
      const errs = realErrors(s.errors.slice(before)).filter((e) => !/Failed to load resource|favicon|hydrat/i.test(e));
      const name = `${role.key}${route.replace(/\//g, "_").replace(/[0-9a-f-]{36}/, "id")}-${width}`;
      if (width === 1440 || role.key === "admin") await s.page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
      note(`${role.key.padEnd(9)} ${route.replace(/[0-9a-f-]{36}/, ":id").padEnd(22)} @${width}: no overflow, contrast ok, no page errors`,
        a.overflow <= 1 && a.lowContrast.length === 0 && errs.length === 0,
        [a.overflow > 1 ? `overflow ${a.overflow}px` : "", a.lowContrast.slice(0, 3).join(" | "), errs.slice(0, 2).join(" | ")].filter(Boolean).join(" ; "));
    }
  }
  await s.ctx.close();
}
writeFileSync(process.env.NAV_OUT, JSON.stringify(menus, null, 2));
await browser.close();
process.exit(MODE === "nav" ? 0 : summarize("UI Phase 1 crawl"));
