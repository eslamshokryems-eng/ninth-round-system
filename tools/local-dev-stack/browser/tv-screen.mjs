/**
 * LOCAL DEV ONLY. The TV standings page (/challenges/<id>/screen):
 * podium order, points, ties, a new approval appearing without a reload,
 * no real names on screen, and who may see whose points.
 *
 * Needs its own freshly seeded DB.
 *
 *   node tools/local-dev-stack/browser/tv-screen.mjs
 */
import { ACCOUNTS, BASE, chromium, login, newSession, note, realErrors, shot, sql, summarize, text } from "./common.mjs";

const NAMES = ["Iron Tiger", "النمر الأسود", "Knockout", "Left Hook", "Southpaw", "Uppercut", "Jab Master", "Counter", "Ring King Of Main Branch Cairo", "Clinch", "Footwork"];
const cid = "aaaaaaaa-0000-4000-8000-00000000c0de";
const admin = ACCOUNTS.admin.id;
const branch = sql(`select branch_id from profiles where id='${ACCOUNTS.member01.id}'`);
const others = sql(`select string_agg(id::text, ',' order by id) from profiles where role='member' and id<>'${ACCOUNTS.member01.id}'`).split(",");
const ids = [ACCOUNTS.member01.id, ...others].slice(0, NAMES.length);
const asAdmin = `select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);`;

sql(`${asAdmin}
  delete from challenge_display_names;
  insert into challenges (id,season_id,title,category,scope,branch_id,measurement_type,measurement_unit,scoring_direction,weight,registration_start_at,registration_end_at,starts_at,ends_at,status,created_by)
  values ('${cid}',(select id from challenge_seasons limit 1),'Push Up Battle','strength','BRANCH','${branch}','COUNT','reps','HIGHER_IS_BETTER',3,now()-interval '3 day',now()-interval '1 day',now()-interval '1 day',now()+interval '9 days','active','${admin}')`);
const addResult = (i, value) => sql(`${asAdmin}
  insert into challenge_display_names (profile_id, display_name) values ('${ids[i]}','${NAMES[i]}');
  insert into challenge_participants (challenge_id,participant_profile_id,branch_id,status,eligibility_result) values ('${cid}','${ids[i]}','${branch}','approved',true);
  insert into challenge_results (challenge_id,participant_profile_id,entered_by_profile_id,result_value,measurement_unit,performed_at,status)
    values ('${cid}','${ids[i]}','${ACCOUNTS.coach1.id}',${value},'reps',now(),'approved');
  select recompute_challenge_points('${cid}','test')`);

const browser = await chromium.launch();
try {
  const adm = await newSession(browser, "admin");
  await login(adm.page, ACCOUNTS.admin);
  await adm.page.setViewportSize({ width: 1920, height: 1080 });
  const p = adm.page;
  await p.goto(`${BASE}/challenges/${cid}/screen`, { waitUntil: "networkidle" });
  await p.waitForTimeout(2000);
  note("1 with no results the screen says it is waiting", /Waiting for the first approved result/.test(await text(p)));

  addResult(0, 55);
  await p.waitForFunction(() => document.body.innerText.includes("Iron Tiger"), null, { timeout: 25000 }).catch(() => {});
  const one = await text(p);
  note("2 an approved result appears without a reload, with its points", /Iron Tiger/.test(one) && /55 reps/.test(one) && /300 points/.test(one));
  await shot(p, "tv-01-one-result");

  [60, 60, 50, 48, 45, 44, 40, 39, 38, 37].forEach((value, i) => addResult(i + 1, value));
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForTimeout(2500);
  const podium = await p.locator('[data-testid="podium"] > div').allInnerTexts();
  note("3 podium: tied winners both 1, then 3 with 240 points",
    podium.length === 3 && /\n1$/.test(podium[0].trim()) && /\n1$/.test(podium[1].trim()) && /300 points/.test(podium[1]) && /Iron Tiger/.test(podium[2]) && /240 points/.test(podium[2]),
    podium.join(" / ").replaceAll("\n", " "));
  const heights = await p.locator('[data-testid="podium"] > div > div').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
  note("3b tied winners stand level, above third", heights[0] === heights[1] && heights[1] > heights[2], heights.join("/"));
  note("4 the other eight are listed below", (await p.locator('[data-testid="tv-screen"] ol li').count()) === 8);
  const real = sql(`select string_agg(full_name,'|') from profiles where role='member' and full_name is not null`).split("|");
  const screen = await p.locator('[data-testid="tv-screen"]').innerText();
  note("5 no real member name is on the screen", real.length > 5 && !real.some((name) => screen.includes(name)));
  note("6 nothing overflows a 1080p screen", await p.evaluate(() => [...document.querySelectorAll('[data-testid="tv-screen"] li, [data-testid="podium"] > div')].every((el) => { const r = el.getBoundingClientRect(); return r.bottom <= window.innerHeight + 1 && r.top >= 0 && r.right <= window.innerWidth + 1; })));
  await shot(p, "tv-02-full");
  await p.setViewportSize({ width: 1280, height: 720 });
  note("7 …nor a 720p one", await p.evaluate(() => [...document.querySelectorAll('[data-testid="tv-screen"] li, [data-testid="podium"] > div')].every((el) => { const r = el.getBoundingClientRect(); return r.bottom <= window.innerHeight + 1 && r.top >= document.querySelector("header").getBoundingClientRect().bottom; })));

  await p.goto(`${BASE}/challenges/${cid}`, { waitUntil: "networkidle" });
  await p.waitForTimeout(2500);
  const page = await text(p);
  note("8 the competition page links to the screen in a new tab", (await p.locator(`a[href="/challenges/${cid}/screen"][target="_blank"]`).count()) === 1);
  note("9 …shows points in the standings and the new wording", /240 pts/.test(page) && /Results to approve/i.test(page) && /Points multiplier/i.test(page) && !/Review desk/i.test(page));
  await shot(p, "tv-03-competition-page");

  const mem = await newSession(browser, "member");
  await login(mem.page, ACCOUNTS.member01);
  await mem.page.goto(`${BASE}/my-challenges/${cid}`, { waitUntil: "networkidle" });
  await mem.page.waitForTimeout(2000);
  const mine = await text(mem.page);
  note("10 a member sees everyone's place but only their own points", mine.includes("Knockout") && (mine.match(/\d+ (?:points?|pts)/g) ?? []).join() === "240 points");
  await mem.page.goto(`${BASE}/challenges/${cid}/screen`, { waitUntil: "networkidle" });
  await mem.page.waitForTimeout(2000);
  note("11 a member cannot open the TV screen", (await mem.page.locator('[data-testid="tv-screen"]').count()) === 0);

  const errors = [adm, mem].flatMap((s) => realErrors(s.errors));
  note("12 no unexpected console errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
}

process.exit(summarize("tv-screen"));
