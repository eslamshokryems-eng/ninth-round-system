/**
 * LOCAL ONLY. dd/mm/yyyy everywhere (date boxes + English date display). For each page: no native date / datetime
 * inputs left, no raw YYYY-MM-DD shown to staff; plus the main date workflows on the new fields.
 * Run via upgrade_only_run.sh (same throw-away DB).
 */
import { chromium, BASE, ACCOUNTS, newSession, login, sql, note, summarize, shot, text } from "./common.mjs";
const NASR = "11111111-1111-1111-1111-111111111111", POOL = "1ead0013-0000-4000-8000-000000000013";
const box = (scope, label, part) => scope.getByLabel(`${label} ${part}`, { exact: true });
async function fillDate(scope, label, iso) {
  const [y, m, d] = iso.split("-");
  await box(scope, label, "day").fill(d); await box(scope, label, "month").fill(m); await box(scope, label, "year").fill(y);
}
async function readDate(scope, label) {
  const [d, m, y] = await Promise.all(["day", "month", "year"].map((x) => box(scope, label, x).inputValue()));
  return `${y}-${m}-${d}`;
}
const pad = (n) => String(n).padStart(2, "0");
sql(`truncate device_verification_codes`);
// a membership that expires soon so Expiring / Dashboard show a date
sql(`select set_config('request.jwt.claims','{"role":"authenticated","sub":"${ACCOUNTS.admin.id}"}',false);
     select public.register_membership(p_branch_id => '${NASR}', p_full_name => 'DTE Soon', p_phone => '01077771111', p_gender => 'male',
       p_date_of_birth => null, p_national_id => null, p_membership_type_id => (select id from membership_types where name='One Month'),
       p_receipt_number => 'DTE-1', p_price => 1000, p_discount => 0, p_start_date => current_date - 27, p_payment_method => 'cash', p_notes => null)`);

const browser = await chromium.launch();
const s = await newSession(browser, "admin"); await login(s.page, ACCOUNTS.admin); const p = s.page;
const ISO_RE = /\b20\d\d-\d\d-\d\d\b/;
async function checkPage(id, path, label, before) {
  await p.goto(`${BASE}${path}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
  if (before) await before();
  const natives = await p.locator('input[type="date"], input[type="datetime-local"]').count();
  const t = await text(p);
  note(`${id} ${label}: no native date inputs, no raw YYYY-MM-DD on screen`, natives === 0 && !ISO_RE.test(t), natives ? `${natives} native input(s)` : (t.match(ISO_RE) ?? [""])[0]);
}
await checkPage("D01", "/members", "Members list");
await checkPage("D02", "/expiring", "Expiring");
await checkPage("D03", "/dashboard", "Dashboard");
await checkPage("D04", "/check-in-history", "Check-in history");
await checkPage("D05", "/trainers", "Trainers");
await checkPage("D06", "/receipts", "Payments / Receipts");
await checkPage("D07", "/reports", "Reports · Revenue");
await checkPage("D08", "/reports", "Reports · Memberships", async () => { await p.getByRole("button", { name: "Memberships", exact: true }).click(); await p.waitForTimeout(1200); });
await checkPage("D09", "/performance", "Performance");
await checkPage("D10", "/hr", "HR · Leave Requests", async () => { await p.getByRole("button", { name: "Leave Requests" }).click(); await p.waitForTimeout(1000); });
await checkPage("D11", "/hr", "HR · Payroll", async () => { await p.getByRole("button", { name: "Payroll" }).click(); await p.waitForTimeout(1000); });
await checkPage("D12", "/audit-log", "Audit log");
await checkPage("D13", "/sales/leads", "Sales · leads list");
await checkPage("D14", "/sales/followups", "Sales · follow-ups");
await checkPage("D15", `/sales/leads/${POOL}`, "Sales · lead page");

// expiring shows the date as dd/mm/yyyy
const soonEnd = sql(`select end_date from memberships m join members x on x.id=m.member_id where x.full_name='DTE Soon'`);
// branch pages (Expiring, Leave) need a branch: Nasr reception account
const r = await newSession(browser, "reception1"); await login(r.page, { email: "reception1@9thround.local" }); const rp = r.page;
await rp.goto(`${BASE}/expiring`, { waitUntil: "networkidle" }); await rp.waitForTimeout(2000);
note("D16 Expiring (branch reception) shows the end date as dd/mm/yyyy and no raw YYYY-MM-DD", (await text(rp)).includes(soonEnd.split("-").reverse().join("/")) && !ISO_RE.test(await text(rp)));

// Members filter: complete date filters, half-typed date does not
await p.goto(`${BASE}/members`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
const rowsAll = await p.locator("tbody tr").count();
await box(p, "Expiration From", "day").fill("01"); await p.waitForTimeout(300);
const rowsPartial = await p.locator("tbody tr").count();
await fillDate(p, "Expiration From", "2099-01-01"); await p.waitForTimeout(500);
const rowsFuture = await p.locator("tbody tr").count();
note("D17 Members filter: half-typed date ignored, complete date filters (none expire after 01/01/2099)", rowsPartial === rowsAll && rowsAll > 0 && rowsFuture <= 1, `${rowsAll}/${rowsPartial}/${rowsFuture}`);

// Reports: presets fill the boxes, typed range applies
await p.goto(`${BASE}/reports`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
await p.getByRole("button", { name: "Last Month" }).click(); await p.waitForTimeout(800);
const now = new Date(); const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
note("D18 Reports 'Last Month' preset fills From with the 1st of last month (boxes)", (await readDate(p, "From")) === `${lm.getFullYear()}-${pad(lm.getMonth() + 1)}-01`, await readDate(p, "From"));
await shot(p, "D18-reports-range");

// Lead page: schedule a follow-up with the date + time boxes
await p.goto(`${BASE}/sales/leads/${POOL}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
const due = new Date(Date.now() + 3 * 86400000); const dueIso = `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`;
await fillDate(p, "Due", dueIso);
await box(p, "Due", "hour").fill("04"); await box(p, "Due", "minute").fill("30");
await p.getByRole("group", { name: "Due time" }).getByRole("button", { name: "PM" }).click();
await p.getByRole("button", { name: "Schedule", exact: true }).click(); await p.waitForTimeout(2500);
const saved = sql(`select to_char(due_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') from lead_followups where lead_id='${POOL}' order by created_at desc limit 1`);
note("D19 Lead follow-up scheduled from DD/MM/YYYY + 04:30 PM boxes is saved as 16:30 local", saved === `${dueIso} 16:30`, saved);
await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(1500);
note("D20 the follow-up is listed as dd/mm/yyyy 04:30 PM", (await text(p)).includes(`${dueIso.split("-").reverse().join("/")} 04:30 PM`));
await shot(p, "D20-lead-followup");

// HR leave request with the boxes
await rp.goto(`${BASE}/hr`, { waitUntil: "networkidle" }); await rp.waitForTimeout(1200);
await rp.getByRole("button", { name: "Leave Requests" }).click(); await rp.waitForTimeout(1500);
await fillDate(rp, "Start date", "2027-03-10"); await fillDate(rp, "End date", "2027-03-12");
await rp.getByLabel("Reason").fill("DTE leave");
await rp.getByRole("button", { name: "Submit Request" }).click(); await rp.waitForTimeout(2500);
note("D21 HR leave request from the boxes saved as 2027-03-10 → 2027-03-12 and listed as 10/03/2027 → 12/03/2027",
  sql(`select start_date||'|'||end_date from leave_requests where reason='DTE leave'`) === "2027-03-10|2027-03-12" && (await text(rp)).includes("10/03/2027 → 12/03/2027"));
await shot(rp, "D21-leave");

// phone width on the reports page (two date fields + presets)
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await s.ctx.storageState() });
const mp = await mctx.newPage(); await mp.goto(`${BASE}/reports`, { waitUntil: "networkidle" }); await mp.waitForTimeout(1200);
const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
note("D22 phone 390 px: Reports date range fits, no horizontal scroll", overflow <= 1, `overflow=${overflow}px`);
await shot(mp, "D22-phone-reports");
await browser.close();
process.exit(summarize("Dates everywhere (dd/mm/yyyy)"));
