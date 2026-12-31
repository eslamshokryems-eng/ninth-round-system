# Challenges (member competitions): handoff

**ON HOLD since 2026-12-31, at the owner's request.** Do not continue until he says so.

## Where things are
| Item | State |
|---|---|
| Code | Branch `claude/challenges-on-live-v2`. No PR, not merged |
| Database | Test Supabase project only, migrations up to `20261222000022`. The live system's database was not changed for this work |
| Trial site | `test.9throundegypt.com`, its own Vercel project `ninth-round-challenges-trial`, still running commit `836a27e` (later commits: a test script and this file only) |
| Deploying | A push does not update the trial site; each deployment is started by hand |
| Daily backup | Scheduled task `trig_01RsLMW4oYhUBXEuKreU2Dga` paused. Files taken 25, 26 and 30 Dec 2026 were sent to the owner; 30 Dec equals 26 Dec |

## Done
- Competitions, seasons, points, coaches, result review, gym screen, member area (Athlete Mode), bell announcements, member photos.
- Join link per competition, and the permanent sign-up page `/join`, which needs no competition. A QR for it was sent.

## State of the trial data (30 Dec 2026)
- "push up": active, registration closed 30 Dec, ends 3 Jan 2027 09:40 Cairo. 5 athletes, 1 result, 1 approved coach.
- "push up challnge": draft. Season "Winter 2026": draft.

## Open when work resumes
1. The owner decides whether "push up" is the pilot or a new competition is created.
2. Check the trial site: a real sign-up from `/join`, and staff sign-in without the email code.
3. Owner's side: change the shared staff passwords (the sign-in page is public), make the GitHub repository private.
4. Phone push for members does not exist (only the in-app bell). It needs a Test migration and VAPID keys in Vercel, each with his approval.
5. Resume the daily backup if the pilot runs; its prompt ends on 4 Jan 2027, so update the date first.
6. After the pilot: remove the device-check bypass (`CHALLENGES_TRIAL_PROJECT`) and the trial project, then plan the live rollout.

## Standing rules (owner)
- Ask before any change to Supabase, Vercel or DNS, and before merging or deploying.
- Never touch the live system's database or variables. Never print or save keys or passwords.
- Previews of the live Vercel project use the live database: keep their Vercel Authentication on.

## Tests
Local stack in `tools/local-dev-stack`; browser suites in its `browser` folder, each on a freshly seeded database. Use `next dev`: under `next start` the staff email code was not sent locally.
