/**
 * LOCAL ONLY. Renew / Upgrade manual start date (migration 20261129000001). Checks: the Start Date field is prefilled with
 * the automatic date (current end date, or today if lapsed) and is editable; the New Expiry preview follows it; the saved
 * membership uses the chosen date (past and future) and start + duration; untouched field = old behaviour.
 * Creates its own members in the local throw-away DB. Run via upgrade_only_run.sh.
 */
import { chromium, BASE, ACCOUNTS, newSession, login, sql, note, summarize, shot, text } from "./common.mjs";
const NASR = "11111111-1111-1111-1111-111111111111", ADMIN = ACCOUNTS.admin.id;
const typeId = (n) => sql(`select id from membership_types where name='${n}'`);
const asAdmin = `select set_config('request.jwt.claims','{"role":"authenticated","sub":"${ADMIN}"}',false);`;
const register = (name, phone, type, startExpr) => sql(`${asAdmin} select member_id from public.register_membership(
  p_branch_id => '${NASR}', p_full_name => '${name}', p_phone => '${phone}', p_gender => 'male', p_date_of_birth => null,
  p_national_id => null, p_membership_type_id => '${typeId(type)}', p_receipt_number => 'MSD-${phone}', p_price => 1000,
  p_discount => 0, p_start_date => ${startExpr}, p_payment_method => 'cash', p_notes => null)`).split("\n").pop().trim();
const active = (m) => sql(`select t.name||'|'||ms.start_date||'|'||ms.end_date from memberships ms join membership_types t on t.id=ms.membership_type_id where ms.member_id='${m}' and ms.status='active'`);
const plusDays = (d, n) => sql(`select ('${d}'::date + ${n})::text`);
const dmy = (iso) => iso.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");
const dateBox = (page, label, part) => page.getByLabel(`${label} ${part}`, { exact: true });
async function readDate(page, label) {
  const [d, m, y] = await Promise.all(["day", "month", "year"].map((x) => dateBox(page, label, x).inputValue()));
  return `${y}-${m}-${d}`;
}
async function fillDate(page, label, iso) {
  const [y, m, d] = iso.split("-");
  await dateBox(page, label, "day").fill(d); await dateBox(page, label, "month").fill(m); await dateBox(page, label, "year").fill(y);
  await page.waitForTimeout(150);
}
const today = sql(`select (now() at time zone 'Africa/Cairo')::date`);

sql(`truncate device_verification_codes`);
const mRenew = register("MSD Renew", "01088880001", "One Month", "current_date - 5");     // active, ends today+25
const mKeep  = register("MSD Keep",  "01088880002", "One Month", "current_date - 5");
const mUpg   = register("MSD Upgrade", "01088880003", "One Month", "current_date - 40"); // lapsed (ended today-10)
const endRenew = sql(`select end_date from memberships where member_id='${mRenew}'`);

const browser = await chromium.launch();
const s = await newSession(browser, "admin"); await login(s.page, ACCOUNTS.admin); const p = s.page;
const card = (name) => p.locator("button").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
async function soldBy() { await p.getByPlaceholder("Search by name").fill("Sameh"); await p.waitForTimeout(1500); await p.locator("button", { hasText: /Sameh/ }).last().click(); }

// 1. Renew with a manual (future) date
await p.goto(`${BASE}/members/${mRenew}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1000);
await p.getByRole("button", { name: "Renew Membership" }).click(); await p.waitForTimeout(300);
const r0 = await readDate(p, "Start Date");
note("M01 Renew: Start Date (DD/MM/YYYY boxes) prefilled with the automatic date (current end date)", r0 === endRenew, `${r0} vs ${endRenew}`);
await card("One Month").click();
await fillDate(p, "Start Date", "2027-01-05");
note("M02 Renew: New Expiry follows the chosen date (2027-01-05 + 30)", (await text(p)).includes("New Expiry: 04/02/2027"));
await p.getByLabel("Receipt Number").fill("MSD-R1"); await p.getByLabel("Price", { exact: true }).fill("900");
await card("Cash").click(); await soldBy();
await shot(p, "M02-renew-manual-date");
await p.getByRole("button", { name: "Confirm Renewal" }).click(); await p.waitForTimeout(2500);
note("M03 Renew saved with the manual date: One Month 2027-01-05 -> 2027-02-04", active(mRenew) === "One Month|2027-01-05|2027-02-04", active(mRenew));
note("M04 Renew success message shows the new expiry", (await text(p)).includes("valid until 04/02/2027"));

// 2. Renew without touching the date = previous behaviour
await p.goto(`${BASE}/members/${mKeep}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1000);
const endKeep = sql(`select end_date from memberships where member_id='${mKeep}'`);
await p.getByRole("button", { name: "Renew Membership" }).click(); await p.waitForTimeout(300);
await card("One Month").click();
await p.getByLabel("Receipt Number").fill("MSD-R2"); await p.getByLabel("Price", { exact: true }).fill("900");
await card("Cash").click(); await soldBy();
await p.getByRole("button", { name: "Confirm Renewal" }).click(); await p.waitForTimeout(2500);
note("M05 Renew with the date untouched = old rule (starts at current end date)", active(mKeep) === `One Month|${endKeep}|${plusDays(endKeep, 30)}`, active(mKeep));

// 3. Upgrade a lapsed member with a manual PAST date
await p.goto(`${BASE}/members/${mUpg}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1000);
await p.getByRole("button", { name: "Upgrade Membership" }).click(); await p.waitForTimeout(300);
const u0 = await readDate(p, "Start Date");
note("M06 Upgrade: Start Date prefilled with today for a lapsed member", u0 === today, `${u0} vs ${today}`);
await card("Three Months").click();
await fillDate(p, "Start Date", "2026-11-01");
note("M07 Upgrade: New Expiry follows the chosen date (2026-11-01 + 90)", (await text(p)).includes("New Expiry: 30/01/2027"));
await p.getByLabel("New Package Price").fill("2500"); await p.getByLabel("Receipt Number").fill("MSD-U1");
await card("Cash").click(); await soldBy();
await p.getByRole("button", { name: "Continue" }).click(); await p.waitForTimeout(300);
note("M08 Upgrade confirm step shows New Start -> New Expiry", (await text(p)).includes("01/11/2026 → 30/01/2027"));
await shot(p, "M08-upgrade-confirm");
await p.getByRole("button", { name: "Confirm Upgrade" }).click(); await p.waitForTimeout(2500);
note("M09 Upgrade saved with the manual past date: Three Months 2026-11-01 -> 2027-01-30", active(mUpg) === "Three Months|2026-11-01|2027-01-30", active(mUpg));

// 4. DateField behaviour (New Member page)
await p.goto(`${BASE}/members/new`, { waitUntil: "networkidle" }); await p.waitForTimeout(1000);
note("M10 New Member: Start Date is three boxes (day / month / year), prefilled with today", (await readDate(p, "Start Date")) === today);
await dateBox(p, "Start Date", "day").fill("٠٥"); await dateBox(p, "Start Date", "month").fill("٠١"); await dateBox(p, "Start Date", "year").fill("٢٠٢٧"); await p.waitForTimeout(150);
note("M11 Arabic digits typed on an Arabic keyboard become English digits", (await readDate(p, "Start Date")) === "2027-01-05", await readDate(p, "Start Date"));
note("M12 readable line under the field (English)", (await p.getByTestId("start-date-readable").innerText()).startsWith("Tuesday 05 Jan 2027"));
await fillDate(p, "Start Date", "2026-02-30");
note("M13 impossible date (30/02/2026) shows an error", (await text(p)).includes("This date does not exist."));
await p.getByTestId("start-date").getByRole("button", { name: "Today" }).click(); await p.waitForTimeout(150);
note("M14 'Today' quick button fills today's date", (await readDate(p, "Start Date")) === today);
await dateBox(p, "Start Date", "day").fill(""); await dateBox(p, "Start Date", "day").pressSequentially("09"); await p.waitForTimeout(150);
note("M15 typing two digits in Day jumps to Month", await dateBox(p, "Start Date", "month").evaluate((el) => el === document.activeElement));
await shot(p, "M15-new-member-date");

// 5. Renew: impossible date blocks saving; quick buttons
await p.goto(`${BASE}/members/${mKeep}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1000);
await p.getByRole("button", { name: "Renew Membership" }).click(); await p.waitForTimeout(300);
await card("One Month").click(); await p.getByLabel("Receipt Number").fill("MSD-R9"); await p.getByLabel("Price", { exact: true }).fill("900");
await card("Cash").click(); await soldBy();
await fillDate(p, "Start Date", "2027-02-29");
note("M16 Renew: impossible date (29/02/2027) disables Confirm Renewal", await p.getByRole("button", { name: "Confirm Renewal" }).isDisabled());
await p.getByTestId("renew-start").getByRole("button", { name: "After current end" }).click(); await p.waitForTimeout(150);
const keepEnd = sql(`select end_date from memberships where member_id='${mKeep}' and status='active'`);
note("M17 'After current end' restores the automatic date and re-enables saving", (await readDate(p, "Start Date")) === keepEnd && (await p.getByRole("button", { name: "Confirm Renewal" }).isEnabled()));
note("M18 member page shows dates as dd/mm/yyyy (current expiry, history)", (await text(p)).includes(dmy(keepEnd)) && !(await text(p)).includes(`${keepEnd} →`));

// 6. Date of Birth saved through the boxes
await p.getByRole("button", { name: "Cancel Renewal" }).click();
await fillDate(p, "Date of Birth", "1995-07-14");
await p.getByRole("button", { name: "Save", exact: true }).first().click(); await p.waitForTimeout(2000);
note("M19 Date of Birth typed as 14/07/1995 is saved as 1995-07-14", sql(`select date_of_birth from members where id='${mKeep}'`) === "1995-07-14");

// 7. phone width
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await s.ctx.storageState() });
const mp = await mctx.newPage();
await mp.goto(`${BASE}/members/${mKeep}`, { waitUntil: "networkidle" }); await mp.waitForTimeout(1000);
await mp.getByRole("button", { name: "Renew Membership" }).click(); await mp.waitForTimeout(300);
const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
note("M20 phone 390 px: date boxes fit, no horizontal scroll", overflow <= 1, `overflow=${overflow}px`);
await shot(mp, "M20-phone-renew");
await browser.close();
process.exit(summarize("Manual start date (Renew / Upgrade)"));
