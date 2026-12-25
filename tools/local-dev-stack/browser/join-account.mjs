/**
 * LOCAL DEV ONLY. The permanent sign-up link (/join), on a phone-sized screen:
 * an account with no competition running, straight to Home, then the bell when
 * a competition opens, and what the server refuses.
 *
 * Needs its own freshly seeded DB.
 *
 *   node tools/local-dev-stack/browser/join-account.mjs
 */
import { ACCOUNTS, BASE, chromium, login, newSession, note, realErrors, shot, sql, summarize, text } from "./common.mjs";

const link = `${BASE}/join`;
const branch = sql(`select branch_id from profiles where id='${ACCOUNTS.member01.id}'`);
const branchName = sql(`select name from branches where id='${branch}'`);
const branchCount = Number(sql("select count(*) from branches"));
sql("update challenges set status='completed' where status in ('registration_open','active')");
const good = { fullName: "Api Person", phone: "01099990000", password: "ring2027", branchId: branch };
const post = async (over = {}) => {
  const res = await fetch(`${BASE}/api/join`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...good, ...over }) });
  return `${res.status} ${(await res.json()).error?.code ?? "ok"}`;
};
const browser = await chromium.launch();
const phoneSession = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(link, { waitUntil: "networkidle" });
  return { ctx, page, errors };
};
const fill = async (page, phone) => {
  await page.getByLabel("Full name").waitFor({ timeout: 20000 });
  await page.getByLabel("Full name").fill("Omar Tarek");
  await page.getByLabel(/^Mobile number/).fill(phone);
  await page.getByLabel(/^Choose a password/).fill("ring2027");
  if (branchCount > 1) await page.getByLabel(/^Your branch/).selectOption(branch);
};

try {
  const v = await phoneSession();
  await v.page.getByRole("button", { name: "Create account" }).waitFor({ timeout: 20000 });
  note("1 the link opens without signing in and names no competition", v.page.url() === link && /Create your account/.test(await text(v.page)));
  await shot(v.page, "account-01-form");
  note("2 no sideways scroll", await v.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await fill(v.page, "01077778888");
  await v.page.getByLabel(/Send me 9th Round offers/).check();
  await v.page.getByRole("button", { name: "Create account" }).click();
  await v.page.waitForURL(/\/my-challenges$/, { timeout: 30000 }).catch(() => {});
  await v.page.getByRole("heading").first().waitFor({ timeout: 15000 }).catch(() => {});
  await v.page.waitForTimeout(2000);
  note("3 the new member lands on Home, with no competition running", /\/my-challenges$/.test(v.page.url()) && /Omar/.test(await text(v.page)));
  await shot(v.page, "account-02-home");
  const omar = sql("select id from profiles where phone='01077778888'");
  note("4 stored: active member, chosen branch, no competition, no email, consent",
    sql(`select p.role||'|'||p.is_active||'|'||(p.branch_id='${branch}')||'|'||(s.challenge_id is null)||'|'||(s.email is null)||'|'||s.marketing_opt_in from profiles p join challenge_signups s on s.profile_id=p.id where p.id='${omar}'`) === "member|true|true|true|true|true");
  note("5 the sign-up is in the audit log", sql(`select count(*) from admin_audit_log where action='self_signup_member_login' and target_id::text='${omar}'`) === "1");

  // ------------------------------------------------ a competition opens later
  const cid = "aaaaaaaa-0000-4000-8000-00000000701f";
  sql(`insert into challenges (id,season_id,title,category,scope,branch_id,measurement_type,measurement_unit,scoring_direction,weight,registration_start_at,registration_end_at,starts_at,ends_at,status,created_by)
    values ('${cid}',(select id from challenge_seasons limit 1),'Push Up Day','strength','BRANCH','${branch}','COUNT','reps','HIGHER_IS_BETTER',1,now()-interval '1 day',now()+interval '1 day',now()+interval '1 hour',now()+interval '9 days','draft','${ACCOUNTS.admin.id}');
    update challenges set status='registration_open' where id='${cid}'`);
  await v.page.reload({ waitUntil: "networkidle" });
  await v.page.waitForTimeout(2500);
  const bell = (await v.page.locator("a[href='/my-notifications']").first().textContent()) ?? "";
  await v.page.goto(`${BASE}/my-notifications`, { waitUntil: "networkidle" });
  await v.page.getByText("Push Up Day").first().waitFor({ timeout: 15000 }).catch(() => {});
  note("6 a competition that opens later reaches this member through the bell", bell.includes("1") && /Push Up Day/.test(await text(v.page)));
  await shot(v.page, "account-03-competition-opened");
  await v.page.goto(`${BASE}/join/${cid}`, { waitUntil: "networkidle" });
  await v.page.getByLabel(/^Athlete name/).fill("Thunder Omar");
  await v.page.getByRole("button", { name: "Join the competition" }).click();
  await v.page.getByText("You're in!").waitFor({ timeout: 20000 }).catch(() => {});
  note("7 and the same account can enter it", sql(`select status from challenge_participants where challenge_id='${cid}' and participant_profile_id='${omar}'`) === "approved");
  await v.page.goto(link, { waitUntil: "networkidle" });
  await v.page.waitForURL(/\/my-challenges$/, { timeout: 20000 }).catch(() => {});
  note("8 a signed-in member who opens the link again goes to Home", /\/my-challenges$/.test(v.page.url()));

  // ------------------------------------------------ returning visitor, staff
  const back = await phoneSession();
  await fill(back.page, "+20 107 777 8888");
  await back.page.getByRole("button", { name: "Create account" }).click();
  await back.page.getByText(/already has an account/).waitFor({ timeout: 15000 }).catch(() => {});
  note("9 a used number is asked for its password, not duplicated", /already has an account/.test(await text(back.page)) && sql("select count(*) from profiles where phone='01077778888'") === "1");
  await back.page.getByLabel("Password").fill("wrong-one");
  await back.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await back.page.getByText(/not right/).waitFor({ timeout: 15000 }).catch(() => {});
  note("10 a wrong password is refused", /not right/.test(await text(back.page)));
  await back.page.getByLabel("Password").fill("ring2027");
  await back.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await back.page.waitForURL(/\/my-challenges$/, { timeout: 20000 }).catch(() => {});
  note("11 the right one opens Home", /\/my-challenges$/.test(back.page.url()));

  const adm = await newSession(browser, "admin");
  await login(adm.page, ACCOUNTS.admin);
  await adm.page.goto(link, { waitUntil: "networkidle" });
  await adm.page.getByText("You're signed in as staff").waitFor({ timeout: 15000 }).catch(() => {});
  note("12 staff are told to use a private window", /signed in as staff/.test(await text(adm.page)) && (await adm.page.getByLabel("Full name").count()) === 0);

  const off = await phoneSession();
  await off.page.route("**/api/join", (route) => route.abort());
  await off.page.reload();
  await off.page.getByRole("button", { name: "Try again" }).waitFor({ timeout: 15000 }).catch(() => {});
  const failed = await off.page.getByRole("button", { name: "Try again" }).count();
  await off.page.unroute("**/api/join");
  await off.page.getByRole("button", { name: "Try again" }).click();
  await off.page.getByLabel("Full name").waitFor({ timeout: 15000 }).catch(() => {});
  note("13 a failed load can be tried again", failed === 1 && (await off.page.getByLabel("Full name").count()) === 1);

  // ------------------------------------------------ the public API
  note("14 bad input is refused", [await post({ phone: "123" }), await post({ email: "nope" }), await post({ password: "123" }), await post({ dateOfBirth: "2999-01-01" }), await post({ fullName: " " })].join()
    === "400 INVALID_MOBILE,400 INVALID_EMAIL,400 INVALID_PASSWORD,400 INVALID_DATE_OF_BIRTH,400 FULL_NAME_REQUIRED");
  note("15 an unknown branch is refused when there is a choice", branchCount === 1 || (await post({ branchId: "x" })) === "400 BRANCH_REQUIRED");
  note("16 role and status sent by a visitor are ignored", (await post({ role: "super_admin", is_active: false, dateOfBirth: "2000-01-01", email: "api@example.com" })) === "200 ok" &&
    sql("select role||'|'||is_active||'|'||date_of_birth from profiles where phone='01099990000'") === "member|true|2000-01-01");
  const info = await (await fetch(`${BASE}/api/join`)).json();
  note("17 the public info is branch names only", Object.keys(info).join() === "branches" && info.branches.length === branchCount && info.branches.every((b) => Object.keys(b).sort().join() === "id,name") && info.branches.some((b) => b.name === branchName));
  const have = Number(sql("select count(*) from challenge_signups where challenge_id is null and created_at > now()-interval '1 hour'"));
  sql(`insert into auth.users (id,email,encrypted_password) select gen_random_uuid(),'flood'||g||'@x.test','x' from generate_series(1,${150 - have}) g;
       insert into challenge_signups (profile_id,branch_id) select p.id,'${branch}' from profiles p join auth.users u on u.id=p.id where u.email like 'flood%@x.test'`);
  note("18 a flood of sign-ups is stopped, and no account is made", (await post({ phone: "01099990001" })) === "429 TOO_MANY_SIGNUPS" && sql("select count(*) from profiles where phone='01099990001'") === "0");

  const errors = [...v.errors, ...back.errors, ...off.errors, ...realErrors(adm.errors)];
  note("19 no unexpected browser errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} finally {
  await browser.close();
}

process.exit(summarize("join-account"));
