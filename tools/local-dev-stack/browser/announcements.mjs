/**
 * LOCAL DEV ONLY. The member's account home, the bell and staff offers:
 * who receives what, consent, stopping a message, and what the server refuses.
 *
 * Needs its own freshly seeded DB.
 *
 *   node tools/local-dev-stack/browser/announcements.mjs
 */
import { ACCOUNTS, BASE, chromium, login, newSession, note, realErrors, rpcAs, shot, sql, summarize, text } from "./common.mjs";

const { admin, manager, coach1, member01, member02 } = ACCOUNTS;
const branch1 = sql(`select branch_id from profiles where id='${member01.id}'`);
const branch2 = sql(`select id from branches where id<>'${branch1}' limit 1`);
sql(`update profiles set branch_id='${branch2}' where id='${member02.id}'; update profiles set branch_id='${branch1}' where id='${manager.id}'; delete from member_announcements`);
const titles = async (account) => (await rpcAs(account, "my_announcements")).body.map((row) => row.title);
const refused = (res, pattern) => !res.ok && pattern.test(JSON.stringify(res.body));

const browser = await chromium.launch();
try {
  // A real picture to upload: 600 x 240.
  const artist = await browser.newPage({ viewport: { width: 600, height: 240 } });
  await artist.setContent('<body style="margin:0;height:240px;display:grid;place-items:center;background:#14532d;color:#fff;font:bold 64px sans-serif">FIT KITCHEN</body>');
  const picture = await artist.screenshot();
  await artist.close();
  // ------------------------------------------------ the member's home, offers off
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  const m = await ctx.newPage();
  const mErrors = [];
  m.on("console", (e) => e.type() === "error" && mErrors.push(e.text()));
  m.on("pageerror", (e) => mErrors.push(String(e)));
  await login(m, member01);
  const tape = m.getByTestId("tape");
  await tape.locator("dd", { hasText: /\d/ }).first().waitFor({ timeout: 20000 });
  await m.waitForLoadState("networkidle");
  const points = Number(sql(`select coalesce(sum(points_delta),0) from challenge_points_ledger where participant_profile_id='${member01.id}'`));
  const firstName = sql(`select split_part(full_name,' ',1) from profiles where id='${member01.id}'`);
  note("1 the home greets the member and shows their own points", (await m.locator("h1").textContent()) === firstName && Number(await tape.locator("dd").first().textContent()) === points, `points=${points}`);
  await m.goto(`${BASE}/me`, { waitUntil: "networkidle" });
  await m.getByTestId("offers-card").getByRole("switch").waitFor({ timeout: 20000 });
  note("2 offers start switched off", !(await m.getByLabel(/Send me 9th Round offers/).isChecked()));

  // ------------------------------------------------ staff page
  const a = await newSession(browser, "admin");
  await login(a.page, admin);
  await a.page.goto(`${BASE}/challenges`, { waitUntil: "networkidle" });
  await a.page.getByRole("link", { name: "Offers & notifications" }).click();
  await a.page.getByText("Nobody matches yet").waitFor({ timeout: 20000 }).catch(() => {});
  note("3 before anyone agrees, an offer reaches nobody", /Nobody matches yet/.test(await text(a.page)));

  await m.getByLabel(/Send me 9th Round offers/).check();
  await m.waitForTimeout(1500);
  note("4 the member turns offers on themselves", sql(`select marketing_opt_in from challenge_signups where profile_id='${member01.id}'`) === "t");

  await a.page.reload({ waitUntil: "networkidle" });
  await a.page.getByLabel("Title").fill("خصم 20% على الأكل الصحي");
  await a.page.getByLabel("Message").fill("وريهم الكود عند الكاشير.");
  await a.page.getByLabel(/^Place/).fill("Fit Kitchen");
  await a.page.getByLabel(/^Discount code/).fill("9ROUND20");
  await a.page.getByLabel(/^Link/).fill("https://example.com/menu");
  await a.page.getByLabel(/^Last day/).fill(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10));
  await a.page.getByLabel(/^Picture/).setInputFiles({ name: "offer.png", mimeType: "image/png", buffer: picture });
  await a.page.waitForTimeout(800);
  note("5 the count follows consent", (await a.page.getByTestId("reach").textContent()) === "Reaches 1 member now.");
  await shot(a.page, "ann-01-compose");
  await a.page.getByRole("button", { name: "Send", exact: true }).click();
  note("6 nothing is sent before confirming", sql("select count(*) from member_announcements") === "0");
  await a.page.getByRole("button", { name: "Send now" }).click();
  await a.page.getByText("was sent.").waitFor({ timeout: 15000 }).catch(() => {});
  await a.page.getByTestId("sent-row").first().waitFor({ timeout: 15000 }).catch(() => {});
  note("7 the offer is sent and listed", /Seen by 0 of 1/.test(await text(a.page)) && (await a.page.getByLabel("Title").inputValue()) === "");

  // ------------------------------------------------ the bell
  await m.reload({ waitUntil: "networkidle" });
  await m.getByTestId("unread-count").waitFor({ timeout: 15000 }).catch(() => {});
  note("8 the bell counts one new message", (await m.getByTestId("unread-count").textContent().catch(() => "")) === "1");
  await m.waitForTimeout(800);
  await shot(m, "ann-02-member-home");
  await m.getByRole("link", { name: /Notifications/ }).click();
  await m.getByTestId("announcement").waitFor({ timeout: 15000 });
  await m.waitForTimeout(1500);
  const card = m.getByTestId("announcement");
  note("9 it shows the place, code, link and picture",
    /Fit Kitchen/.test(await card.textContent()) && /9ROUND20/.test(await card.textContent()) &&
    (await card.getByRole("link", { name: "Open link" }).getAttribute("href")) === "https://example.com/menu" &&
    (await card.locator("img").evaluate((img) => img.naturalWidth)) === 600);
  await card.getByRole("button", { name: "Copy code" }).click();
  note("10 the code can be copied", (await m.evaluate(() => navigator.clipboard.readText())) === "9ROUND20");
  await m.getByTestId("unread-count").waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  note("11 opening the page clears the bell but keeps the New mark", (await m.getByTestId("unread-count").count()) === 0 && /New/.test(await card.textContent()));
  await shot(m, "ann-03-notifications");
  await a.page.reload({ waitUntil: "networkidle" });
  await a.page.getByTestId("sent-row").first().waitFor({ timeout: 15000 });
  note("12 staff see that it was seen", /Seen by 1 of 1/.test(await text(a.page)));
  await a.page.getByTestId("sent-row").first().scrollIntoViewIfNeeded();
  await shot(a.page, "ann-04-sent");

  // ------------------------------------------------ who receives what
  await rpcAs(admin, "publish_announcement", { p_kind: "news", p_title: "Closed on Friday" });
  await rpcAs(manager, "publish_announcement", { p_kind: "news", p_title: "Branch one only" });
  note("13 news reaches everyone; offers only those who agreed; a manager's message only their branch",
    (await titles(member01)).join("|") === "Branch one only|Closed on Friday|خصم 20% على الأكل الصحي" && (await titles(member02)).join("|") === "Closed on Friday");
  const cid = "aaaaaaaa-0000-4000-8000-0000000000a1";
  sql(`insert into challenges (id,season_id,title,category,scope,branch_id,measurement_type,measurement_unit,scoring_direction,weight,registration_start_at,registration_end_at,starts_at,ends_at,status,created_by)
    values ('${cid}',(select id from challenge_seasons limit 1),'Plank Day','strength','BRANCH','${branch1}','COUNT','reps','HIGHER_IS_BETTER',3,now()-interval '1 day',now()+interval '1 day',now()+interval '2 days',now()+interval '9 days','published','${admin.id}')`);
  note("14 an unopened competition is not announced", !(await titles(member01)).includes("Plank Day"));
  const opened = await rpcAs(manager, "set_challenge_status", { p_challenge_id: cid, p_status: "registration_open" });
  note("15 opening it announces it by itself, to its own branch only", opened.ok && (await titles(member01)).includes("Plank Day") && !(await titles(member02)).includes("Plank Day"));
  await m.reload({ waitUntil: "networkidle" });
  await m.getByRole("link", { name: "See and join" }).click();
  await m.getByRole("button", { name: "Join the competition" }).waitFor({ timeout: 20000 }).catch(() => {});
  await m.waitForTimeout(500);
  await m.getByLabel(/^Athlete name/).fill("Desert Hawk", { timeout: 1500 }).catch(() => {});
  await m.getByRole("button", { name: "Join the competition" }).click();
  await m.getByText("You're in!").waitFor({ timeout: 20000 }).catch(() => {});
  note("16 the notification leads straight to joining", sql(`select status from challenge_participants where challenge_id='${cid}' and participant_profile_id='${member01.id}'`) === "approved");
  await rpcAs(admin, "publish_announcement", { p_kind: "news", p_title: "Plank athletes only", p_challenge_id: cid });
  sql(`update profiles set branch_id='${branch1}' where id='${member02.id}'`);
  note("17 a message to one competition reaches its athletes only", (await titles(member01)).includes("Plank athletes only") && !(await titles(member02)).includes("Plank athletes only"));
  sql(`insert into challenge_eligibility_rules (challenge_id,rule_type,value) values ('${cid}','min_age','{"age":16}'); update profiles set date_of_birth=current_date - interval '10 years' where id='${member02.id}'`);
  note("18 a member known to be too young is not invited", !(await titles(member02)).includes("Plank Day"));
  sql(`update challenges set registration_end_at=now()-interval '1 minute' where id='${cid}'`);
  note("19 the invitation goes away when registration closes", !(await titles(member01)).includes("Plank Day"));

  // ------------------------------------------------ stopping, ending, opting out
  await a.page.reload({ waitUntil: "networkidle" });
  await a.page.getByRole("button", { name: "Stop Closed on Friday" }).click();
  await a.page.getByRole("button", { name: "Stop it" }).click();
  await a.page.getByText("Stopped").waitFor({ timeout: 15000 }).catch(() => {});
  note("20 a stopped message disappears", !(await titles(member01)).includes("Closed on Friday"));
  await rpcAs(member01, "set_offers_consent", { p_opt_in: false });
  note("21 turning offers off hides offers at once, not news", !(await titles(member01)).some((t) => t.startsWith("خصم")) && (await titles(member01)).includes("Branch one only"));
  await rpcAs(member01, "set_offers_consent", { p_opt_in: true });
  sql("update member_announcements set expires_at=now()-interval '1 second' where kind='offer'");
  note("22 an ended offer disappears", !(await titles(member01)).some((t) => t.startsWith("خصم")));

  // ------------------------------------------------ what the server refuses
  const send = { p_kind: "news", p_title: "Nope" };
  note("23 members and coaches cannot send, stop, count or list",
    (await Promise.all([member01, coach1].flatMap((who) => [rpcAs(who, "publish_announcement", send), rpcAs(who, "list_announcements"), rpcAs(who, "announcement_reach", { p_kind: "news" }), rpcAs(who, "withdraw_announcement", { p_id: cid })])))
      .every((res) => refused(res, /Only a branch manager or super admin/)));
  note("24 a manager cannot send to, or stop messages of, another branch",
    refused(await rpcAs(manager, "publish_announcement", { ...send, p_branch_id: branch2 }), /own branch/) &&
    refused(await rpcAs(manager, "withdraw_announcement", { p_id: sql("select id from member_announcements where title='Plank athletes only'") }), /not found/));
  note("25 bad links, past dates and empty titles are refused",
    refused(await rpcAs(admin, "publish_announcement", { ...send, p_link_url: "javascript:alert(1)" }), /https/) &&
    refused(await rpcAs(admin, "publish_announcement", { ...send, p_expires_at: "2020-01-01" }), /past/) &&
    refused(await rpcAs(admin, "publish_announcement", { ...send, p_title: " " }), /title/));
  const unseen = sql("select id from member_announcements where title='Closed on Friday'");
  await rpcAs(member02, "mark_announcements_read", { p_ids: [unseen] });
  note("26 a member cannot mark as seen what they were not shown", sql(`select count(*) from member_announcement_reads where announcement_id='${unseen}' and profile_id='${member02.id}'`) === "0");
  note("27 no direct table access, nothing for signed-out visitors",
    sql(`select string_agg(has_table_privilege(r,t,'select')::text||has_table_privilege(r,t,'insert')::text||has_table_privilege(r,t,'update')::text||has_table_privilege(r,t,'delete')::text,',') from unnest(array['anon','authenticated']) r, unnest(array['member_announcements','member_announcement_reads']) t`).replaceAll("false", "") === ",,," &&
    sql(`select count(*) from pg_proc where pronamespace='public'::regnamespace and proname ~ 'announcement|offers_consent|announce_competition' and has_function_privilege('anon',oid,'execute')`) === "0" &&
    sql(`select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ('member_announcement_audience','announcement_branch_for_caller') and has_function_privilege('authenticated',oid,'execute')`) === "0");

  // ------------------------------------------------ the account stays
  await m.goto("about:blank");
  const again = await ctx.newPage();
  await again.goto(`${BASE}/my-challenges`, { waitUntil: "networkidle" });
  await again.getByTestId("tape").waitFor({ timeout: 20000 }).catch(() => {});
  note("28 closing and reopening keeps the member signed in", (await again.locator("h1").textContent()) === firstName && /\/my-challenges/.test(again.url()));
  const errors = [...realErrors(a.errors), ...realErrors(mErrors)];
  note("29 no unexpected browser errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} finally {
  await browser.close();
}

process.exit(summarize("announcements"));
