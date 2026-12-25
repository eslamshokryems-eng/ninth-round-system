/**
 * REGRESSION: a SUPER ADMIN opening a GLOBAL competition must be offered the coaches of every
 * branch. The list used to load only the competition's / viewer's branch (both empty here).
 * Needs a freshly seeded DB (acceptance.sh), the web app on :3000 and the gateway.
 */
import { chromium, ACCOUNTS, BASE, newSession, login, note, summarize, sql, shot } from "./common.mjs";

const browser = await chromium.launch();
const challengeId = sql("select id from challenges where title = 'Winter Kickboxing Round Sprint'");
note("the GLOBAL competition exists", /^[0-9a-f-]{36}$/.test(challengeId), challengeId);

const { page } = await newSession(browser, "admin");
await login(page, ACCOUNTS.admin);
await page.goto(`${BASE}/challenges/${challengeId}`);
const buttons = page.getByTestId("coaches-card").getByRole("button", { name: /^(Approve|Remove) / });
await buttons.nth(1).waitFor({ timeout: 30000 }).catch(() => {});
note("the super admin is offered every branch's coaches", (await buttons.count()) === Number(sql("select count(*) from profiles where role='coach' and is_active")), `offered=${await buttons.count()}`);
await shot(page, "global-coaches-admin");

const before = Number(sql(`select count(*) from challenge_coaches where challenge_id='${challengeId}'`));
await page.getByRole("button", { name: /^Approve / }).first().click();
await page.waitForTimeout(3000);
note("the approval is stored", Number(sql(`select count(*) from challenge_coaches where challenge_id='${challengeId}'`)) === before + 1);

await browser.close();
process.exit(summarize("GLOBAL COACHES"));
