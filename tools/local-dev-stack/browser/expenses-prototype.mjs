/**
 * LOCAL ONLY. Verifies the Expenses prototype + new shell against the database:
 *  P1 KPI totals = SQL; previous-period comparison = SQL; P2 notifications only from what the role may see;
 *  P3 quick find lists only the role's own menu pages; P4 drawer / filters / pagination / export; P5 390 px no overflow.
 * Needs the sample data from /tmp/seed-members.sql + /tmp/seed-expenses.sql (run via verify runner).
 */
import { chromium, BASE, ACCOUNTS, newSession, login, sql, note, summarize } from "./common.mjs";
const NASR = "11111111-1111-1111-1111-111111111111";
const egp = (v) => `${Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;
const today = sql(`select to_char((now() at time zone 'Africa/Cairo')::date,'YYYY-MM-DD')`);
const mStart = today.slice(0, 8) + "01";
const sumSql = (st, a, b) => Number(sql(`select coalesce(sum(amount),0) from expenses where branch_id='${NASR}' and status='${st}' and expense_date between '${a}' and '${b}'`));
const kpi = async (p, label) => (await p.locator("div.rounded-card").filter({ has: p.getByText(label, { exact: true }) }).first().innerText()).replace(/\s+/g, " ");

const browser = await chromium.launch();
const roles = { admin: ACCOUNTS.admin, manager: ACCOUNTS.manager, reception: { email: "reception1@9thround.local" }, sales: { email: "sales1@9thround.local" } };
const sessions = {};
for (const [k, a] of Object.entries(roles)) { sessions[k] = await newSession(browser, k); await login(sessions[k].page, a); }
const m = sessions.manager.page;

// P1 totals (manager = Nasr branch)
await m.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await m.waitForTimeout(2500);
for (const [label, st] of [["Paid in this view", "paid"], ["Approved, not paid yet", "approved"], ["Pending approval", "pending"]]) {
  const want = egp(sumSql(st, mStart, today)); const t = await kpi(m, label);
  note(`P1 this month · "${label}" = SQL ${st} total (${want})`, t.includes(want), t.slice(0, 90));
}
const len = Math.round((Date.parse(today) - Date.parse(mStart)) / 864e5);
const prevTo = new Date(Date.parse(mStart) - 864e5).toISOString().slice(0, 10), prevFrom = new Date(Date.parse(prevTo) - len * 864e5).toISOString().slice(0, 10);
const cur = sumSql("paid", mStart, today), prev = sumSql("paid", prevFrom, prevTo);
const t1 = await kpi(m, "Paid in this view");
if (prev > 0) {
  const pct = Math.abs(((cur - prev) / prev) * 100); const shown = pct !== 0 && pct < 10 ? pct.toFixed(1) : pct.toFixed(0);
  note(`P1 comparison vs ${prevFrom}…${prevTo} (SQL ${egp(prev)} → ${egp(cur)}) shows ${shown}%`, t1.includes(`${shown}%`) && t1.includes("vs previous period"), t1.slice(0, 120));
} else note(`P1 previous period ${prevFrom}…${prevTo} has no paid expenses in SQL → no comparison chip shown`, !t1.includes("vs previous period"), t1.slice(0, 120));
// comparison with a non-empty previous period: "Last 30 days" vs the 30 days before it
await m.getByRole("button", { name: "Last 30 days" }).click(); await m.waitForTimeout(2500);
{ const to30 = today, from30 = new Date(Date.parse(today) - 29 * 864e5).toISOString().slice(0, 10);
  const pTo = new Date(Date.parse(from30) - 864e5).toISOString().slice(0, 10), pFrom = new Date(Date.parse(pTo) - 29 * 864e5).toISOString().slice(0, 10);
  const c = sumSql("paid", from30, to30), pv = sumSql("paid", pFrom, pTo); const tt = await kpi(m, "Paid in this view");
  const pct = ((c - pv) / pv) * 100, a = Math.abs(pct), shown = a !== 0 && a < 10 ? a.toFixed(1) : a.toFixed(0);
  note(`P1 last 30 days ${from30}…${to30} = SQL ${egp(c)}; vs ${pFrom}…${pTo} SQL ${egp(pv)} → ${pct >= 0 ? "+" : "-"}${shown}% (cost up = red chip)`,
    pv > 0 && tt.includes(egp(c)) && tt.includes(`${shown}%`) && tt.includes("vs previous period"), tt.slice(0, 120)); }
await m.getByRole("button", { name: "Last month" }).click(); await m.waitForTimeout(2500);
const lmTo = prevTo.slice(0, 8) === mStart.slice(0, 8) ? prevTo : new Date(Date.parse(mStart) - 864e5).toISOString().slice(0, 10); const lmFrom = lmTo.slice(0, 8) + "01";
const lmPaid = sumSql("paid", lmFrom, lmTo);
note(`P1 last month (${lmFrom}…${lmTo}) paid = SQL ${egp(lmPaid)}`, (await kpi(m, "Paid in this view")).includes(egp(lmPaid)));
const topSql = sql(`select c.name||'|'||sum(e.amount) from expenses e join expense_categories c on c.id=e.category_id where e.branch_id='${NASR}' and e.status='paid' and e.expense_date between '${lmFrom}' and '${lmTo}' group by c.name order by sum(e.amount) desc limit 1`).split("|");
note(`P1 "Top category" = SQL top paid category (${topSql[0]} ${egp(topSql[1])})`, (await kpi(m, "Top category")).includes(egp(topSql[1])) && (await kpi(m, "Top category")).includes(topSql[0]));

// P4 pagination (last month has > 10 rows), drawer, filters, export
const nRows = Number(sql(`select count(*) from expenses where branch_id='${NASR}' and expense_date between '${lmFrom}' and '${lmTo}'`));
note(`P4 pagination: "Showing 1–10 of ${nRows}" and a page 2`, (await m.textContent("body")).includes(`of ${nRows} expenses`) && (await m.getByRole("button", { name: "2", exact: true }).count()) === 1);
await m.getByRole("button", { name: "Next page" }).click(); await m.waitForTimeout(500);
note(`P4 page 2 shows the remaining ${nRows - 10} row(s)`, (await m.getByTestId("expenses-table").locator("tbody tr").count()) === nRows - 10);
await m.getByTestId("expenses-table").locator("tbody tr").first().click(); await m.waitForTimeout(700);
const dlg = m.getByRole("dialog");
note("P4 row click opens the details drawer (amount, status, activity, link to full record)", (await dlg.count()) === 1 && /Activity/i.test(await dlg.innerText()) && (await dlg.getByText("Open full record").count()) === 1);
await m.keyboard.press("Escape"); await m.waitForTimeout(400);
note("P4 Escape closes the drawer", (await m.getByRole("dialog").count()) === 0);
await m.getByLabel("Status").selectOption("paid"); await m.waitForTimeout(1500);
const statuses = await m.getByTestId("expenses-table").locator("tbody tr td:nth-child(6)").allInnerTexts();
note("P4 status filter Paid → only Paid rows", statuses.length > 0 && statuses.every((s) => s.trim() === "Paid"), statuses.join(","));
await m.getByLabel("Status").selectOption(""); await m.getByLabel("Search").fill("treadmill"); await m.waitForTimeout(1500);
const found = await m.getByTestId("expenses-table").locator("tbody tr").allInnerTexts();
note("P4 search 'treadmill' → exactly the matching expense", found.length === 1 && found[0].includes("Treadmill"));
await m.getByLabel("Search").fill(""); await m.waitForTimeout(1200);
for (const [label, ext] of [["Export to Excel", ".xlsx"], ["Export to CSV", ".csv"]]) {
  await m.getByRole("button", { name: "Export", exact: true }).click();
  const [dl] = await Promise.all([m.waitForEvent("download", { timeout: 10000 }).catch(() => null), m.getByRole("menuitem", { name: label }).click()]);
  note(`P4 ${label} downloads a ${ext} file`, !!dl && (await dl.suggestedFilename()).endsWith(ext));
}
// drawer action: approve from drawer (confirmation + toast), exactly the same RPC
await m.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await m.waitForTimeout(2000);
await m.getByTestId("expenses-table").locator("tbody tr").filter({ hasText: "AC service" }).first().click(); await m.waitForTimeout(600);
await m.getByRole("dialog").getByRole("button", { name: "Approve" }).click(); await m.waitForTimeout(300);
await m.getByRole("alertdialog").getByRole("button", { name: "Approve expense" }).click(); await m.waitForTimeout(2000);
note("P4 drawer Approve (with confirmation) → status Approved in DB, toast shown, audit entry written",
  sql(`select status from expenses where description='AC service — main hall'`) === "approved" && (await m.textContent("body")).includes("approved.") &&
  sql(`select count(*) from admin_audit_log a join expenses e on e.id=a.target_id where a.action='expense_approved' and e.description='AC service — main hall'`) === "1");
await m.keyboard.press("Escape");

// P2 notifications, P3 quick find — per role
const pendingNasr = Number(sql(`select count(*) from expenses where branch_id='${NASR}' and status='pending'`));
for (const [k, s] of Object.entries(sessions)) {
  const p = s.page; await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" }); await p.waitForFunction(() => document.querySelectorAll("aside a").length > 0, null, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const menu = (await p.locator("aside").first().locator("a").allInnerTexts()).map((x) => x.trim());
  await p.getByRole("button", { name: /^Notifications/ }).click(); await p.waitForTimeout(800);
  const notes = (await p.getByRole("dialog", { name: "Notifications" }).innerText()).replace(/\s+/g, " ");
  await p.keyboard.press("Escape");
  const sales = k === "admin" || k === "manager" || k === "sales";
  const approver = k === "manager"; // admin has no branch of its own → the expenses item needs a branch
  const okFollow = sales || !/follow-up/i.test(notes);
  const okExp = approver ? notes.includes(`${pendingNasr} expense`) : !/awaiting approval/i.test(notes);
  note(`P2 ${k}: notifications only from data the role may see (follow-ups: ${sales ? "allowed" : "hidden"}, expenses awaiting approval: ${approver ? `${pendingNasr} shown` : "hidden"})`, okFollow && okExp, notes.slice(0, 160));
  await p.keyboard.press("Control+k"); await p.waitForTimeout(500);
  const opts = (await p.getByRole("option").allInnerTexts()).map((x) => x.split("\n")[0].trim());
  await p.keyboard.press("Escape");
  const pages = opts.filter((o) => !/^New /.test(o));
  const actionsOk = opts.filter((o) => /^New /.test(o)).every((o) => (o === "New expense" && menu.includes("Expenses")) || (o === "New lead" && menu.includes("Sales")));
  note(`P3 ${k}: quick find lists exactly the ${menu.length} pages in this role's menu${actionsOk ? "" : " (bad action)"}`, actionsOk && pages.length === menu.length && pages.every((o) => menu.includes(o)), pages.join(", "));
}

// P5 390 px — Expenses list + drawer
const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await sessions.manager.ctx.storageState() });
const mp = await mob.newPage(); await mp.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await mp.waitForTimeout(2500);
const ov = await mp.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector("main")?.scrollWidth ?? 0) - window.innerWidth);
note("P5 390 px Expenses: no horizontal overflow, phone list instead of table", ov <= 1 && (await mp.locator("ul.divide-y li").count()) > 0, `overflow=${ov}px`);
await mp.locator("ul.divide-y button").first().click(); await mp.waitForTimeout(700);
const dw = await mp.getByRole("dialog").boundingBox();
note("P5 390 px drawer fills the screen width", !!dw && Math.round(dw.width) >= 389, dw ? `${dw.width}px` : "none");
await browser.close();
process.exit(summarize("Expenses prototype verification"));
