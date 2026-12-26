/**
 * LOCAL ONLY. Sales employees enter receipts (20261226000001 + the web changes on feat/sales-enter-receipts).
 * Checks: the Sales menu shows Add Member (not HR, not Check-In); Add Member opens for Sales with "Sold By" locked to
 * the signed-in seller; the saved receipt is credited to and entered by that seller; Renew / Add Package / Upgrade show
 * for Sales on a member page; a manager sees "Entered By" on Payments / Receipts. Run via
 * supabase/tests/sales_receipts/browser_run.sh. Device verification is pre-trusted with a local cookie (fixture only).
 */
import { chromium, BASE, ACCOUNTS, newSession, sql, note, summarize, shot, text } from "./common.mjs";
import { createHash } from "node:crypto";

const SALES1 = { email: "sales1@9thround.local", id: "aaaa0021-0000-4000-8000-000000000021", name: "Nasr Sales One" };
const NASR = "11111111-1111-1111-1111-111111111111";
const TOKEN = "local-fixture-device-token";

// Fixture: pre-trust one device for the two accounts this run signs in with (the local mailer can't deliver codes).
const tokenHash = createHash("sha256").update(TOKEN).digest("hex");
for (const id of [SALES1.id, ACCOUNTS.manager.id]) {
  sql(`insert into trusted_devices (user_id, device_token_hash, device_name, expires_at) values ('${id}', '${tokenHash}', 'local fixture', now() + interval '1 day') on conflict do nothing`);
}

async function signIn(browser, account, label) {
  const s = await newSession(browser, label);
  await s.ctx.addCookies([{ name: "td", value: TOKEN, url: BASE }]);
  await s.page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await s.page.locator('input[autocomplete="username"]').first().fill(account.email);
  await s.page.locator('input[type="password"]').first().fill("demo1234");
  await s.page.locator('button[type="submit"]').first().click();
  await s.page.waitForFunction(() => document.querySelector("aside a") !== null, null, { timeout: 45000 }).catch(() => {});
  await s.page.waitForTimeout(1500);
  return s;
}

const browser = await chromium.launch();
const sales = await signIn(browser, SALES1, "sales1");
const p = sales.page;
const navText = await p.locator("aside").first().innerText().catch(() => "");
note("E01 Sales menu shows Add Member", /Add Member/.test(navText), navText.replace(/\s+/g, " ").slice(0, 200));
note("E02 Sales menu still hides HR and Scan Check-In", !/\bHR\b/.test(navText) && !/Scan Check-In/.test(navText));

// Add Member as Sales
await p.goto(`${BASE}/members/new`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
const body0 = await text(p);
note("E03 Add Member opens for Sales", !/not available for your account/.test(body0) && /Save Membership/.test(body0));
note("E04 Sold By shows the signed-in seller", body0.includes(SALES1.name));
const soldByCard = p.locator("div", { hasText: SALES1.name }).filter({ has: p.locator("span") }).last();
note("E05 Sold By is locked (no Change button next to it)", (await soldByCard.locator('button:has-text("Change")').count()) === 0);
await p.getByLabel("Receipt Number").fill("SER-1");
await p.getByLabel("Full Name").fill("Receipt Test Member");
await p.getByLabel("Mobile Number").fill("01077770001");
await p.locator("button").filter({ hasText: /^\s*Male\s*$/ }).first().click();
await p.locator("button").filter({ hasText: /^\s*One Month\s*$/ }).first().click();
await p.getByLabel("Price", { exact: true }).fill("1800");
await p.locator("button").filter({ hasText: /^\s*Cash\s*$/ }).first().click();
await shot(p, "E05-sales-add-member");
await p.getByRole("button", { name: "Save Membership" }).click(); await p.waitForTimeout(3500);
const saved = sql(`select coalesce(sold_by::text,'-')||'|'||coalesce(created_by::text,'-') from memberships where receipt_number='SER-1'`);
note("E06 Receipt saved, credited to and created by the seller", saved === `${SALES1.id}|${SALES1.id}`, saved);
const pay = sql(`select p.received_by||'|'||p.amount::int from membership_payments p join memberships m on m.id=p.membership_id where m.receipt_number='SER-1'`);
note("E07 Payment row entered by the seller for 1800", pay === `${SALES1.id}|1800`, pay);
await shot(p, "E07-sales-add-member-saved");

// Member page: money actions visible for Sales
const memberId = sql(`select member_id from memberships where receipt_number='SER-1'`);
await p.goto(`${BASE}/members/${memberId}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
const body1 = await text(p);
note("E08 Member page shows Renew / Add Package / Upgrade for Sales",
  /Renew Membership/.test(body1) && /\+ Add Package/.test(body1) && /Upgrade Membership/.test(body1));
await p.getByRole("button", { name: "Renew Membership" }).click(); await p.waitForTimeout(400);
note("E09 Renew form shows the seller locked", (await text(p)).includes(SALES1.name));
await p.locator("button").filter({ hasText: /^\s*One Month\s*$/ }).first().click();
await p.getByLabel("Receipt Number").fill("SER-2"); await p.getByLabel("Price", { exact: true }).fill("1800");
await p.locator("button").filter({ hasText: /^\s*Cash\s*$/ }).first().click();
await shot(p, "E09-sales-renew");
await p.getByRole("button", { name: "Confirm Renewal" }).click(); await p.waitForTimeout(3000);
const ren = sql(`select coalesce(sold_by::text,'-')||'|'||status from memberships where receipt_number='SER-2'`);
note("E10 Renewal saved by Sales and credited to them", ren === `${SALES1.id}|active`, ren);
note("E11 No browser errors on the Sales run", sales.errors.filter((e) => !/status of (500|429)/.test(e)).length === 0, sales.errors.slice(0, 3).join(" | "));

// Manager: Entered By on Payments / Receipts
const mgr = await signIn(browser, ACCOUNTS.manager, "manager");
await mgr.page.goto(`${BASE}/receipts`, { waitUntil: "networkidle" }); await mgr.page.waitForTimeout(2500);
const body2 = await text(mgr.page);
note("E12 Receipts page has an Entered By column", /Entered By/i.test(body2));
note("E13 The Sales receipt shows the seller as Entered By", body2.includes("SER-1") && body2.includes(SALES1.name));
await shot(mgr.page, "E13-manager-receipts");

await browser.close();
process.exit(summarize("Sales enter receipts"));
