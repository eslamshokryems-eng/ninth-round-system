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
const renewStart = p.getByLabel("Start Date");
note("M01 Renew: Start Date field shown, prefilled with the automatic date (current end date)", (await renewStart.inputValue()) === endRenew, `${await renewStart.inputValue()} vs ${endRenew}`);
await card("One Month").click();
await renewStart.fill("2027-01-05"); await p.waitForTimeout(200);
note("M02 Renew: New Expiry follows the chosen date (2027-01-05 + 30)", (await text(p)).includes("New Expiry: 2027-02-04"));
await p.getByLabel("Receipt Number").fill("MSD-R1"); await p.getByLabel("Price", { exact: true }).fill("900");
await card("Cash").click(); await soldBy();
await shot(p, "M02-renew-manual-date");
await p.getByRole("button", { name: "Confirm Renewal" }).click(); await p.waitForTimeout(2500);
note("M03 Renew saved with the manual date: One Month 2027-01-05 -> 2027-02-04", active(mRenew) === "One Month|2027-01-05|2027-02-04", active(mRenew));
note("M04 Renew success message shows the new expiry", (await text(p)).includes("valid until 2027-02-04"));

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
const upStart = p.getByLabel("Start Date");
note("M06 Upgrade: Start Date prefilled with today for a lapsed member", (await upStart.inputValue()) === today, `${await upStart.inputValue()} vs ${today}`);
await card("Three Months").click();
await upStart.fill("2026-11-01"); await p.waitForTimeout(200);
note("M07 Upgrade: New Expiry follows the chosen date (2026-11-01 + 90)", (await text(p)).includes("New Expiry: 2027-01-30"));
await p.getByLabel("New Package Price").fill("2500"); await p.getByLabel("Receipt Number").fill("MSD-U1");
await card("Cash").click(); await soldBy();
await p.getByRole("button", { name: "Continue" }).click(); await p.waitForTimeout(300);
note("M08 Upgrade confirm step shows New Start -> New Expiry", (await text(p)).includes("2026-11-01 → 2027-01-30"));
await shot(p, "M08-upgrade-confirm");
await p.getByRole("button", { name: "Confirm Upgrade" }).click(); await p.waitForTimeout(2500);
note("M09 Upgrade saved with the manual past date: Three Months 2026-11-01 -> 2027-01-30", active(mUpg) === "Three Months|2026-11-01|2027-01-30", active(mUpg));

// 4. New Member registration and Add Package still have their own editable dates (unchanged)
await p.goto(`${BASE}/members/new`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
note("M10 New Member registration: Start Date still editable", (await p.getByLabel("Start Date").isEditable()));
await browser.close();
process.exit(summarize("Manual start date (Renew / Upgrade)"));
