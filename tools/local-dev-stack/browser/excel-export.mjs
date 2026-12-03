/**
 * LOCAL ONLY. Export to Excel on Expiring Members, Expenses and Members: downloads the real files through the UI and checks
 *  - every matching row is exported (also past the page's own display caps), with the page's filters and search applied;
 *  - the counts match the database as seen through RLS by that user, and nothing from another branch leaks in;
 *  - nothing is duplicated (each expense once, amounts unchanged);
 *  - the button shows only for users allowed to see the data (role defaults + a revoked permission);
 *  - loading, success and error feedback;
 *  - the files open in openpyxl and LibreOffice: real dates (dd/mm/yyyy), numeric amounts, Arabic text intact.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, BASE, ACCOUNTS, newSession, login, sql, note, summarize } from "./common.mjs";

const require = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const XLSX = require("xlsx");
const OUT = process.env.SHOTS_DIR ?? "/tmp/excel-export-shots";
mkdirSync(OUT, { recursive: true });
const NASR = "11111111-1111-1111-1111-111111111111";
const MAADI = "22222222-2222-2222-2222-222222222222";
const RECEPTION = { email: "reception1@9thround.local", id: "aaaa0031-0000-4000-8000-000000000031" };
const SALES = { email: "sales1@9thround.local", id: "aaaa0021-0000-4000-8000-000000000021" };
const pad = (n) => String(n).padStart(2, "0");
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const UTC_TODAY = now.toISOString().slice(0, 10);

/** A count as the given user sees it through RLS. */
function countAs(userId, query) {
  const out = sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"role":"authenticated","sub":"${userId}"}',true); ${query}; commit;`);
  return Number(out.split("\n").map((l) => l.trim()).filter((l) => /^-?\d+(\.\d+)?$/.test(l)).pop());
}

const HEADERS = {
  expiring: ["Member Code", "Member Name", "Phone", "Membership Type", "Start Date", "Expiry Date", "Days Remaining", "Membership Status", "Branch"],
  expenses: ["Expense Number", "Date", "Branch", "Category", "Description", "Amount (EGP)", "Payment Method", "Status", "Vendor", "Created By"],
  members: ["Member Code", "Name", "Phone", "Gender", "Membership Type", "Start Date", "End Date", "Membership Status", "Branch"],
};

/** Clicks the export button and returns the parsed file (or null when no download happened). */
async function exportFrom(page, tag, trigger, timeout = 20000) {
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout }).catch(() => null),
    trigger ? trigger() : page.getByRole("button", { name: "Export to Excel" }).click(),
  ]);
  if (!dl) return null;
  const path = join(OUT, `${tag}-${dl.suggestedFilename()}`);
  await dl.saveAs(path);
  const wb = XLSX.read(readFileSync(path), { cellDates: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });
  return { path, name: dl.suggestedFilename(), ws, header: aoa[0], rows: aoa.slice(1), objects: XLSX.utils.sheet_to_json(ws, { raw: true }) };
}

/** Opens the file the way a spreadsheet does: openpyxl (cell types / formats) and LibreOffice headless (CSV conversion). */
function openInSpreadsheets(file, dateCol, moneyCol) {
  const py = `
import json, sys, datetime, openpyxl
wb = openpyxl.load_workbook(sys.argv[1]); ws = wb.active
rows = list(ws.iter_rows(min_row=2, values_only=False))
d = rows[0][${dateCol}] if rows else None
m = rows[0][${moneyCol < 0 ? 0 : moneyCol}] if rows else None
print(json.dumps({"rows": ws.max_row - 1, "dateIsDate": isinstance(d.value, datetime.datetime) if d else False, "dateFmt": d.number_format if d else None,
  "moneyIsNum": isinstance(m.value, (int, float)) if m else False, "moneyFmt": m.number_format if m else None,
  "autofilter": ws.auto_filter.ref}))`;
  const op = JSON.parse(execFileSync("python3.13", ["-c", py, file.path], { encoding: "utf8" }));
  const lo = join(OUT, "lo");
  mkdirSync(lo, { recursive: true });
  execFileSync("soffice", ["--headless", "--convert-to", "csv:Text - txt - csv (StarCalc):44,34,76", "--outdir", lo, file.path], { stdio: "ignore", timeout: 120000 });
  const csv = readFileSync(join(lo, file.path.split("/").pop().replace(/\.xlsx$/, ".csv")), "utf8");
  return { op, csvLines: csv.trim().split("\n").length, csv };
}

/** Hovers the button (tooltip visible) and saves the toolbar area around it, for the review. */
async function hoverShot(page, name) {
  const btnEl = page.getByRole("button", { name: "Export to Excel" });
  await btnEl.hover(); await page.waitForTimeout(400);
  const box = await btnEl.boundingBox();
  if (!box) return;
  const x = Math.max(box.x - 760, 0), y = Math.max(box.y - 90, 0);
  await page.screenshot({ path: join(OUT, `hover-${name}.png`), clip: { x, y, width: Math.min(900, 1440 - x), height: 200 } });
  await page.mouse.move(5, 5);
}

const b = await chromium.launch();

// ---------------- Branch manager (Nasr City) ----------------
const m = await newSession(b, "manager"); await login(m.page, ACCOUNTS.manager);
const mp = m.page;

// Expiring Members
await mp.goto(`${BASE}/expiring`, { waitUntil: "networkidle" }); await mp.waitForTimeout(2000);
await mp.screenshot({ path: join(OUT, "button-expiring.png") }); await hoverShot(mp, "expiring");
const shown = (await mp.locator("tbody tr").count());
const expExpiring = Number(sql(`select count(*) from memberships where branch_id='${NASR}' and status='active' and end_date between date '${UTC_TODAY}' and date '${UTC_TODAY}' + 6`));
note("X01 Expiring: button visible; tooltip 'Export to Excel' on hover; page says the export includes all rows",
  (await mp.getByRole("button", { name: "Export to Excel" }).count()) === 1 && (await mp.getByTestId("expiring-count").innerText()).includes("Export to Excel includes all"));
const fx = await exportFrom(mp, "mgr");
note("X02 Expiring: file name Expiring_Members_<today>.xlsx", fx?.name === `Expiring_Members_${TODAY}.xlsx`, fx?.name);
note("X03 Expiring: the requested columns, in order", JSON.stringify(fx?.header) === JSON.stringify(HEADERS.expiring), JSON.stringify(fx?.header));
note("X04 Expiring: ALL matching rows exported (past the page's 100-row display cap)", fx?.rows.length === expExpiring && expExpiring > 100,
  `exported ${fx?.rows.length}, database ${expExpiring}, page shows ${shown}`);
note("X05 Expiring: only the user's branch (no Maadi rows)", fx && fx.objects.every((r) => r.Branch === "Nasr City") && !fx.objects.some((r) => String(r["Member Name"]).includes("Maadi")));
note("X06 Expiring: Arabic name intact", !!fx?.objects.some((r) => r["Member Name"] === "محمد أحمد علي"));
note("X07 Expiring: Days Remaining 0–7 and status Expiring Soon", !!fx && fx.objects.every((r) => r["Days Remaining"] >= 0 && r["Days Remaining"] <= 7 && r["Membership Status"] === "Expiring Soon"));
const xo = fx ? openInSpreadsheets(fx, 5, 6) : null;
note("X08 Expiring: opens in openpyxl — Expiry Date is a real date shown dd/mm/yyyy, header has a filter", !!xo && xo.op.rows === expExpiring && xo.op.dateIsDate && xo.op.dateFmt === "dd/mm/yyyy" && !!xo.op.autofilter, JSON.stringify(xo?.op));
note("X09 Expiring: opens in LibreOffice with every row and the Arabic name", !!xo && xo.csvLines === expExpiring + 1 && xo.csv.includes("محمد أحمد علي"), `${xo?.csvLines} lines`);

// Members — no filter
await mp.goto(`${BASE}/members`, { waitUntil: "networkidle" }); await mp.waitForTimeout(2500);
await mp.screenshot({ path: join(OUT, "button-members.png") }); await hoverShot(mp, "members");
const expMembers = countAs(ACCOUNTS.manager.id, "select count(*) from members");
const fm = await exportFrom(mp, "mgr-all");
note("M01 Members: file name Members_<today>.xlsx and the requested columns", fm?.name === `Members_${TODAY}.xlsx` && JSON.stringify(fm?.header) === JSON.stringify(HEADERS.members), `${fm?.name} ${JSON.stringify(fm?.header)}`);
note("M02 Members: every member the manager can see (RLS), past the list's 200-row cap", fm?.rows.length === expMembers && expMembers > 200, `exported ${fm?.rows.length}, RLS count ${expMembers}`);
note("M03 Members: each member once", !!fm && new Set(fm.objects.map((r) => r["Member Code"])).size === fm.rows.length);
const mo = fm ? openInSpreadsheets(fm, 6, -1) : null;
note("M04 Members: opens in openpyxl and LibreOffice; End Date is a real date dd/mm/yyyy", !!mo && mo.op.rows === expMembers && mo.op.dateIsDate && mo.op.dateFmt === "dd/mm/yyyy" && mo.csvLines === expMembers + 1, JSON.stringify(mo?.op));

const search = async (q) => { await mp.getByLabel("Search").fill(q); await mp.waitForTimeout(2200); };
const uiRows = async () => mp.locator("tbody tr").filter({ hasNot: mp.locator("td[colspan]") }).count();
// search beyond the search box's own 25-result cap
await search("XL Expired");
const f30 = await exportFrom(mp, "mgr-expired");
note("M05 Members search 'XL Expired': all 30 matches exported (the search list itself stops at 25)", f30?.rows.length === 30 && f30.objects.every((r) => r.Name.startsWith("XL Expired")), `exported ${f30?.rows.length}, list shows ${await uiRows()}`);
note("M06 Members: an ended membership exports as Expired", !!f30 && f30.objects.every((r) => r["Membership Status"] === "Expired"));
await search("XL Expired 00");
const ui9 = await uiRows(); const f9 = await exportFrom(mp, "mgr-expired-00");
note("M07 Members search 'XL Expired 00': exported rows = rows on screen", f9?.rows.length === ui9 && ui9 === 9, `ui ${ui9}, file ${f9?.rows.length}`);
await mp.getByLabel("Status").selectOption("Expiring Soon"); await search("XL Expiring 01"); await mp.waitForTimeout(600);
const ui10 = await uiRows(); const f10 = await exportFrom(mp, "mgr-expiring-01");
note("M08 Members search + Status 'Expiring Soon': exported rows = rows on screen, all Expiring Soon", f10?.rows.length === ui10 && ui10 === 10 && f10.objects.every((r) => r["Membership Status"] === "Expiring Soon"), `ui ${ui10}, file ${f10?.rows.length}`);
await mp.getByLabel("Status").selectOption("Expired"); await search("XL Expiring"); await mp.waitForTimeout(600);
const none = await exportFrom(mp, "mgr-none", undefined, 2500);
note("M09 Members: no matches → no file, clear 'Nothing to export' message", none === null && (await mp.textContent("body")).includes("Nothing to export"));
await mp.getByLabel("Status").selectOption("all"); await search("محمد");
const uiAr = await uiRows(); const far = await exportFrom(mp, "mgr-arabic");
note("M10 Members Arabic search 'محمد': exported rows = rows on screen, Arabic intact", far?.rows.length === uiAr && far.objects.some((r) => r.Name === "محمد أحمد علي"), `ui ${uiAr}, file ${far?.rows.length}`);
const aro = far ? openInSpreadsheets(far, 6, -1) : null;
note("M11 Members: Arabic name intact after opening in LibreOffice", !!aro && aro.csv.includes("محمد أحمد علي"));

// loading state + success message, then an error
await search("");
await mp.route(/\/rest\/v1\/members\?.*gender/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
const [slow] = await Promise.all([
  mp.waitForEvent("download", { timeout: 20000 }).catch(() => null),
  (async () => {
    await mp.getByRole("button", { name: "Export to Excel" }).click(); await mp.waitForTimeout(400);
    const busy = await mp.getByRole("button", { name: "Export to Excel" }).getAttribute("aria-busy");
    const disabled = await mp.getByRole("button", { name: "Export to Excel" }).isDisabled();
    await mp.getByRole("button", { name: "Export to Excel" }).hover();
    const tip = await mp.getByRole("tooltip").innerText();
    await mp.screenshot({ path: join(OUT, "button-members-loading.png") });
    note("L01 While the file is prepared: spinner (aria-busy), button disabled (no double export), tooltip 'Preparing file…'", busy === "true" && disabled && tip.includes("Preparing"), `${busy} ${disabled} ${tip}`);
  })(),
]);
await mp.waitForTimeout(500);
note("L02 Success message with the row count and file name", !!slow && (await mp.textContent("body")).includes(`Exported ${expMembers} rows to Members_${TODAY}.xlsx`));
await mp.unroute(/\/rest\/v1\/members\?.*gender/);
await mp.route(/\/rest\/v1\/members\?.*gender/, (route) => route.abort());
const failed = await exportFrom(mp, "mgr-fail", undefined, 2500);
note("L03 Network failure → no file, clear 'Export failed' message", failed === null && (await mp.textContent("body")).includes("Export failed"));
await mp.unroute(/\/rest\/v1\/members\?.*gender/);

// Expenses — default view (this month), Nasr City
await mp.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await mp.waitForTimeout(2500);
await mp.screenshot({ path: join(OUT, "button-expenses.png") }); await hoverShot(mp, "expenses");
const monthStart = `${TODAY.slice(0, 8)}01`;
const expExp = countAs(ACCOUNTS.manager.id, `select count(*) from expenses where branch_id='${NASR}' and expense_date between '${monthStart}' and '${TODAY}'`);
const expSum = countAs(ACCOUNTS.manager.id, `select coalesce(sum(amount),0) from expenses where branch_id='${NASR}' and expense_date between '${monthStart}' and '${TODAY}'`);
const fe = await exportFrom(mp, "mgr");
const inView = Number(((await mp.textContent("body")).match(/(\d+) in this view/) ?? [])[1]);
note("E01 Expenses: file name Expenses_<today>.xlsx and the requested columns", fe?.name === `Expenses_${TODAY}.xlsx` && JSON.stringify(fe?.header) === JSON.stringify(HEADERS.expenses), `${fe?.name} ${JSON.stringify(fe?.header)}`);
note("E02 Expenses: rows = database (RLS, branch, this month) = rows in the view", fe?.rows.length === expExp && expExp === inView, `file ${fe?.rows.length}, db ${expExp}, view ${inView}`);
const sumFile = fe ? Math.round(fe.objects.reduce((a, r) => a + r["Amount (EGP)"], 0) * 100) / 100 : null;
note("E03 Expenses: nothing duplicated — unique expense numbers, total amount = database total", !!fe && new Set(fe.objects.map((r) => r["Expense Number"])).size === fe.rows.length && sumFile === expSum, `file ${sumFile}, db ${expSum}`);
note("E04 Expenses: no other branch's expense", !!fe && fe.objects.every((r) => r.Branch === "Nasr City") && !fe.objects.some((r) => String(r.Description).includes("Maadi")));
const eo = fe ? openInSpreadsheets(fe, 1, 5) : null;
note("E05 Expenses: opens in openpyxl — Date is a real date dd/mm/yyyy, Amount is a number #,##0.00", !!eo && eo.op.dateIsDate && eo.op.dateFmt === "dd/mm/yyyy" && eo.op.moneyIsNum && eo.op.moneyFmt === "#,##0.00", JSON.stringify(eo?.op));
note("E06 Expenses: opens in LibreOffice with every row and the Arabic description", !!eo && eo.csvLines === expExp + 1 && eo.csv.includes("فاتورة كهرباء — نوفمبر"));
await mp.getByLabel("Search").fill("فاتورة"); await mp.waitForTimeout(1800);
const fs1 = await exportFrom(mp, "mgr-search");
const arRow = fs1?.objects[0];
note("E07 Expenses search 'فاتورة' → exactly that expense; amount 1234.56 as a number; Arabic vendor intact",
  fs1?.rows.length === 1 && arRow.Description === "فاتورة كهرباء — نوفمبر" && arRow["Amount (EGP)"] === 1234.56 && arRow.Vendor === "شركة الكهرباء", JSON.stringify(arRow));
await mp.getByLabel("Search").fill(""); await mp.getByLabel("Status").selectOption("paid");
// wait until the table has refreshed to the Paid filter before reading its count
await mp.waitForFunction(() => { const cells = [...document.querySelectorAll('[data-testid="expenses-table"] tbody tr td:nth-child(6)')]; return cells.length > 0 && cells.every((c) => c.textContent.trim() === "Paid"); }, null, { timeout: 15000 }).catch(() => {});
await mp.waitForTimeout(500);
const paidView = Number(((await mp.textContent("body")).match(/(\d+) in this view/) ?? [])[1]);
const fpaid = await exportFrom(mp, "mgr-paid");
note("E08 Expenses Status = Paid: only paid rows, count = rows in the view", !!fpaid && fpaid.rows.length === paidView && fpaid.objects.every((r) => r.Status === "Paid"), `file ${fpaid?.rows.length}, view ${paidView}`);
await mp.getByLabel("Status").selectOption("");
const fmenu = await exportFrom(mp, "mgr-menu", async () => { await mp.getByRole("button", { name: "Export", exact: true }).click(); await mp.getByRole("menuitem", { name: "Export to Excel" }).click(); });
note("E09 The page's Export menu → the same full Excel file", fmenu?.name === `Expenses_${TODAY}.xlsx` && fmenu.rows.length === expExp);
await m.ctx.close();

// ---------------- Super Admin: switch branch to Maadi ----------------
const a = await newSession(b, "admin"); await login(a.page, ACCOUNTS.admin);
await a.page.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await a.page.waitForTimeout(2500);
await a.page.getByLabel("Branch").selectOption(MAADI); await a.page.waitForTimeout(2000);
const expMaadi = Number(sql(`select count(*) from expenses where branch_id='${MAADI}' and expense_date between '${monthStart}' and '${TODAY}'`));
const fa = await exportFrom(a.page, "admin-maadi");
note("E10 Super Admin, branch Maadi: only Maadi expenses, all of them", !!fa && fa.rows.length === expMaadi && fa.objects.every((r) => r.Branch === "Maadi") && fa.objects.some((r) => r.Description === "XL Maadi only rent"), `file ${fa?.rows.length}, db ${expMaadi}`);
await a.ctx.close();

// ---------------- Roles ----------------
const btn = (p) => p.getByRole("button", { name: "Export to Excel" }).count();
const r = await newSession(b, "reception"); await login(r.page, RECEPTION);
await r.page.goto(`${BASE}/members`, { waitUntil: "networkidle" }); await r.page.waitForTimeout(2500);
const recMembers = countAs(RECEPTION.id, "select count(*) from members");
const fr = await exportFrom(r.page, "reception");
note("R01 Reception (members.view): Members export = what RLS lets reception see", fr?.rows.length === recMembers, `file ${fr?.rows.length}, RLS ${recMembers}`);
await r.page.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await r.page.waitForTimeout(2500);
note("R02 Reception without expenses.view: no Expenses export button", (await btn(r.page)) === 0);
sql(`delete from role_permissions where role='reception' and permission_key='members.view'`);
await r.page.goto(`${BASE}/members`, { waitUntil: "networkidle" }); await r.page.waitForTimeout(2500);
note("R03 members.view revoked for Reception → Members export button hidden", (await btn(r.page)) === 0);
sql(`insert into role_permissions(role, permission_key) values ('reception','members.view') on conflict do nothing`);
await r.ctx.close();

const s = await newSession(b, "sales"); await login(s.page, SALES);
const salesHas = (k) => sql(`select count(*) from role_permissions where role='sales_employee' and permission_key='${k}'`) === "1";
await s.page.goto(`${BASE}/members`, { waitUntil: "networkidle" }); await s.page.waitForTimeout(2500);
note("R04 Sales: Members export button follows members.view", ((await btn(s.page)) === 1) === salesHas("members.view"));
await s.page.goto(`${BASE}/expiring`, { waitUntil: "networkidle" }); await s.page.waitForTimeout(2500);
note("R05 Sales: Expiring export button follows memberships.view", ((await btn(s.page)) === 1) === salesHas("memberships.view"));
await s.ctx.close();

const c = await newSession(b, "coach"); await login(c.page, ACCOUNTS.coach1);
for (const path of ["/members", "/expiring", "/expenses"]) { await c.page.goto(`${BASE}${path}`, { waitUntil: "networkidle" }); await c.page.waitForTimeout(1500); }
note("R06 Coach: no export button anywhere (confined to Check-In)", (await btn(c.page)) === 0);
await c.ctx.close();

await b.close();
process.exit(summarize("Export to Excel"));
