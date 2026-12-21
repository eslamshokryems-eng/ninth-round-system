/**
 * LOCAL ONLY. "Complete" on a follow-up must ask for a result (2026-12-15: follow-ups were being closed with no outcome from the
 * Follow-ups page). Complete now opens the Record-contact form with NO result pre-selected; the follow-up stays pending until the
 * employee picks a result and saves, and then it is completed WITH that outcome, an activity is logged and the next action is scheduled.
 * Checks both places the button exists: /sales/followups and the lead page. Adds its own follow-ups (unique notes) to the throw-away DB.
 * Run via supabase/tests/sales_crm/browser_run.sh.
 */
import { chromium, BASE, ACCOUNTS, newSession, login, sql, note, summarize, shot, text } from "./common.mjs";
const ACC = { ...ACCOUNTS, sales1: { email: "sales1@9thround.local" } };
const S1 = "aaaa0021-0000-4000-8000-000000000021", NASR = "11111111-1111-1111-1111-111111111111";
const val = (q) => sql(q).trim();
// two of sales1's open leads that no other browser script touches (offset past the first lead used by followups-buttons.mjs)
const leads = val(`select string_agg(id::text, ',') from (select id from leads where assigned_to='${S1}' and branch_id='${NASR}' and status not in ('converted','lost') order by created_at offset 1 limit 2) x`).split(",");
const [leadA, leadB] = leads;
sql(`truncate device_verification_codes`);
sql(`update lead_followups set status='cancelled' where lead_id in ('${leadA}','${leadB}') and status='pending'`);
sql(`insert into lead_followups (lead_id, branch_id, due_at, status, created_by, kind, note) values
 ('${leadA}','${NASR}', now() - interval '1 day','pending','${S1}','call','FCR overdue A'),
 ('${leadB}','${NASR}', now() - interval '2 hours','pending','${S1}','call','FCR overdue B')`);
const fA = val(`select id from lead_followups where note='FCR overdue A'`), fB = val(`select id from lead_followups where note='FCR overdue B'`);
const statusOf = (id) => val(`select status||'/'||coalesce(outcome,'-') from lead_followups where id='${id}'`);

const browser = await chromium.launch();
const s1 = await newSession(browser, "sales1"); await login(s1.page, ACC.sales1); const p = s1.page;

// ---- Follow-ups page ----
await p.goto(`${BASE}/sales/followups?tab=overdue`, { waitUntil: "networkidle" }); await p.waitForTimeout(800);
const rowA = p.locator("tr", { hasText: "FCR overdue A" });
await rowA.getByRole("button", { name: "Complete" }).click();
const form = p.getByTestId("interaction-form");
await form.waitFor();
note("C01 Complete opens the result form instead of closing the follow-up", (await form.isVisible()) && /Complete follow-up/.test(await form.innerText()) && statusOf(fA) === "pending/-");
const outcomeSelect = form.getByLabel("How did it go?");
const submit = form.getByRole("button", { name: "Complete" });
note("C02 no result pre-selected and the Complete button is disabled until one is chosen", (await outcomeSelect.inputValue()) === "" && (await submit.isDisabled()));
await shot(p, "C02-complete-needs-result");
await form.getByRole("button", { name: "Cancel" }).click();
await p.waitForTimeout(300);
note("C03 Cancel closes the form and the follow-up is still pending", (await p.getByTestId("interaction-form").count()) === 0 && statusOf(fA) === "pending/-");

await rowA.getByRole("button", { name: "Complete" }).click(); await form.waitFor();
await outcomeSelect.selectOption("no_answer");
await form.getByLabel("Notes").fill("FCR called, no answer");
note("C04 after choosing a result the button is enabled", await submit.isEnabled());
await submit.click();
await p.getByRole("status").waitFor({ timeout: 10000 }); await p.waitForTimeout(800);
const t = await text(p);
note("C05 follow-up completed WITH the chosen outcome", statusOf(fA) === "completed/no_answer");
note("C06 activity logged with the outcome and note", val(`select count(*) from lead_activities where lead_id='${leadA}' and kind='call' and outcome='no_answer' and note='FCR called, no answer'`) === "1");
note("C07 next action scheduled (one new pending follow-up in the future)", val(`select count(*) from lead_followups where lead_id='${leadA}' and status='pending' and due_at > now()`) === "1");
note("C08 confirmation shown and the row left the overdue list", /Contact recorded/.test(t) && !t.includes("FCR overdue A"));
await shot(p, "C08-completed");

// ---- Lead page ----
await p.goto(`${BASE}/sales/leads/${leadB}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1000);
const item = p.locator("li", { hasText: "FCR overdue B" });
await item.getByRole("button", { name: "Complete" }).click();
const form2 = p.getByTestId("interaction-form").filter({ hasText: "Complete follow-up" });
await form2.waitFor();
note("C09 lead page: Complete opens the result form, follow-up still pending, no result pre-selected",
  statusOf(fB) === "pending/-" && (await form2.getByLabel("How did it go?").inputValue()) === "" && (await form2.getByRole("button", { name: "Complete" }).isDisabled()));
await form2.getByLabel("How did it go?").selectOption("interested");
await form2.getByRole("button", { name: "Complete" }).click();
await p.getByRole("status").filter({ hasText: "Contact recorded" }).waitFor({ timeout: 10000 }); await p.waitForTimeout(800);
note("C10 lead page: follow-up completed with outcome 'interested' and a new pending one scheduled",
  statusOf(fB) === "completed/interested" && val(`select count(*) from lead_followups where lead_id='${leadB}' and status='pending'`) === "1");
await shot(p, "C10-lead-page-completed");

await browser.close();
process.exit(summarize("Follow-up Complete requires a result"));
