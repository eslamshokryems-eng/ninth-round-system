/**
 * LOCAL DEV ONLY. Athlete Mode (docs/athlete-mode/SPEC.md): the eight next-move
 * states of Home, every tab at four widths, failed and offline reads, what one
 * member may learn about another, and that the dark theme stays out of the
 * staff area. Needs its own freshly seeded DB.
 *
 *   node tools/local-dev-stack/browser/athlete.mjs
 */
import { join } from "node:path";
import { ACCOUNTS, BASE, SHOTS, chromium, login, newSession, note, realErrors, sql, summarize, text } from "./common.mjs";

const me = ACCOUNTS.member01.id;
const admin = ACCOUNTS.admin.id;
const LONG = "Ring King Of Main Branch Cairo"; // 30 characters, the most a fight name may have
const WIDTHS = [360, 390, 768, 1280];
const branch = sql(`select branch_id from profiles where id='${me}'`);
const others = sql(`select string_agg(id::text, ',' order by id) from profiles where role='member' and id<>'${me}'`).split(",");
const cid = (n) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const asAdmin = `select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);`;

const challenge = (n, title, status, { unit = "reps", type = "COUNT", direction = "HIGHER_IS_BETTER", starts = "-10 days", ends = "17 days", closes = "3 days" } = {}) => sql(`${asAdmin}
  insert into challenges (id,season_id,title,description,category,scope,branch_id,measurement_type,measurement_unit,scoring_direction,weight,registration_start_at,registration_end_at,starts_at,ends_at,status,created_by)
  values ('${cid(n)}',(select id from challenge_seasons order by id limit 1),'${title}','Chest to the floor, arms locked at the top.','strength','BRANCH','${branch}','${type}','${unit}','${direction}',3,now()-interval '60 days',now()+interval '${closes}',now()+interval '${starts}',now()+interval '${ends}','${status}','${admin}')`);
const enter = (n, who = me) => sql(`${asAdmin} insert into challenge_participants (challenge_id,participant_profile_id,branch_id,status,eligibility_result) values ('${cid(n)}','${who}','${branch}','approved',true)`);
const result = (n, value, status, who = me) => sql(`${asAdmin}
  insert into challenge_results (challenge_id,participant_profile_id,entered_by_profile_id,result_value,measurement_unit,performed_at,status)
  values ('${cid(n)}','${who}','${ACCOUNTS.coach1.id}',${value},(select measurement_unit from challenges where id='${cid(n)}'),now(),'${status}');
  select recompute_challenge_points('${cid(n)}','test')`);

sql(`${asAdmin} update profiles set phone='0155500'||lpad((abs(hashtext(id::text))%10000)::text,4,'0') where id in ('${others.join("','")}')`);
sql(`truncate challenge_points_ledger, challenge_result_reviews, challenge_results, challenge_participants, challenge_display_names, challenges cascade`);

const browser = await chromium.launch();
try {
  const s = await newSession(browser, "member");
  const p = s.page;
  await p.setViewportSize({ width: 390, height: 844 });
  await login(p, ACCOUNTS.member01);
  const open = async (path) => {
    await p.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    await p.waitForFunction(() => !document.querySelector("main .animate-pulse"), null, { timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(500);
  };
  const problems = [];
  /** The page at every width: a picture, nothing wider than the screen, no text under 13px, tap targets of 44px. */
  const look = async (name) => {
    for (const width of WIDTHS) {
      await p.setViewportSize({ width, height: 844 });
      await p.waitForTimeout(150);
      await p.screenshot({ path: join(SHOTS, `athlete-${name}-${width}.png`), fullPage: true });
      problems.push(...(await p.evaluate(({ name, width }) => {
        const found = [];
        if (document.documentElement.scrollWidth > window.innerWidth) found.push(`${name} ${width}: page is wider than the screen`);
        for (const el of document.querySelectorAll("main a, main button, nav a, header a")) {
          const r = el.getBoundingClientRect();
          if (r.width && (r.height < 43.5 || r.width < 43.5) && !el.querySelector("h2")) found.push(`${name} ${width}: small tap target "${el.textContent.trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
        for (const el of document.querySelectorAll("main *, nav *, header *")) {
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
          if (own && !el.closest(".sr-only") && parseFloat(getComputedStyle(el).fontSize) < (el.closest("nav, [data-testid=unread-count]") ? 11 : 14)) found.push(`${name} ${width}: small text "${el.textContent.trim().slice(0, 30)}"`);
        }
        return found;
      }, { name, width })));
    }
    await p.setViewportSize({ width: 390, height: 844 });
  };
  const main = () => p.locator("main").innerText();
  const inView = async (name) => {
    const box = await p.locator("main").getByRole(/button/.test(name) ? "button" : "link", { name: name.replace("button:", "") }).first().boundingBox();
    const bar = await p.locator("nav").boundingBox();
    return Boolean(box && bar && box.y + box.height <= bar.y);
  };

  // ---- Home, state by state (section 6) ----
  await open("/my-challenges");
  note("1 no fight name: pick one", /pick your fight name/i.test(await main()) && (await inView("Choose my name")));
  note("1b nothing is known about a season, so points are a dash, not zero", /Points this season\s*–/.test(await main()));
  await look("home-1-name");

  await p.getByRole("link", { name: "Choose my name" }).click();
  await p.getByLabel("Fight name").fill(LONG);
  await p.getByRole("button", { name: "Save my name" }).click();
  await p.getByText("Fight name saved.").waitFor({ timeout: 15000 }).catch(() => {});
  note("2 the fight name is saved from Me", sql(`select display_name from challenge_display_names where profile_id='${me}'`) === LONG);

  await open("/my-challenges");
  note("8 nothing open: between rounds", /between rounds/i.test(await main()) && /We will notify you/.test(await main()) && (await inView("See my record")));
  await look("home-8-none");

  challenge(1, "Row 1000 m", "registration_open", { unit: "seconds", type: "TIME", direction: "LOWER_IS_BETTER", starts: "5 days", ends: "30 days" });
  await open("/my-challenges");
  note("7 one is open: join it from Home", /Registration closes/.test(await main()) && (await inView("button:Join this competition")) && /Starts/i.test(await main()));
  await look("home-7-join");
  await p.getByRole("button", { name: "Join this competition" }).click();
  await p.getByText('You are in "Row 1000 m"').waitFor({ timeout: 15000 }).catch(() => {});
  note("6 joined: the card turns into 'you are in'", sql(`select status from challenge_participants where participant_profile_id='${me}'`) === "approved" && /You are in\. It starts/.test(await main()));
  await open("/my-challenges");
  await look("home-6-upcoming");

  challenge(2, "Push-up test", "active");
  enter(2);
  await open("/my-challenges");
  note("3 running without a result: find a coach", /Find any competition coach/.test(await main()) && /round 4 of 9/i.test(await main()) && /17 days left/.test(await main()) && (await inView("See the rules")));
  note("3b the other competition is one tap away", (await p.getByRole("link", { name: "1 more competition you are in" }).getAttribute("href")) === "/compete?view=mine");
  await look("home-3-coach");

  result(2, 41, "pending");
  await open("/my-challenges");
  note("4 a result in review", /Your 41 reps is in\. It counts once it is reviewed\./.test(await main()));
  await look("home-4-waiting");

  sql(`${asAdmin} update challenge_results set status='rejected' where participant_profile_id='${me}';
    insert into challenge_result_reviews (result_id,reviewer_profile_id,decision,notes) select id,'${admin}','rejected','Two reps did not reach the floor.' from challenge_results where participant_profile_id='${me}'`);
  await open("/my-challenges");
  note("5 a refused result, with the reviewer's reason", /check your result with a coach/i.test(await main()) && /Two reps did not reach the floor/.test(await main()));
  await look("home-2-rejected");

  sql(`truncate challenge_result_reviews; delete from challenge_results`);
  const names = ["Thunder", "North Bull", "Desert Rose", "Night Shift", "South Wind", "النمر الأسود", "Left Hook"];
  names.forEach((name, i) => sql(`${asAdmin} insert into challenge_display_names (profile_id,display_name) values ('${others[i]}','${name}')`));
  [52, 47, 44, 40, 38, 38, 20].forEach((value, i) => { enter(2, others[i]); result(2, value, "approved", others[i]); });
  result(2, 41, "approved");
  await open("/my-challenges");
  note("9 approved: rank, value and the gap to the next one", /You are 4th with 41 reps\. Three more reps and you are level with 3rd\./.test(await main()) && (await inView("See the standings")), (await main()).slice(0, 220).replaceAll("\n", " "));
  const near = await p.locator("main ol li").allInnerTexts();
  note("10 around you: one above, me, one below", near.length === 3 && /Desert Rose/.test(near[0]) && near[1].includes(LONG) && /Night Shift/.test(near[2]));
  const seasonAsMe = sql(`${asAdmin} select total_points || '|' || rank from challenge_season_leaderboard_overall where participant_profile_id='${me}'`).split("\n").pop();
  const [points, rank] = seasonAsMe.split("|").map(Number);
  const tape = await p.locator('[data-testid="tape"]').innerText();
  note("11 the tape shows the season's own numbers", tape.replace(/\s+/g, " ") === `Points this season ${points} Season rank ${rank} Competitions joined 2`, tape.replace(/\s+/g, " "));
  await look("home-5-ranked");

  // ---- Compete ----
  challenge(3, "Plank hold with a very long competition name for the main branch", "registration_open", { unit: "seconds", type: "TIME", starts: "4 days" });
  challenge(4, "Wall ball", "completed", { starts: "-40 days", ends: "-10 days", closes: "-41 days" });
  await open("/my-challenges");
  note("12 something open is still offered under a running one", (await p.getByRole("link", { name: "1 competition open to join" }).count()) === 1);
  await p.getByRole("link", { name: "1 competition open to join" }).click();
  await p.getByText("Longest time wins").waitFor({ timeout: 15000 }).catch(() => {});
  note("13 Compete says in plain words how it is won", /Longest time wins\. Runs /.test(await main()) && /Registration closes/.test(await main()));
  await look("compete-open");
  await p.getByRole("button", { name: "Join this competition" }).click();
  await p.waitForURL(/view=mine/, { timeout: 15000 }).catch(() => {});
  note("14 joining moves it to Mine and says so", /You are in "Plank hold/.test(await main()) && (await p.locator("main ul > li").count()) === 3);
  await look("compete-mine");
  await p.getByRole("button", { name: "Finished" }).click();
  await p.getByText("Wall ball").waitFor({ timeout: 10000 }).catch(() => {});
  await look("compete-finished");
  await p.getByRole("button", { name: "Open", exact: true }).click();
  await p.getByText("Nothing is open right now").waitFor({ timeout: 10000 }).catch(() => {});
  note("15 an empty list says what will appear", /You will get a notification when registration opens/.test(await main()));
  await look("compete-empty");
  await open(`/my-challenges/${cid(2)}`);
  note("16 a competition's page: rules, own result, standings", /Most reps wins/.test(await main()) && /your result/i.test(await main()) && /Thunder/.test(await main()) && (await p.locator('nav a[aria-current="true"]').innerText()) === "Compete");
  await look("detail");

  // ---- Rank ----
  await open(`/rank?c=${cid(2)}`);
  const steps = await p.locator('[data-testid="podium"] li').allInnerTexts();
  note("17 the podium is ranks 1, 2, 3", steps.length === 3 && /Thunder[\s\S]*1[\s\S]*52 reps/.test(steps[0]) && /North Bull/.test(steps[1]) && /Desert Rose/.test(steps[2]));
  note("18 the list is centred on the member", (await p.locator('[data-testid="standings"] > ol').last().locator("li").count()) === 3 && (await p.locator('[data-testid="my-row"]').innerText()).includes("41 reps"));
  await look("rank");
  await p.getByRole("button", { name: "Show everyone" }).click();
  note("19 everyone is one tap away, and nobody is called last", /Left Hook/.test(await main()) && !/last place|falling behind/i.test(await main()));
  await p.getByRole("button", { name: "This season" }).click();
  await p.waitForTimeout(800);
  const seasonText = await main();
  note("20 the season shows places, and points only on my row", /Thunder/.test(seasonText) && (seasonText.match(/\d+ points?\b/g) ?? []).length === 1 && seasonText.includes(`${points} point`), seasonText.replaceAll("\n", " ").slice(0, 260));
  await look("rank-season");
  sql(`${asAdmin} update challenge_results set result_value=52 where participant_profile_id='${others[1]}'; select recompute_challenge_points('${cid(2)}','test')`);
  await open(`/rank?c=${cid(2)}`);
  const heights = await p.locator('[data-testid="podium-step"]').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
  note("21 a tie for first stands level", heights[0] === heights[1] && heights[1] > heights[2], heights.join("/"));
  await open(`/rank?c=${cid(4)}`);
  note("22 no results yet says what starts the standings", /No approved results yet/.test(await main()));
  await look("rank-empty");

  // ---- Me and notifications ----
  await open("/me");
  note("23 Me: record, offers, sign out, and the front desk's WhatsApp", /fight record/i.test(await main()) && /41 reps/.test(await main()) && (await p.getByRole("switch").count()) === 1 && (await p.locator('a[href*="wa.me"]').evaluateAll((els) => els.map((el) => el.href).join())) === "https://wa.me/201222266463");
  await look("me");
  await open("/my-notifications");
  await look("notifications");

  // ---- What a member can learn about the others ----
  const real = sql(`select string_agg(full_name,'|') from profiles where role='member' and id<>'${me}' and full_name is not null`).split("|");
  const phones = sql(`select string_agg(phone,'|') from profiles where role='member' and id<>'${me}' and phone is not null`).split("|").filter(Boolean);
  let seen = "";
  const watch = async (response) => { if (/\/rest\/v1\//.test(response.url())) seen += await response.text().catch(() => ""); };
  p.on("response", watch);
  let shown = "";
  for (const path of ["/my-challenges", "/compete", `/rank?c=${cid(2)}`, `/my-challenges/${cid(2)}`, "/me"]) { await open(path); shown += await text(p); }
  p.off("response", watch);
  note("24 no other member's real name or phone reaches the page or its data", real.length > 5 && phones.length > 5 && !real.some((n) => shown.includes(n) || seen.includes(n)) && !phones.some((n) => shown.includes(n) || seen.includes(n)), `${real.length} names, ${phones.length} phones`);
  enter(3, others[0]); result(3, 99, "pending", others[0]);
  seen = ""; p.on("response", watch);
  await open("/me"); await open(`/my-challenges/${cid(3)}`);
  p.off("response", watch);
  note("25 nor another member's result in review", !/99 |"result_value":99/.test((await main()) + seen));

  // ---- Failures ----
  const loadErrors = s.errors.length;
  await p.route("**/rest/v1/challenge_results*", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"message":"down"}' }));
  await open("/me");
  note("26 a failed read says so and never shows as empty", /We could not load your record/.test(await main()) && !/Your record starts/.test(await main()) && /Offers and discounts/i.test(await main()));
  await look("me-failed");
  await open("/my-challenges");
  note("27 on Home the rest of the page stays", /We could not load the competitions/.test(await main()) && /Season rank/.test(await main()));
  await look("home-failed");
  await p.unroute("**/rest/v1/challenge_results*");
  await p.getByRole("button", { name: "Try again" }).first().click();
  await p.getByText("You are 4th with 41 reps").waitFor({ timeout: 15000 }).catch(() => {});
  note("28 'Try again' brings it back", /You are 4th with 41 reps/.test(await main()));
  await p.route("**/rest/v1/challenge_season*", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"message":"down"}' }));
  await open("/my-challenges");
  note("29 unknown season numbers are dashes, not zeros", /Points this season\s*–\s*Season rank\s*–/.test(await main()) && /You are 4th/.test(await main()));
  await p.unroute("**/rest/v1/challenge_season*");
  await open("/my-challenges");
  await s.ctx.setOffline(true);
  await p.waitForTimeout(500);
  note("30 offline: the last data stays, with a notice", /You are offline/.test(await main()) && /You are 4th/.test(await main()));
  await p.screenshot({ path: join(SHOTS, "athlete-offline-390.png") });
  await s.ctx.setOffline(false);
  await p.waitForTimeout(2500);
  note("31 back online the notice goes", !/You are offline|last update/.test(await main()));

  // Old standings must say that they are old. Coming back to the app is what refreshes them.
  const comeBack = () => p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const down = (url) => p.route(url, (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"message":"down"}' }));
  const lastUpdated = p.getByTestId("last-updated");
  const LEADERBOARD = "**/rest/v1/challenge_leaderboard*";
  await open(`/rank?c=${cid(2)}`);
  note("40 fresh standings carry no warning", (await lastUpdated.count()) === 0 && !/last update/i.test(await main()));
  await down(LEADERBOARD);
  await comeBack();
  await lastUpdated.waitFor({ timeout: 10000 }).catch(() => {});
  note("41 standings that could not be refreshed stay, and say when they are from", /We could not refresh this page/.test(await main()) && /Not refreshed\. Last updated \d\d:\d\d\./.test(await main()) && /Thunder/.test(await main()));
  await look("rank-stale");
  await p.getByRole("link", { name: "Me", exact: true }).click();
  await p.waitForURL(/\/me/);
  await p.waitForTimeout(1500);
  note("42 the warning is gone where nothing is old", !/last update/i.test(await main()));
  await p.unroute(LEADERBOARD);
  await p.route(LEADERBOARD, async (route) => { await new Promise((r) => setTimeout(r, 3000)); await route.fulfill({ status: 503, contentType: "application/json", body: "{}" }).catch(() => {}); });
  await p.getByRole("link", { name: "Rank", exact: true }).click();
  await p.getByText("Thunder").waitFor({ timeout: 10000 });
  note("43 leaving and coming back does not make them look new, even while a new read is running", (await lastUpdated.count()) === 1);
  await p.waitForTimeout(3500); // that read fails too
  await p.unroute(LEADERBOARD);
  await p.getByRole("button", { name: "Try again" }).click();
  await lastUpdated.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  note("44 'Try again' refreshes them and the warning goes", (await lastUpdated.count()) === 0 && !/last update/i.test(await main()) && /Thunder/.test(await main()));
  let release = () => {};
  const held = new Promise((r) => { release = r; });
  await p.route(LEADERBOARD, async (route) => { await held; await route.continue().catch(() => {}); });
  await comeBack();
  await lastUpdated.waitFor({ timeout: 12000 }).catch(() => {});
  const hanging = await lastUpdated.count();
  release();
  await lastUpdated.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  note("45 a refresh that hangs is reported too, until its answer arrives", hanging === 1 && (await lastUpdated.count()) === 0);
  await p.unroute(LEADERBOARD);
  await p.getByRole("button", { name: "This season" }).click();
  await p.getByText("Season points are private").waitFor({ timeout: 10000 });
  await down("**/rest/v1/challenge_season_leaderboard_overall*");
  await comeBack();
  await lastUpdated.waitFor({ timeout: 10000 }).catch(() => {});
  note("46 old season standings say so as well", (await lastUpdated.count()) === 1 && /Thunder/.test(await main()));
  await p.unroute("**/rest/v1/challenge_season_leaderboard_overall*");
  await open("/my-challenges");
  await down(LEADERBOARD);
  await comeBack();
  await lastUpdated.waitFor({ timeout: 10000 }).catch(() => {});
  note("47 and so does Home, where my rank is", /We could not refresh this page/.test(await main()) && (await lastUpdated.count()) === 1 && /You are 4th/.test(await main()));
  await p.unroute(LEADERBOARD);

  await down("**/rest/v1/challenge_results*");
  await open(`/my-challenges/${cid(2)}`);
  note("48 a competition's page says when my result cannot load, and keeps the rest", /your result/i.test(await main()) && /We could not load your result\./.test(await main()) && /Most reps wins/.test(await main()) && /Thunder/.test(await main()));
  await look("detail-result-failed");
  await p.unroute("**/rest/v1/challenge_results*");
  await p.getByRole("button", { name: "Try again" }).click();
  await p.getByText("We could not load your result.").waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  note("49 'Try again' there brings the result", !/could not load/.test(await main()) && /your result\s*41 reps/i.test(await main()));
  await down("**/rest/v1/challenge_participants*");
  await open(`/my-challenges/${cid(2)}`);
  note("50 not knowing whether I am in is said, not left blank", /We could not load whether you can join\./.test(await main()));
  await p.unroute("**/rest/v1/challenge_participants*");
  s.errors.splice(loadErrors);

  // The installed app opens on /sales, the staff start page.
  await p.goto(`${BASE}/sales`);
  await p.waitForURL(/\/my-challenges$/, { timeout: 15000 }).catch(() => {});
  await p.getByText("You are 4th").waitFor({ timeout: 15000 }).catch(() => {});
  note("51 a member who opens the installed app lands on Home, in the member theme", new URL(p.url()).pathname === "/my-challenges" && /You are 4th/.test(await main()) && (await p.evaluate(() => document.documentElement.dataset.theme)) === "athlete");

  await p.route("**/rest/v1/challenges*", async (route) => { await new Promise((r) => setTimeout(r, 4000)); await route.continue().catch(() => {}); });
  await p.goto(`${BASE}/my-challenges`);
  await p.locator("main .animate-pulse").first().waitFor({ timeout: 10000 });
  await p.waitForTimeout(800);
  await p.screenshot({ path: join(SHOTS, "athlete-home-loading-390.png") });
  note("32 while loading: placeholders, no zeros", !/Points this season\s*0/.test(await main()));
  await p.unroute("**/rest/v1/challenges*");

  const fresh = await s.ctx.newPage();
  await fresh.setViewportSize({ width: 390, height: 844 });
  await fresh.addInitScript(() => {
    window.jump = 0;
    new window.PerformanceObserver((list) => { for (const e of list.getEntries()) window.jump += e.value; }).observe({ type: "layout-shift", buffered: true });
  });
  await fresh.goto(`${BASE}/my-challenges`, { waitUntil: "networkidle" });
  await fresh.getByText("You are 4th").waitFor({ timeout: 15000 });
  await fresh.waitForTimeout(800);
  const jump = await fresh.evaluate(() => window.jump);
  note("32b nothing jumps when the data arrives", jump < 0.01, jump.toFixed(4));
  await fresh.close();

  // ---- Theme, keyboard, zoom ----
  await open("/my-challenges");
  const contrast = [];
  for (const path of ["/my-challenges", "/compete?view=mine", `/rank?c=${cid(2)}`, "/me", `/my-challenges/${cid(2)}`]) {
    await open(path);
    contrast.push(...(await p.evaluate((where) => {
      const rgb = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const low = [];
      for (const el of document.querySelectorAll("main *, nav *, header *")) {
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || el.closest(".sr-only") || el.closest("section > .relative")) continue;
        let bg = null;
        for (let n = el; n && !bg; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length === 3 || c[3] === 1) bg = c; }
        const a = lum(rgb(getComputedStyle(el).color)); const b = lum(bg ?? [255, 255, 255]);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 4.5) low.push(`${where} "${el.textContent.trim().slice(0, 24)}" ${ratio.toFixed(2)}`);
      }
      return low;
    }, path)));
  }
  note("33 every text is 4.5:1 or better", contrast.length === 0, contrast.slice(0, 6).join("; "));
  await open("/my-challenges");
  const rings = [];
  for (let i = 0; i < 9; i++) {
    await p.keyboard.press("Tab");
    rings.push(await p.evaluate(() => { const c = getComputedStyle(document.activeElement); return document.activeElement === document.body || c.outlineStyle === "solid"; }));
  }
  note("34 keyboard focus is always visible", rings.every(Boolean), rings.join(","));
  await open(`/rank?c=${cid(2)}`);
  const covered = [];
  for (const height of [844, 640]) {
    await p.setViewportSize({ width: 360, height });
    await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    const everyone = p.getByRole("button", { name: "Show everyone" });
    await everyone.evaluate((el) => { const all = [...document.querySelectorAll("main a, main button, main select")]; all[all.indexOf(el) - 1].focus({ preventScroll: true }); window.scrollTo(0, 0); });
    await p.keyboard.press("Tab");
    await p.waitForTimeout(300);
    covered.push(await everyone.evaluate((el) => document.activeElement === el && el.getBoundingClientRect().bottom + 4 <= document.querySelector("nav").getBoundingClientRect().top));
  }
  await p.setViewportSize({ width: 390, height: 844 });
  note("52 'Show everyone' is above the tab bar when the keyboard reaches it", covered.every(Boolean), covered.join(","));
  note("35 layout: nothing overflows, no tiny text or tap target, at any width", problems.length === 0, [...new Set(problems)].slice(0, 8).join("; "));
  await p.setViewportSize({ width: 195, height: 422 }); // 390px at 200% zoom
  await p.waitForTimeout(300);
  note("36 at 200% zoom nothing is cut off", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), String(await p.evaluate(() => document.documentElement.scrollWidth)));
  await p.screenshot({ path: join(SHOTS, "athlete-zoom-200.png") });
  await p.setViewportSize({ width: 390, height: 844 });
  await open("/me");
  note("37 the theme covers <html>", (await p.evaluate(() => document.documentElement.dataset.theme)) === "athlete");
  await p.getByRole("button", { name: "Sign out" }).click();
  await p.waitForURL(/\/login/, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(1000);
  note("38 and is gone on the sign-in page", (await p.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor].join("|"))) === "|rgb(244, 246, 248)");
  note("39 no unexpected browser errors", realErrors(s.errors).length === 0, realErrors(s.errors).slice(0, 3).join(" | ").slice(0, 400));
} finally {
  await browser.close();
}
process.exit(summarize("athlete"));
