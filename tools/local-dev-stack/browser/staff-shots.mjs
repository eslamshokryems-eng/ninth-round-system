/**
 * LOCAL DEV ONLY. Pictures of the staff screens, to compare before and after a
 * change that must not touch them. Run once per version against an equally
 * seeded DB, with different SHOTS_DIR values, then compare the files.
 *
 *   SHOTS_DIR=/tmp/before node tools/local-dev-stack/browser/staff-shots.mjs
 */
import { ACCOUNTS, BASE, chromium, login, newSession, shot, sql } from "./common.mjs";

const cid = sql("select id from challenges order by created_at, id limit 1");
const browser = await chromium.launch();
try {
  const s = await newSession(browser, "admin");
  const still = async (name) => {
    await s.page.waitForLoadState("networkidle");
    await s.page.waitForTimeout(2500);
    await s.page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}" });
    await shot(s.page, name);
    console.log(name);
  };
  await s.page.goto(`${BASE}/login`);
  await still("staff-login");
  await login(s.page, ACCOUNTS.admin);
  const pages = { dashboard: "/dashboard", members: "/members", challenges: "/challenges", challenge: `/challenges/${cid}`, screen: `/challenges/${cid}/screen`, offers: "/challenges/announcements", join: `/join/${cid}` };
  for (const [name, path] of Object.entries(pages)) {
    await s.page.goto(`${BASE}${path}`);
    await still(`staff-${name}`);
  }
} finally {
  await browser.close();
}
