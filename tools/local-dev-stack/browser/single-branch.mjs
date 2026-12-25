/**
 * LOCAL DEV ONLY. The gym running ONE branch, as in the Challenges pilot:
 *   A. (two branches) a member is not offered another branch's competition, and
 *      a Super Admin still gets the scope and branch pickers;
 *   B. (one branch) the pickers disappear, a past closing date is refused, one
 *      button opens the competition to members, and a member created with a
 *      date of birth passes its age limit.
 *
 * Reduces the demo data to one branch, so it needs its own freshly seeded DB.
 *
 *   node tools/local-dev-stack/browser/single-branch.mjs
 */
import { ACCOUNTS, BASE, chromium, login, newSession, note, realErrors, shot, sql, summarize, text, tokenFor } from "./common.mjs";

const TITLE = "Single Branch Push Up";
const OTHER = "Other Branch Open";
const local = (days) => {
  const d = new Date(Date.now() + days * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const status = () => sql(`select status from challenges where title='${TITLE}'`);
const go = async (page, path) => { await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" }); await page.waitForTimeout(1500); };

const memberBranch = sql(`select branch_id from profiles where id='${ACCOUNTS.member01.id}'`);
sql(`insert into challenges (season_id,title,category,scope,branch_id,measurement_type,measurement_unit,scoring_direction,weight,registration_start_at,registration_end_at,starts_at,ends_at,status,created_by)
     select (select id from challenge_seasons limit 1),'${OTHER}','strength','BRANCH',b.id,'COUNT','reps','HIGHER_IS_BETTER',3,now()-interval '1 day',now()+interval '5 days',now()+interval '6 days',now()+interval '9 days','registration_open','${ACCOUNTS.admin.id}'
     from branches b where b.id<>'${memberBranch}' limit 1`);

const browser = await chromium.launch();
try {
  const adm = await newSession(browser, "admin");
  await login(adm.page, ACCOUNTS.admin);
  const p = adm.page;

  // ------------------------------------------------------------ A. two branches
  const m1 = await newSession(browser, "member01");
  await login(m1.page, ACCOUNTS.member01);
  await go(m1.page, "/my-challenges");
  note("A1 the other branch's competition is open in the database", sql(`select count(*) from challenges where title='${OTHER}' and status='registration_open'`) === "1");
  note("A2 …and is not offered to this member", !(await text(m1.page)).includes(OTHER));
  await go(p, "/challenges");
  await p.getByRole("button", { name: "New competition" }).click();
  note("A3 with several branches the Scope and Branch pickers are there",
    (await p.locator("select#scope").count()) === 1 && (await p.locator("select#branch").count()) === 1);

  // ------------------------------------------------------------ B. one branch
  sql(`delete from challenge_points_ledger; delete from challenges;
       update profiles set branch_id='${memberBranch}' where branch_id is not null and branch_id<>'${memberBranch}';
       delete from branches where id<>'${memberBranch}'`);
  note("B0 one branch left", sql("select count(*) from branches") === "1");

  await go(p, "/challenges");
  await p.getByRole("button", { name: "New competition" }).click();
  await p.waitForTimeout(1000);
  note("B1 Scope and Branch pickers are hidden", (await p.locator("select#scope").count()) === 0 && (await p.locator("select#branch").count()) === 0);
  await p.getByLabel("Season").selectOption({ index: 1 });
  await p.getByLabel("Title").fill(TITLE);
  await p.getByLabel("Minimum age (optional)").fill("18");
  await p.getByLabel("Registration opens").fill(local(-2));
  await p.getByLabel("Registration closes").fill(local(-1));
  await p.getByRole("button", { name: "Create competition" }).click();
  await p.waitForTimeout(1500);
  note("B2 a closing date in the past is refused", /Registration closes in the past/.test(await text(p)) && status() === "");
  await p.getByLabel("Registration closes").fill(local(1));
  await p.getByRole("button", { name: "Create competition" }).click();
  await p.waitForTimeout(3000);
  note("B3 it is saved for the only branch", sql(`select scope||'|'||branch_id from challenges where title='${TITLE}'`) === `BRANCH|${memberBranch}`);
  note("B4 the list says members cannot join yet", /Members cannot join yet/.test(await text(p)));
  await shot(p, "sb-01-list-draft");

  await go(p, "/challenges/member-logins");
  note("B5 the member's branch picker is hidden", (await p.getByLabel("Member's branch").count()) === 0);
  await p.getByLabel("Full name").fill("Branch Member");
  await p.getByLabel("Mobile number").first().fill("01055556666");
  await p.getByLabel("Password to give the member").fill("ring2027");
  await p.getByLabel(/Date of birth/).fill("1995-04-10");
  await p.getByRole("button", { name: "Create member login" }).click();
  await p.waitForSelector("text=Login created for Branch Member", { timeout: 15000 }).catch(() => {});
  note("B6 the login has the branch and the date of birth",
    sql("select branch_id||'|'||date_of_birth from profiles where phone='01055556666'") === `${memberBranch}|1995-04-10`);

  const token = await tokenFor(ACCOUNTS.admin);
  for (const bad of ["2999-01-01", "1995-02-31", "hello"]) {
    const res = await fetch(`${BASE}/api/staff/create-member-login`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ fullName: "Bad Date", phone: "01055557777", password: "ring2027", branchId: memberBranch, dateOfBirth: bad }),
    });
    note(`B7 date of birth "${bad}" is refused`, res.status === 400 && (await res.json()).error?.code === "INVALID_DATE_OF_BIRTH");
  }

  const mem = await newSession(browser, "member");
  await mem.page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await mem.page.locator('input[autocomplete="username"]').fill("01055556666");
  await mem.page.locator('input[type="password"]').fill("ring2027");
  await mem.page.locator('button[type="submit"]').click();
  await mem.page.waitForURL(/\/my-challenges/, { timeout: 30000 }).catch(() => {});
  await go(mem.page, "/my-challenges");
  note("B8 the member does not see the draft", !(await text(mem.page)).includes(TITLE));

  await go(p, `/challenges/${sql(`select id from challenges where title='${TITLE}'`)}`);
  note("B9 the competition page says members cannot join yet", /Members cannot join yet/i.test(await text(p)));
  await shot(p, "sb-02-open-to-members");
  await p.getByRole("button", { name: "Open to members" }).click();
  await p.waitForTimeout(3500);
  note("B10 one click opens it", status() === "registration_open", status());

  await go(mem.page, "/me");
  await mem.page.getByLabel("Fight name").fill("Ring King");
  await mem.page.getByRole("button", { name: "Save my name" }).click();
  await mem.page.waitForTimeout(3000);
  await go(mem.page, "/compete");
  const open = await text(mem.page);
  note("B11 the member sees it, with no branch field", open.includes(TITLE) && !/Competing for/.test(open) && (await mem.page.getByRole("combobox").count()) === 0);
  await shot(mem.page, "sb-03-member-join");
  await mem.page.getByRole("button", { name: "Join this competition" }).click();
  await mem.page.waitForTimeout(3500);
  note("B12 joining passes the age limit",
    sql(`select cp.status from challenge_participants cp join challenges c on c.id=cp.challenge_id where c.title='${TITLE}'`) === "approved");

  const errors = [adm, m1, mem].flatMap((s) => realErrors(s.errors));
  note("B13 no unexpected console errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
}

process.exit(summarize("single-branch"));
