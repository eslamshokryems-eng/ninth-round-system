/**
 * LOCAL ONLY. Upgrade-only package "2 months" (60 days), migration 20261128000001.
 * Checks: hidden in New Member registration, Renew, Add Package, Memberships catalogue and Sales lead form; offered in
 * Upgrade (only above shorter packages, existing rule); preview + server dates = greatest(current end, today) + 60 days;
 * a real Upgrade through the UI. Creates its own members in the local throw-away DB. Run via upgrade_only_run.sh.
 */
import { chromium, BASE, ACCOUNTS, newSession, login, sql, note, summarize, shot, text } from "./common.mjs";
const NASR = "11111111-1111-1111-1111-111111111111", ADMIN = ACCOUNTS.admin.id;
const typeId = (n) => sql(`select id from membership_types where name='${n}'`);
const asAdmin = `select set_config('request.jwt.claims','{"role":"authenticated","sub":"${ADMIN}"}',false);`;
const register = (name, phone, type, startExpr) => sql(`${asAdmin} select member_id from public.register_membership(
  p_branch_id => '${NASR}', p_full_name => '${name}', p_phone => '${phone}', p_gender => 'male', p_date_of_birth => null,
  p_national_id => null, p_membership_type_id => '${typeId(type)}', p_receipt_number => 'UPO-${phone}', p_price => 1000,
  p_discount => 0, p_start_date => ${startExpr}, p_payment_method => 'cash', p_notes => null)`).split("\n").pop().trim();
const cairoToday = () => sql(`select (now() at time zone 'Africa/Cairo')::date`);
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
const plusDays = (d, n) => sql(`select ('${d}'::date + ${n})::text`);

sql(`truncate device_verification_codes`);
const mFuture = register("UPO Future", "01099990001", "One Month", "current_date - 5");     // ends today+25
const mLapsed = register("UPO Lapsed", "01099990002", "One Month", "current_date - 40");    // ends today-10, still 'active'
const mThree  = register("UPO Three",  "01099990003", "Three Months", "current_date");      // 90 days > 60
const endOf = (m) => sql(`select end_date from memberships where member_id='${m}' and status='active'`);

const browser = await chromium.launch();
const s = await newSession(browser, "admin"); await login(s.page, ACCOUNTS.admin); const p = s.page;
const cardNames = async () => p.locator("button").allInnerTexts();

// 1. New Member registration
await p.goto(`${BASE}/members/new`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
let b = await cardNames();
note("U01 New Member: '2 months' hidden, 'Two Months' still offered", !b.includes("2 months") && b.includes("Two Months"), b.filter((x) => /month|annual|vip|training/i.test(x)).join(" | "));
await shot(p, "U01-new-member");

// 2. member page: Renew / Add Package / Upgrade
await p.goto(`${BASE}/members/${mFuture}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
await p.getByRole("button", { name: "Renew Membership" }).click(); await p.waitForTimeout(300);
b = await cardNames();
note("U02 Renew: '2 months' hidden, 'Two Months' still offered", !b.includes("2 months") && b.includes("Two Months"));
await shot(p, "U02-renew");
await p.getByRole("button", { name: "Cancel Renewal" }).click();
await p.getByRole("button", { name: "+ Add Package" }).click(); await p.waitForTimeout(300);
b = await cardNames();
note("U03 Add Package: '2 months' hidden, 'Two Months' still offered", !b.includes("2 months") && b.includes("Two Months"));
await p.getByRole("button", { name: "Cancel", exact: true }).first().click();
await p.getByRole("button", { name: "Upgrade Membership" }).click(); await p.waitForTimeout(300);
b = await cardNames();
const upgradeOpts = ["Two Months", "2 months", "Three Months", "Six Months", "Annual"];
note("U04 Upgrade (from One Month): '2 months' offered next to every existing option", upgradeOpts.every((o) => b.includes(o)) && !b.includes("VIP"));
const oldEnd = endOf(mFuture), expected = plusDays(oldEnd, 60);
await p.locator("button").filter({ hasText: /^\s*2 months\s*$/ }).first().click(); await p.waitForTimeout(300);
let t = await text(p);
note("U05 Upgrade preview: New Expiry = current end + 60 days", t.includes(`New Expiry: ${dmy(expected)}`), `current end ${oldEnd}, expected ${expected}`);
await shot(p, "U05-upgrade-preview");
await p.getByLabel("New Package Price").fill("1800");
await p.getByLabel("Receipt Number").fill("UPO-UPG-1");
await p.locator("button").filter({ hasText: /^\s*Cash\s*$/ }).first().click();
await p.getByPlaceholder("Search by name").fill("Sameh"); await p.waitForTimeout(1500);
await p.locator("button", { hasText: /Sameh/ }).last().click();
await p.getByRole("button", { name: "Continue" }).click(); await p.waitForTimeout(300);
await p.getByRole("button", { name: "Confirm Upgrade" }).click(); await p.waitForTimeout(2500);
t = await text(p);
const row = sql(`select t.name||'|'||m.start_date||'|'||m.end_date||'|'||(m.end_date-m.start_date) from memberships m join membership_types t on t.id=m.membership_type_id where m.member_id='${mFuture}' and m.status='active'`);
const oldStatus = sql(`select string_agg(status::text, ',' order by created_at) from memberships where member_id='${mFuture}'`);
note("U06 Upgrade saved: active '2 months', start = old end, end = start + 60", row === `2 months|${oldEnd}|${expected}|60`, row);
note("U07 previous One Month membership closed (expired), success message shown", oldStatus === "expired,active" && t.includes(`Upgraded to 2 months`) && t.includes(dmy(expected)), oldStatus);
await shot(p, "U07-upgraded");

// 3. lapsed member (end date already passed): start = today
await p.goto(`${BASE}/members/${mLapsed}`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await p.getByRole("button", { name: "Upgrade Membership" }).click(); await p.waitForTimeout(300);
await p.locator("button").filter({ hasText: /^\s*2 months\s*$/ }).first().click(); await p.waitForTimeout(300);
const today = cairoToday(), expLapsed = plusDays(today, 60);
t = await text(p);
const shown = (t.match(/New Expiry: (\d{2}\/\d{2}\/\d{4})/) ?? [])[1];
note("U08 lapsed member preview: New Expiry = today + 60", shown === dmy(expLapsed), `shown ${shown}, expected ${expLapsed}`);
const srv = sql(`${asAdmin} select start_date||'|'||end_date from public.renew_membership(p_member_id => '${mLapsed}', p_membership_type_id => '${typeId("2 months")}', p_receipt_number => 'UPO-UPG-2', p_price => 1800, p_discount => 0, p_payment_method => 'cash', p_notes => 'Upgraded from One Month to 2 months')`).split("\n").pop();
note("U09 lapsed member server dates: start = today, end = today + 60", srv === `${today}|${expLapsed}`, srv);

// 4. existing rule kept: no '2 months' above a longer package
await p.goto(`${BASE}/members/${mThree}`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await p.getByRole("button", { name: "Upgrade Membership" }).click(); await p.waitForTimeout(300);
b = await cardNames();
note("U10 Upgrade from Three Months: '2 months' / 'Two Months' not offered (only longer packages)", !b.includes("2 months") && !b.includes("Two Months") && b.includes("Six Months"));

// 5. other screens that list packages
await p.goto(`${BASE}/memberships`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
t = await text(p);
note("U11 Memberships catalogue: '2 months' hidden", !/\b2 months\b/.test(t) && t.includes("Two Months"));
await p.goto(`${BASE}/sales/leads/new`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
b = await cardNames(); t = await text(p);
note("U12 Sales new lead form: '2 months' hidden", !b.includes("2 months") && !/\b2 months\b/.test(t));
await browser.close();
process.exit(summarize("Upgrade-only package"));
