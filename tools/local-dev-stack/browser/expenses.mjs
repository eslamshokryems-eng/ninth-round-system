/**
 * LOCAL ONLY. Expenses Management (migration 20261202000001) end to end in the browser: sidebar by permission, reception
 * without access, create with invoice upload, open attachment, edit while pending, approve, pay exactly once (second tab),
 * void with reason, filters/search, reports (revenue / expenses / net), categories, branch isolation, record-as-paid,
 * validation, phone width. Run via supabase/tests/expenses/browser_run.sh.
 */
import { writeFileSync } from "node:fs";
import { chromium, BASE, ACCOUNTS, newSession, login, sql, note, summarize, shot, text } from "./common.mjs";
const NASR = "11111111-1111-1111-1111-111111111111", MAADI = "22222222-2222-2222-2222-222222222222";
const box = (scope, label, part) => scope.getByLabel(`${label} ${part}`, { exact: true });
async function fillDate(scope, label, iso) { const [y, m, d] = iso.split("-"); await box(scope, label, "day").fill(d); await box(scope, label, "month").fill(m); await box(scope, label, "year").fill(y); }
const card = (p, name) => p.locator("button").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
const PDF = "/tmp/expense-invoice-test.pdf";
writeFileSync(PDF, "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
sql(`truncate device_verification_codes`);
// a Maadi expense the Nasr manager must never see
sql(`select set_config('request.jwt.claims','{"role":"authenticated","sub":"${ACCOUNTS.admin.id}"}',false);
     select public.create_expense('${MAADI}', (select id from public.expense_categories where name='Equipment'), current_date, 'Maadi dumbbells', 5000, 'cash')`);

const browser = await chromium.launch();
const m = await newSession(browser, "manager"); await login(m.page, ACCOUNTS.manager); const p = m.page;
await p.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
note("B01 manager sees 'Expenses' in the sidebar", (await p.getByRole("link", { name: "Expenses", exact: true }).count()) > 0);

// create with invoice
await p.goto(`${BASE}/expenses/new`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
await fillDate(p, "Expense Date", "2026-11-28");
await p.getByLabel("Category").selectOption({ label: "Rent" });
await p.getByLabel("Description").fill("December rent advance");
await p.getByLabel("Amount (EGP)").fill("12000");
await card(p, "Bank Transfer").click();
note("B02 'Paid from' follows the payment method (Bank Transfer -> Bank account)", (await p.getByTestId("paid-from").innerText()).includes("Bank account"));
await p.getByLabel("Recipient / Vendor (optional)").fill("Landlord Co.");
await p.getByLabel("Invoice or receipt").setInputFiles(PDF);
await shot(p, "B02-new-expense");
await p.getByRole("button", { name: "Save Expense" }).click();
await p.waitForURL(/\/expenses\/[0-9a-f-]{36}/, { timeout: 15000 }); await p.waitForTimeout(1500);
const eid = p.url().match(/expenses\/([0-9a-f-]{36})/)[1];
let row = sql(`select expense_number||'|'||status||'|'||amount||'|'||paid_from||'|'||(attachment_path like '${NASR}/%')||'|'||attachment_type from expenses where id='${eid}'`);
note("B03 saved as Pending with number, amount, paid-from and the PDF stored under the branch folder", /^EXP-\d{6}\|pending\|12000\.00\|bank_account\|true\|application\/pdf$/.test(row), row);
let t = await text(p);
note("B04 detail page: Pending badge, 'Not counted until it is paid', invoice link", t.includes("Pending") && t.includes("Not counted until it is paid") && t.includes("expense-invoice-test.pdf"));
const signedGet = m.ctx.waitForEvent("response", { predicate: (r) => r.request().method() === "GET" && /\/storage\/v1\/object\/sign\/expense-attachments\/.+\?token=/.test(r.url()), timeout: 10000 }).catch(() => null);
await p.getByRole("button", { name: /expense-invoice-test\.pdf/ }).click();
const sresp = await signedGet;
note("B05 the invoice opens through a short-lived signed link (200, application/pdf)", !!sresp && sresp.status() === 200 && (sresp.headers()["content-type"] ?? "").includes("application/pdf"), sresp ? `${sresp.status()} ${sresp.headers()["content-type"]}` : "no signed download");
for (const pg of m.ctx.pages()) if (pg !== p) await pg.close().catch(() => {});

// edit while pending
await p.getByRole("button", { name: "Edit", exact: true }).click(); await p.waitForTimeout(500);
await p.getByLabel("Amount (EGP)").fill("12500");
await p.getByRole("button", { name: "Save Changes" }).click(); await p.waitForTimeout(1500);
note("B06 edit a pending expense (amount 12,000 -> 12,500), audited with the changed field",
  sql(`select amount from expenses where id='${eid}'`) === "12500.00" && sql(`select metadata->>'changed' from admin_audit_log where action='expense_edited' and target_id='${eid}'`).includes("amount"));

// approve, then pay in tab 1 while tab 2 still shows "approved"
await p.getByRole("button", { name: "Approve", exact: true }).click(); await p.waitForTimeout(1500);
note("B07 approved: status Approved, Edit no longer offered", (await text(p)).includes("Approved") && (await p.getByRole("button", { name: "Edit", exact: true }).count()) === 0);
const p2 = await m.ctx.newPage(); await p2.goto(`${BASE}/expenses/${eid}`, { waitUntil: "networkidle" }); await p2.waitForTimeout(1500);
await p.getByRole("button", { name: "Mark as Paid" }).click(); await p.getByRole("button", { name: "Confirm Payment" }).click(); await p.waitForTimeout(1500);
note("B08 mark as paid (with confirmation): status Paid, 'Counts as money out.'", (await text(p)).includes("Counts as money out."));
await p2.getByRole("button", { name: "Mark as Paid" }).click(); await p2.getByRole("button", { name: "Confirm Payment" }).click(); await p2.waitForTimeout(2000);
const t2 = await text(p2);
note("B09 second tab paying the same expense is refused and refreshes to Paid; paid exactly once in the audit log",
  t2.includes("isn't allowed for the expense's current status") && t2.includes("Counts as money out.") &&
  sql(`select count(*) from admin_audit_log where action='expense_paid' and target_id='${eid}'`) === "1");
await shot(p2, "B09-second-tab-refused"); await p2.close();

// list: filters + search + no Maadi data
await p.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await p.waitForTimeout(1500);
await fillDate(p, "From", "2026-11-01"); await p.waitForTimeout(1200);
t = await text(p);
note("B10 list shows the expense with Paid status and totals; the Maadi expense is not visible (branch isolation)",
  t.includes("December rent advance") && t.includes("Paid in this view") && !t.includes("Maadi dumbbells"));
await p.getByLabel("Status").selectOption("pending"); await p.waitForTimeout(1000);
note("B11 status filter Pending hides the paid expense", !(await text(p)).includes("December rent advance"));
await p.getByLabel("Status").selectOption(""); await p.getByLabel("Search").fill("landlord co"); await p.waitForTimeout(1000);
note("B12 search by vendor finds it", (await p.getByTestId("expenses-table").innerText()).includes("December rent advance"));
await shot(p, "B12-expenses-list");

// reports
await p.goto(`${BASE}/expenses/reports`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
await fillDate(p, "From", "2026-11-01"); await fillDate(p, "To", "2026-11-30"); await p.waitForTimeout(1800);
t = await p.getByTestId("expense-kpis").innerText();
const rev = Number(sql(`select coalesce((select sum(mp.amount) from membership_payments mp join memberships ms on ms.id=mp.membership_id where ms.branch_id='${NASR}' and mp.payment_date between '2026-11-01' and '2026-11-30'),0) + coalesce((select sum(total_price) from other_sales where branch_id='${NASR}' and (created_at at time zone 'Africa/Cairo')::date between '2026-11-01' and '2026-11-30'),0)`));
const fmt = (v) => `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;
note("B13 reports: Revenue, Expenses paid 12,500 and Net = revenue − expenses (existing revenue definition)",
  /expenses paid/i.test(t) && t.includes(fmt(12500)) && t.includes(fmt(rev)) && t.includes(fmt(rev - 12500)), `rev=${rev} kpis=${t.replace(/\s+/g, " ")}`);
const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10000 }).catch(() => null), p.getByRole("button", { name: "Export Excel" }).click()]);
note("B14 export to Excel downloads a file", !!dl && (await dl.suggestedFilename()).endsWith(".xlsx"));
await shot(p, "B14-expense-reports");

// void the paid expense
await p.goto(`${BASE}/expenses/${eid}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
await p.getByRole("button", { name: /Void/ }).click();
await p.getByLabel(/Reason for voiding/).fill("Landlord refunded, paid twice");
await p.getByRole("button", { name: "Confirm Cancel" }).click(); await p.waitForTimeout(1500);
t = await text(p);
note("B15 void a paid expense with a reason: Cancelled, 'no longer counts', reason in history", t.includes("Voided after payment") && t.includes("Landlord refunded, paid twice"));
note("B16 after the void the period's paid total is 0", sql(`select set_config('request.jwt.claims','{"role":"authenticated","sub":"${ACCOUNTS.manager.id}"}',false); select public.expense_summary('${NASR}', '2026-11-01', '2026-11-30')->>'paid_total'`).split("\n").pop() === "0");

// record-as-paid + validation
await p.goto(`${BASE}/expenses/new`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
await p.getByLabel("Category").selectOption({ label: "Cleaning and Supplies" });
await p.getByLabel("Description").fill("Cleaning supplies");
await p.getByLabel("Amount (EGP)").fill("0"); await card(p, "Cash").click();
await p.getByRole("button", { name: "Save Expense" }).click(); await p.waitForTimeout(600);
note("B17 amount 0 is refused before saving", (await text(p)).includes("Amount must be greater than 0.") && p.url().endsWith("/expenses/new"));
await p.getByLabel("Amount (EGP)").fill("350.5");
await p.getByText(/Already paid/).click();
await p.getByRole("button", { name: "Save Expense" }).click(); await p.waitForURL(/\/expenses\/[0-9a-f-]{36}/, { timeout: 15000 }); await p.waitForTimeout(1200);
note("B18 'Already paid' records it as Paid in one step (manager has approval rights)",
  sql(`select status||'|'||amount||'|'||paid_from from expenses where description='Cleaning supplies'`) === "paid|350.50|cash_drawer");
note("B19 manager has no Categories tab (manage categories is Super Admin only)", (await p.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }), await p.waitForTimeout(800), (await p.getByRole("link", { name: "Categories" }).count()) === 0));

// phone width
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await m.ctx.storageState() });
const mp = await mctx.newPage(); await mp.goto(`${BASE}/expenses/new`, { waitUntil: "networkidle" }); await mp.waitForTimeout(1200);
const ov = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
note("B20 phone 390 px: the new expense form fits, no horizontal scroll", ov <= 1, `overflow=${ov}px`);
await shot(mp, "B20-phone-new-expense");

// super admin: categories + branch picker
const a = await newSession(browser, "admin"); await login(a.page, ACCOUNTS.admin); const ap = a.page;
await ap.goto(`${BASE}/expenses/categories`, { waitUntil: "networkidle" }); await ap.waitForTimeout(1200);
await ap.getByLabel("New category").fill("Security Guard"); await ap.getByRole("button", { name: "Add Category" }).click(); await ap.waitForTimeout(1200);
const sec = ap.getByTestId("categories-list").locator("li").filter({ hasText: "Security Guard" });
await sec.getByRole("button", { name: "Deactivate" }).click(); await ap.waitForTimeout(1200);
note("B21 super admin adds and deactivates a category", sql(`select is_active::text from expense_categories where name='Security Guard'`) === "false");
await ap.goto(`${BASE}/expenses/new`, { waitUntil: "networkidle" }); await ap.waitForTimeout(1200);
const opts = await ap.getByLabel("Category").locator("option").allInnerTexts();
note("B22 a deactivated category is not offered for new expenses", !opts.includes("Security Guard") && opts.includes("Rent"));
await ap.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await ap.waitForTimeout(1200);
await ap.getByLabel("Branch").selectOption({ label: "Maadi" }); await ap.waitForTimeout(1500);
note("B23 super admin switches branch and sees the Maadi expense", (await text(ap)).includes("Maadi dumbbells"));

// reception: no access
const r = await newSession(browser, "reception1"); await login(r.page, { email: "reception1@9thround.local" }); const rp = r.page;
await rp.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" }); await rp.waitForTimeout(1500);
const recLink = await rp.getByRole("link", { name: "Expenses", exact: true }).count();
await rp.goto(`${BASE}/expenses`, { waitUntil: "networkidle" }); await rp.waitForTimeout(1500);
note("B24 reception: no Expenses link, and the page says there is no access", recLink === 0 && (await text(rp)).includes("You don't have access to expenses"));
await browser.close();
process.exit(summarize("Expenses Management"));
