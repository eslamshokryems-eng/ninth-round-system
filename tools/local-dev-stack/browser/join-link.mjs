/**
 * LOCAL DEV ONLY. The public join link, on a phone-sized screen:
 * sign up + enter in one step while the competition is running, any approved
 * coach records the result, and what the server refuses.
 *
 * Needs its own freshly seeded DB.
 *
 *   node tools/local-dev-stack/browser/join-link.mjs
 */
import { ACCOUNTS, BASE, chromium, login, newSession, note, realErrors, rpcAs, shot, sql, summarize, text } from "./common.mjs";

const cid = "aaaaaaaa-0000-4000-8000-00000000701e";
const branch = sql(`select branch_id from profiles where id='${ACCOUNTS.member01.id}'`);
sql(`insert into challenges (id,season_id,title,category,scope,branch_id,measurement_type,measurement_unit,scoring_direction,weight,registration_start_at,registration_end_at,starts_at,ends_at,status,created_by)
  values ('${cid}',(select id from challenge_seasons limit 1),'Push Up Day','strength','BRANCH','${branch}','COUNT','reps','HIGHER_IS_BETTER',3,now()-interval '1 day',now()+interval '1 day',now()-interval '1 hour',now()+interval '9 days','active','${ACCOUNTS.admin.id}');
  insert into challenge_eligibility_rules (challenge_id,rule_type,value) values ('${cid}','min_age','{"age":16}')`);
const link = `${BASE}/join/${cid}`;
const good = { fullName: "Api Person", phone: "01099990000", email: "api@example.com", password: "ring2027", dateOfBirth: "2000-01-01" };
const post = async (over = {}, id = cid) => {
  const res = await fetch(`${BASE}/api/join/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...good, ...over }) });
  return `${res.status} ${(await res.json()).error?.code ?? "ok"}`;
};
const phoneSession = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page, errors };
};
const fillSignup = async (page, { name, phone, athlete, dob }) => {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel(/^Mobile number/).fill(phone);
  await page.getByLabel("Email").fill("omar@example.com");
  await page.getByLabel(/^Choose a password/).fill("ring2027");
  await page.getByLabel(/^Athlete name/).fill(athlete);
  await page.getByLabel(/^Date of birth/).fill(dob);
};

const browser = await chromium.launch();
try {
  // ------------------------------------------------ staff: coaches and the link
  const adm = await newSession(browser, "admin");
  await login(adm.page, ACCOUNTS.admin);
  await adm.page.goto(`${BASE}/challenges/${cid}`, { waitUntil: "networkidle" });
  await adm.page.getByRole("button", { name: "Approve Karim Hassan" }).click();
  await adm.page.waitForTimeout(2500);
  note("1 the competition page shows the join link and the approved coach",
    (await text(adm.page)).includes(link) && (await adm.page.getByRole("button", { name: "Remove Karim Hassan" }).count()) === 1);
  await shot(adm.page, "join-01-staff");

  // ------------------------------------------------ visitor signs up on a phone
  const v = await phoneSession();
  await v.page.goto(link, { waitUntil: "networkidle" });
  await v.page.waitForTimeout(1500);
  note("2 the link opens without signing in", (await text(v.page)).includes("Push Up Day") && v.page.url() === link);
  await shot(v.page, "join-02-form");
  await fillSignup(v.page, { name: "Omar Tarek", phone: "01077778888", athlete: "Desert Hawk", dob: "1999-05-05" });
  await v.page.getByLabel(/Send me 9th Round offers/).check();
  sql(`insert into challenge_display_names (profile_id,display_name) values ('${ACCOUNTS.member01.id}','Desert Hawk') on conflict (profile_id) do update set display_name=excluded.display_name`);
  await v.page.getByRole("button", { name: "Create account and join" }).click();
  await v.page.getByText("This display name is unavailable").waitFor({ timeout: 20000 }).catch(() => {});
  note("3 a taken athlete name only asks for another one", /unavailable/.test(await text(v.page)) && (await v.page.getByLabel("Full name").count()) === 0);
  await v.page.getByLabel(/^Athlete name/).fill("Thunder Omar");
  await v.page.getByRole("button", { name: "Join the competition" }).click();
  await v.page.getByText("You're in!").waitFor({ timeout: 20000 }).catch(() => {});
  note("4 then the athlete is in", (await v.page.getByTestId("athlete-name").textContent().catch(() => "")) === "Thunder Omar");
  await shot(v.page, "join-03-in");
  const omar = sql("select id from profiles where phone='01077778888'");
  note("5 stored: member account, own branch, contact, consent, approved entry",
    sql(`select p.role||'|'||(p.branch_id='${branch}')||'|'||s.email||'|'||s.marketing_opt_in||'|'||cp.status from profiles p join challenge_signups s on s.profile_id=p.id join challenge_participants cp on cp.participant_profile_id=p.id where p.id='${omar}'`) === "member|true|omar@example.com|true|approved");

  await adm.page.getByText("Thunder Omar").first().waitFor({ timeout: 25000 }).catch(() => {});
  note("6 the athlete appears on the open staff page without a reload", (await text(adm.page)).includes("Thunder Omar"));

  // ------------------------------------------------ returning and under-age visitors
  const back = await phoneSession();
  await back.page.goto(link, { waitUntil: "networkidle" });
  await fillSignup(back.page, { name: "Omar Tarek", phone: "010 7777 8888", athlete: "Someone", dob: "1999-05-05" });
  await back.page.getByRole("button", { name: "Create account and join" }).click();
  await back.page.getByText(/already has an account/).waitFor({ timeout: 15000 }).catch(() => {});
  await back.page.getByLabel("Password").fill("wrong-one");
  await back.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await back.page.getByText(/not right/).waitFor({ timeout: 15000 }).catch(() => {});
  note("7 a used number must give its own password", /not right/.test(await text(back.page)));
  await back.page.getByLabel("Password").fill("ring2027");
  await back.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await back.page.getByText("You're in!").waitFor({ timeout: 20000 }).catch(() => {});
  note("8 …and finds their existing entry", /You're in!/.test(await text(back.page)) && sql(`select count(*) from profiles where phone='01077778888'`) === "1");

  const kid = await phoneSession();
  await kid.page.goto(link, { waitUntil: "networkidle" });
  await fillSignup(kid.page, { name: "Young One", phone: "01077779999", athlete: "Young One", dob: "2015-05-05" });
  await kid.page.getByRole("button", { name: "Create account and join" }).click();
  await kid.page.getByText("You can't enter this one").waitFor({ timeout: 20000 }).catch(() => {});
  note("9 the age rule still applies, with its reason", /Minimum age is 16/.test(await text(kid.page)));

  // ------------------------------------------------ coaches
  const args = { p_challenge_id: cid, p_participant_profile_id: omar, p_result_value: 61, p_measurement_unit: "reps", p_performed_at: new Date().toISOString() };
  const refused = await rpcAs(ACCOUNTS.coach2, "submit_challenge_result", args);
  note("10 a coach who is not approved is refused by the server", !refused.ok && /approved for this competition/.test(JSON.stringify(refused.body)), JSON.stringify(refused.body).slice(0, 120));
  const selfAdd = await rpcAs(ACCOUNTS.coach2, "set_challenge_coach", { p_challenge_id: cid, p_coach_id: ACCOUNTS.coach2.id, p_approved: true });
  note("11 a coach cannot approve themselves", !selfAdd.ok);
  const notCoach = await rpcAs(ACCOUNTS.admin, "set_challenge_coach", { p_challenge_id: cid, p_coach_id: omar, p_approved: true });
  note("12 a member cannot be put on the coach list", !notCoach.ok && /active coach/.test(JSON.stringify(notCoach.body)));

  const c = await newSession(browser, "coach");
  await login(c.page, ACCOUNTS.coach1);
  await c.page.goto(`${BASE}/challenges/${cid}`, { waitUntil: "networkidle" });
  await c.page.waitForTimeout(2500);
  const row = c.page.locator("ul li").filter({ hasText: "Thunder Omar" }).first();
  await row.getByLabel(/^Result \(/).fill("61");
  await c.page.waitForTimeout(16000);
  note("13 the background refresh keeps what the coach typed", (await row.getByLabel(/^Result \(/).inputValue()) === "61");
  await shot(c.page, "join-04-coach");
  await row.getByRole("button", { name: "Submit result" }).click();
  await c.page.waitForTimeout(3000);
  note("14 an approved coach records it with no assignment", sql(`select status||':'||result_value::int from challenge_results where challenge_id='${cid}' and participant_profile_id='${omar}'`) === "pending:61");

  await rpcAs(ACCOUNTS.admin, "set_challenge_coach", { p_challenge_id: cid, p_coach_id: ACCOUNTS.coach1.id, p_approved: false });
  await c.page.reload({ waitUntil: "networkidle" });
  await c.page.waitForTimeout(2500);
  note("15 a removed coach is told so", (await c.page.getByTestId("not-a-competition-coach").count()) === 1);

  // ------------------------------------------------ the public API
  note("16 bad input is refused", [await post({ phone: "123" }), await post({ email: "nope" }), await post({ password: "123" }), await post({ dateOfBirth: "" }), await post({ fullName: "" })].join()
    === "400 INVALID_MOBILE,400 INVALID_EMAIL,400 INVALID_PASSWORD,400 INVALID_DATE_OF_BIRTH,400 FULL_NAME_REQUIRED");
  note("17 role, branch and status sent by a visitor are ignored", (await post({ role: "super_admin", branchId: "x" })) === "200 ok" &&
    sql("select role||'|'||(branch_id is not null) from profiles where phone='01099990000'") === "member|true");
  const info = await (await fetch(`${BASE}/api/join/${cid}`)).json();
  note("18 the public info has no people in it", !/profile|participant|created_by|coach/i.test(JSON.stringify(info)), Object.keys(info).join());
  const other = await rpcAs(ACCOUNTS.member02, "may_record_challenge_result", { p_challenge_id: cid, p_designated_coach_id: null });
  note("19 the internal helper cannot be called from outside", !other.ok);
  sql(`insert into challenge_signups (profile_id,challenge_id,branch_id,email) select id,'${cid}','${branch}','x@example.com' from profiles on conflict do nothing`);
  const have = Number(sql(`select count(*) from challenge_signups where challenge_id='${cid}'`));
  sql(`insert into auth.users (id,email,encrypted_password) select gen_random_uuid(),'flood'||g||'@x.test','x' from generate_series(1,${150 - have}) g;
       insert into challenge_signups (profile_id,challenge_id,branch_id,email) select id,'${cid}','${branch}','x@example.com' from profiles on conflict do nothing`);
  note("20 a flood of sign-ups is stopped", (await post({ phone: "01099990001" })) === "429 TOO_MANY_SIGNUPS");
  sql(`update challenges set registration_end_at=now()-interval '1 minute' where id='${cid}'`);
  note("21 after the closing date: no account, and the page says closed", (await post({ phone: "01099990002" })) === "409 REGISTRATION_CLOSED" && sql("select count(*) from profiles where phone='01099990002'") === "0");
  const late = await phoneSession();
  await late.page.goto(link, { waitUntil: "networkidle" });
  await late.page.waitForTimeout(1500);
  note("22 …for a new visitor", /Registration is closed/.test(await text(late.page)));
  sql(`update challenges set status='draft' where id='${cid}'`);
  note("23 a draft is not found", (await post()) === "404 CHALLENGE_NOT_FOUND" && (await post({}, "nonsense")) === "404 CHALLENGE_NOT_FOUND");
  note("24 a signed-in member reads only their own contact row", sql(`begin; set local role authenticated; set local request.jwt.claims='{"sub":"${ACCOUNTS.member02.id}","role":"authenticated"}'; set local request.jwt.claim.sub='${ACCOUNTS.member02.id}'; select 'n='||count(*) from challenge_signups; rollback`).includes("n=1"));

  const errors = [...realErrors(adm.errors), ...v.errors, ...back.errors, ...kid.errors, ...realErrors(c.errors)];
  note("25 no unexpected browser errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} finally {
  await browser.close();
}

process.exit(summarize("join-link"));
