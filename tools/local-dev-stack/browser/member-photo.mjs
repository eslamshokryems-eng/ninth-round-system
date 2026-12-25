/**
 * LOCAL DEV ONLY. A member adds their own photo: it is shrunk on the phone,
 * kept once, and shown only to the member and their competition's staff.
 *
 * Needs its own freshly seeded DB.
 *
 *   node tools/local-dev-stack/browser/member-photo.mjs
 */
import { ACCOUNTS, BASE, chromium, login, newSession, note, realErrors, rpcAs, shot, sql, summarize, tokenFor } from "./common.mjs";

const { admin, manager, coach1, member01, member02 } = ACCOUNTS;
const GATEWAY = process.env.GATEWAY_BASE ?? "http://127.0.0.1:54321";
const stored = () => sql(`select image from member_profile_photos where profile_id='${member01.id}'`);
const readAs = async (account) => {
  const token = await tokenFor(account);
  const res = await fetch(`${GATEWAY}/rest/v1/member_profile_photos?select=profile_id`, { headers: { apikey: token, Authorization: `Bearer ${token}` } });
  return (await res.json()).length;
};

const browser = await chromium.launch();
try {
  // A large, noisy picture like a phone's: hard to compress on purpose.
  const artist = await browser.newPage();
  const pictures = await artist.evaluate(async () => {
    const make = (w, h, type) => {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const x = c.getContext("2d");
      x.fillStyle = "#7c5a43"; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 60000; i++) { x.fillStyle = `hsl(${Math.random() * 360} 60% ${Math.random() * 100}%)`; x.fillRect(Math.random() * w, Math.random() * h, 12, 12); }
      x.fillStyle = "#f2c9a5"; x.beginPath(); x.arc(w / 2, h * 0.42, w * 0.3, 0, 7); x.fill();
      return c.toDataURL(type, 0.95).split(",")[1];
    };
    return { big: make(3024, 4032, "image/jpeg"), second: make(900, 600, "image/png") };
  });
  await artist.close();
  const big = Buffer.from(pictures.big, "base64");

  const m = await newSession(browser, "member");
  await m.page.setViewportSize({ width: 390, height: 844 });
  await login(m.page, member01);
  await m.page.goto(`${BASE}/me`, { waitUntil: "networkidle" });
  const add = m.page.getByRole("button", { name: "Add your photo" });
  await add.waitFor({ timeout: 20000 });
  note("1 a member without a photo is invited to add one", stored() === "");
  await m.page.getByLabel("Your photo").setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: big });
  await m.page.getByRole("button", { name: "Change photo" }).waitFor({ timeout: 20000 }).catch(() => {});
  const image = stored();
  const kb = Math.round((image.length * 3) / 4 / 1024);
  note("2 a photo of several MB is stored as a few KB", big.length > 2_000_000 && image.length > 1000 && image.length <= 40000, `${(big.length / 1048576).toFixed(1)} MB -> ${kb} KB`);
  const size = await m.page.getByTestId("my-photo").locator("img").evaluate(async (img) => { await img.decode(); return `${img.naturalWidth}x${img.naturalHeight}`; });
  note("3 it is a small square and shows straight away", size === "320x320", size);
  await shot(m.page, "photo-01-member");

  // The iPhone path: a browser that cannot write WebP.
  await m.page.evaluate(() => {
    const canvas = window.HTMLCanvasElement.prototype;
    const original = canvas.toDataURL;
    canvas.toDataURL = function (type, q) { return original.call(this, type === "image/webp" ? "image/png" : type, q); };
  });
  await m.page.getByLabel("Your photo").setInputFiles({ name: "two.png", mimeType: "image/png", buffer: Buffer.from(pictures.second, "base64") });
  for (let i = 0; i < 20 && stored() === image; i++) await m.page.waitForTimeout(300);
  note("4 on an iPhone it is stored as a JPEG, replacing the first", stored().startsWith("data:image/jpeg") && sql("select count(*) from member_profile_photos") === "1", `${Math.round((stored().length * 3) / 4 / 1024)} KB`);
  const second = stored();
  await m.page.getByLabel("Your photo").setInputFiles({ name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a picture") });
  await m.page.getByText("could not be opened").waitFor({ timeout: 10000 }).catch(() => {});
  note("5 a broken file is refused and the photo stays", (await m.page.getByText("could not be opened").count()) === 1 && stored() === second);

  const cid = sql(`select challenge_id from challenge_results where participant_profile_id='${member01.id}' and status='approved' limit 1`);
  const a = await newSession(browser, "admin");
  await login(a.page, admin);
  await a.page.goto(`${BASE}/challenges/${cid}`, { waitUntil: "networkidle" });
  const face = a.page.locator('li img[src^="data:image/jpeg"]').first();
  await face.waitFor({ timeout: 20000 }).catch(() => {});
  note("6 staff see the face next to the athlete's name", (await face.count()) === 1);
  await face.scrollIntoViewIfNeeded().catch(() => {});
  await shot(a.page, "photo-02-roster");

  const tv = await a.ctx.newPage();
  await tv.setViewportSize({ width: 1920, height: 1080 });
  await tv.goto(`${BASE}/challenges/${cid}/screen`, { waitUntil: "networkidle" });
  const onScreen = tv.locator('[data-testid="tv-screen"] img[src^="data:image/jpeg"]');
  await onScreen.waitFor({ timeout: 20000 }).catch(() => {});
  note("6b the photo is on the gym screen", (await onScreen.count()) === 1);
  await shot(tv, "photo-03-screen");

  note("7 the member and their staff can read it; another member and a signed-out visitor cannot",
    (await readAs(member01)) === 1 && (await readAs(coach1)) === 1 && (await readAs(member02)) === 0 &&
    sql("select has_table_privilege('anon','member_profile_photos','select')") === "f");
  sql(`update profiles set is_active=false where id='${coach1.id}'`);
  note("8 a deactivated coach cannot", (await readAs(coach1)) === 0);
  sql(`update profiles set is_active=true where id='${coach1.id}'`);
  const attempts = await Promise.all([
    rpcAs(member01, "set_my_photo", { p_image: `data:image/jpeg;base64,${"A".repeat(50000)}` }),
    rpcAs(member01, "set_my_photo", { p_image: "data:image/svg+xml;base64,PHN2Zz4=" }),
    rpcAs(member01, "set_my_photo", { p_image: "https://example.com/x.jpg" }),
    rpcAs(coach1, "set_my_photo", { p_image: second }),
  ]);
  note("9 the server refuses large files, other formats and links, and staff", attempts.every((r) => !r.ok) && stored() === second);
  note("10 nobody can write to the table directly", sql("select has_table_privilege('authenticated','member_profile_photos','insert,update,delete')") === "f");

  await a.page.getByRole("button", { name: /^Remove the photo of/ }).click();
  note("11 a manager is asked before a photo is taken down", (await a.page.getByRole("button", { name: "Remove it" }).count()) === 1 && stored() === second);
  await shot(a.page, "photo-04-remove");
  await a.page.getByRole("button", { name: "Remove it" }).click();
  await a.page.getByText("Photo removed.").waitFor({ timeout: 15000 }).catch(() => {});
  note("12 then it is gone from the roster, and logged", stored() === "" && (await face.count()) === 0 && sql("select count(*) from admin_audit_log where action='remove_member_photo'") === "1");
  await rpcAs(member01, "set_my_photo", { p_image: second });
  const others = await Promise.all([coach1, member02, member01].map((who) => rpcAs(who, "remove_member_photo", { p_profile_id: member01.id })));
  note("13 coaches and members cannot take photos down", others.every((r) => !r.ok) && stored() === second);
  const outsider = sql(`select id from branches where id not in (select branch_id from profiles where id in ('${manager.id}','${member01.id}') and branch_id is not null) limit 1`);
  const joined = sql(`select string_agg(id::text, ',') from challenge_participants where participant_profile_id='${member01.id}'`).split(",").map((id) => `'${id}'`).join();
  const home = sql(`select branch_id from profiles where id='${manager.id}'`);
  sql(`update profiles set branch_id='${outsider}' where id='${member01.id}'; update challenges set scope='BRANCH', branch_id='${outsider}' where id in (select challenge_id from challenge_participants where id in (${joined}))`);
  const foreign = await rpcAs(manager, "remove_member_photo", { p_profile_id: member01.id });
  sql(`update profiles set branch_id='${home}' where id='${member01.id}'`);
  const own = await rpcAs(manager, "remove_member_photo", { p_profile_id: member01.id });
  note("14 a branch manager only for their own branch and its competitions", !foreign.ok && own.ok && stored() === "", JSON.stringify([foreign.body, own.body]).slice(0, 200));
  await rpcAs(member01, "set_my_photo", { p_image: second });
  await m.page.reload({ waitUntil: "networkidle" });
  await m.page.getByRole("button", { name: "Remove", exact: true }).click();
  await m.page.getByRole("button", { name: "Add your photo" }).waitFor({ timeout: 10000 }).catch(() => {});
  note("15 the member can remove it for good", stored() === "");
  const errors = [...realErrors(a.errors), ...realErrors(m.errors)];
  note("16 no unexpected browser errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} finally {
  await browser.close();
}

process.exit(summarize("member-photo"));
