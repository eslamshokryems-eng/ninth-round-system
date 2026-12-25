# 9th Round Athlete Mode: build spec for Claude Code

Owner: Eslam Shokry. Repo: `ninth-round-system`, app `apps/web`, route group `app/(member)`.
Written 2026-12-25 against branch `claude/challenges-on-live-v2` at commit `005f9ab`.
Visual reference: `docs/athlete-mode/prototype.html` (delivered as `9R_Athlete_Mode_Prototype.html`).

## How to start (attach both files in Claude Code and paste this)

> I attached two files: this spec and an HTML prototype. Read the spec fully and view the prototype at 390 px and 1280 px.
> Then read every file listed in section 3. Reply with: (1) anything in the spec that no longer matches the code,
> (2) your file-by-file plan for Phase 1. Wait for my yes. Then build Phase 1 only, one commit per step in section 9.
> Do not touch any Supabase project, Vercel setting, migration or staff screen.

## 1. Goal

A member opens this on a phone, often standing in the gym. Within five seconds they should know what to do next, and
feel they belong to a fight gym. The business goal is that members come back to train and renew.

Every screen answers: **what is my next move?** Statistics support that answer; they never replace it.

Members are mostly working professionals and beginners, not athletes. Reward showing up as well as winning.

## 2. Hard rules

1. **Truth only.** Show only values the backend returned. No invented level, rank, streak, badge, calorie or "movement"
   figure. If a value is unknown show `–`. If a query failed, say so and offer retry; never render a failure as zero.
2. **Phase 1 changes no database object.** No migration, RPC, policy or grant.
3. **Data safety.** The Supabase project named `9th-round-dev` holds the live gym's real members. Treat it as production
   despite its name. `9th-round-challenges` is the test project. Never run anything against either without Eslam's yes.
4. **Preview trap.** Only the branch `claude/challenges-on-live-v2` has Preview variables pointing at the test project.
   A new branch's Vercel Preview can use the production database. Before pushing a new branch, disable its deployments
   in `apps/web/vercel.json` (`git.deploymentEnabled`), in the first commit. Ask Eslam before enabling a Preview.
5. **Staff area is untouched.** Reception, sales, Smart Coach, the TV screen and `/login` must look and behave exactly as
   now. Changes to shared `src/components/ui/*` must be additive, with no visual change for staff.
6. **Security stays where it is.** The layout guard is routing only; RLS and RPCs decide access. No service-role key in
   the browser. No ranking or points arithmetic in the client: display `overallRank`, `rank` and `totalPoints` as returned.
7. **Privacy.** Other members appear by display name, result and rank only. No real name, phone, photo, age or branch
   attendance. The gym has members from age 6, so this applies without exception.
8. **Do not invent business facts**: prices, offers, rewards, class times, coach names. They come from data or from Eslam.
9. **Original design.** Section 8 borrows mechanics from other apps, never their names, logos, artwork or screens.

## 3. What exists today (read these first)

| Area | File |
|---|---|
| Member shell and guard | `apps/web/app/(member)/layout.tsx` |
| Home, all in one long page | `apps/web/app/(member)/my-challenges/page.tsx` |
| Competition detail and standings | `apps/web/app/(member)/my-challenges/[challengeId]/page.tsx` |
| Notifications | `apps/web/app/(member)/my-notifications/page.tsx`, `src/features/announcements/*` |
| Member photo | `src/features/member-photo/*` |
| Public join link | `apps/web/app/join/[challengeId]/page.tsx` |
| Tokens | `apps/web/app/globals.css`, `apps/web/tailwind.config.ts` |
| Labels and tones | `src/features/challenges/presentation.ts` |
| Data access | `packages/challenges/index.ts`, `domain/challenge-queries.ts` |
| Browser tests | `tools/local-dev-stack/browser/{member-login,join-link,announcements,member-photo}.mjs` |

Available now through `getChallengesModule()`:

| Need | Call | Note |
|---|---|---|
| Competitions | `listChallenges`, `getChallengeDetail` | includes `seasonId`, dates, status, unit, scoring direction |
| Mine | `listOwnChallengeParticipations`, `listOwnChallengeResults` | includes pending and rejected results |
| Competition standings | `getChallengeLeaderboard(id)` | approved results only; `points` is null for other members |
| Season standings | `getSeasonLeaderboard(seasonId)` | gives season points and rank; take `seasonId` from a competition |
| All-time points | `getOwnTotalPoints()` | all seasons, so never label it "this season" |
| Fight name | `getOwnChallengeDisplayName`, `setChallengeDisplayName` | required before joining |
| Offers, news | `announcements.*` | offers need consent |
| Own photo | `memberPhotos.getOwn`, `setOwn` | members cannot read other members' photos |

Not available, so not in Phase 1: attendance, streaks, levels, badges, rank history, season name (members have no read
policy on `challenge_seasons`; say "This season").

### Corrections to the original PDF concept

- `LEVEL 01`, badges and leaderboard "Movement" have no backend. They break the PDF's own "never invent" rule. Moved to Phase 2.
- Blue-grey surfaces and yellow, green, blue and purple section accents are off brand. Use black, cream and red.
- Four equal stat cards showing `0, 1, --, 0` tell a new member they have nothing. The next move leads instead.
- Branch and global filters stay hidden while there is one branch. The code already uses `branches.length === 1`.
- "Progress" and "Offers" are not separate screens yet. Results live in Me; offers live in Notifications and Me.

## 4. Theme

The staff app is light, and every colour already reads a CSS variable. Add a scoped theme; do not fork components.

```css
[data-theme="athlete"] {
  --c-bg: 11 11 12;             /* #0B0B0C */
  --c-surface: 21 21 23;        /* #151517 */
  --c-surface-subtle: 26 26 29;
  --c-subtle: 30 30 33;         /* #1E1E21 raised rows */
  --c-line: 44 44 48;           /* #2C2C30 */
  --c-line-strong: 74 74 80;
  --c-ink: 236 235 224;         /* #ECEBE0 logo cream, never pure white */
  --c-ink-2: 185 183 174;
  --c-muted: 151 149 141;       /* 5.5:1 or better on all three surfaces */
  --c-brand: 217 39 49;         /* #D92731 fills; white text on it is 4.9:1 */
  --c-brand-bright: 255 90 82;  /* #FF5A52 red TEXT on dark, 5.4:1 or better */
  --c-brand-soft: 58 18 21;
  --c-success: 217 180 74;  --c-success-soft: 48 40 18;
  --c-warning: 240 160 80;  --c-warning-soft: 52 34 16;
  --c-danger: 255 110 100;  --c-danger-soft: 58 20 18;
  --c-info: 185 183 174;    --c-info-soft: 30 30 33;
  color-scheme: dark;
}
```

- Add `brand-bright` to `:root` as well (same value as `--c-brand`) and to the Tailwind config.
- `#D92731` as small text on dark is under 4:1. Use it for fills and graphics; use `brand-bright` for text and links.
- `Drawer` and `ConfirmDialog` render through a portal on `document.body`, outside the member wrapper. Set the attribute
  on `document.documentElement` while a member page is mounted and remove it on unmount. Check there is no light flash
  on load and no dark leak after a staff user returns to `/dashboard`.
- `Avatar` and the current pagination button use `bg-ink text-white`, which becomes white on cream here. Fix with a
  semantic token that leaves staff pixels identical.
- Replace hard-coded `accent-[#D92731]`, `divide-white/10` and `text-gold underline` links in the member pages.

**Type.** Anton for headings, names and big numbers; Barlow 400 and 600 for everything else, both through
`next/font/google` with `latin` subset, loaded only by the member layout. Uppercase for Anton headings only. Body 16 px,
minimum 14 px except the 13 px tab-bar labels. Use tabular numerals in standings.

**Shape.** 10 px corners on cards and buttons. Hairline dividers for lists; cards only for the next move and joinable
competitions. No glows, gradients on buttons, glass effects or emoji.

**Photography.** Real gym only. Start with `apps/site/public/gym/gym-ring.jpg`, exported for the web app at a maximum of
120 KB, under a dark fade. No AI or stock people. Logo: `apps/web/public/emblem-red.png`, never recoloured or stretched.

### The signature: the nine-segment round bar

One component, `RoundBar`, is the visual idea members should remember. It splits a competition's run into nine equal
rounds and fills up to now.

- `progress = clamp((now - startsAt) / (endsAt - startsAt), 0, 1)`; `round = min(9, floor(progress * 9) + 1)`.
- Before `startsAt`: empty bar and "Starts 5 January". After `endsAt`: full bar and "Final bell".
- It shows **time**, not the member's effort. The label says "Round 4 of 9" next to "17 days left".
- `role="img"` with a text label. Segments fill once on entry, 45 ms apart; static under `prefers-reduced-motion`.
- Pure function in its own file with unit tests for before, exact start, middle, exact end, after, and equal dates.

## 5. Navigation

Bottom bar on phones and desktop, four items: **Home, Compete, Rank, Me**. Bell in the header.

| Tab | Route |
|---|---|
| Home | `/my-challenges` (keep: login, join links, staff docs and tests point here) |
| Compete | `/compete`, with detail staying at `/my-challenges/[challengeId]` |
| Rank | `/rank`, optional `?c=<challengeId>` |
| Me | `/me` |
| Bell | `/my-notifications` |

Tap targets at least 44 px (`Button size="lg"`; the default size is 40 px). Respect `env(safe-area-inset-bottom)`.
Current tab uses `aria-current="page"`. Sign out moves from the header to Me. Staff who open these pages keep the
"Staff area" link.

## 6. Screens

### Home

Order: hero (first name, "Fighting as {fight name}"), **next move**, tale of the tape, around you, latest valid offer.
At 390 x 844 the next-move button must be visible without scrolling.

The next move is one card with one primary button. First matching row wins:

| # | Condition | Title | Text | Button |
|---|---|---|---|---|
| 1 | No fight name | Pick your fight name | It is the only name other members see on the standings. You need one before you compete. | Choose my name |
| 2 | Own result rejected, no newer result | Check your result with a coach | Your {title} result was not approved. {reviewer note, if readable} | See the competition |
| 3 | Joined, active, no result | {title} | Find any competition coach and give them your fight name. | See the rules |
| 4 | Joined, result awaiting review | {title} | Your {value} {unit} is in. It counts once it is reviewed. | See the standings |
| 5 | Joined, active, approved | {title} | You are {rank} with {value}. {gap sentence} | See the standings |
| 6 | Joined, not started | {title} | You are in. It starts {date}. | See the rules |
| 7 | One or more joinable | {title closing soonest} | Registration closes {date}. | Join this competition |
| 8 | None of these | Between rounds | No competition is open right now. We will notify you when registration opens. | See my record |

Several joined competitions: choose the one ending soonest and link "{n} more" to Compete. Put this in a pure function,
`resolveNextMove(input)`, with one unit test per row plus the ties between rows. Row 8's promise is true today: the `announce_competition_open`
trigger adds an in-app notification when registration opens. It is not a push, so do not call it one.

**Gap sentence.** Compare only with the next better `resultValue` in the returned standings, respecting
`scoringDirection`. Equal values share a rank, so matching a result means *level*, not ahead: "Three more reps and you
are level with 3rd." At rank 1: "You hold the top spot." Use the unit from the data and format TIME results as m:ss only
if the stored unit is seconds. When unsure, omit the sentence.

**Tale of the tape.** Three ruled rows: points this season, season rank, competitions joined. Season values come from the
member's own row in `getSeasonLeaderboard`. No row means 0 points and rank `–`.

**Around you.** One place above, the member, one place below. Hide it without an approved result.

### Compete

Tabs: Open, Mine, Finished. Reuse the current eligibility and own-branch filters exactly. Show how it is scored in plain
words ("Fastest time wins"), run dates, closing date and one button. Joining keeps the existing RPC and all its messages.
After success, show the outcome in place and move the competition to Mine.

### Rank

Competition picker (active first), then a podium for ranks 1 to 3 styled by **rank**, so ties stand level, then the
member's window: two above, the member highlighted, two below, with "Show everyone". Initials for everyone; the member's
own row may use their photo. Add a "This season" view from the season standings. Never label a member as last.

### Me

Photo, fight name, fight record (own results with status), offers switch, "Message the front desk"
(`https://wa.me/201222266463`), sign out. Keep the existing note that says where the photo is shown.

### States, for every query

Loading: skeleton in the final layout. Empty: what will appear and what causes it. Error: plain message and "Try again".
Offline: keep the last data on screen with a small notice. One failed query must not blank the page. The current home
silently ignores failures of several of its seven requests; fix that.

## 7. Copy

- English interface for launch, matching the current app. Put every string in one file, `src/features/athlete/copy.ts`,
  so Egyptian Arabic and RTL can follow without touching components. Use logical CSS properties (`ms-`, `pe-`, `start`).
- Sounds like a good coach: short, direct, warm. No guilt, no exclamation marks in errors, no jargon.
- Use "competition" for the event and "Compete" for the tab. "Fight name" replaces "display name" on member pages only.
- Never say "you lost your streak", "you are falling behind" or "last place".

## 8. Patterns borrowed, and why

| Pattern | Seen in | How it is used here |
|---|---|---|
| Streak counted in weeks, first on home | Strava | Phase 2. Weekly suits a gym; daily would punish rest |
| A forgiving streak | Duolingo streak freeze | Phase 2 "corner break" |
| Badges for workouts, streaks and beating old scores | FightCamp | Phase 2, only from recorded data |
| Summary after each session | Orangetheory, 9Round | Phase 3, only if heart-rate hardware is adopted |
| Points for effort, not only performance | 9Round, Myzone-type systems | Phase 2 attendance, so beginners can win too |

Performance rankings alone tend to motivate the already fit. That is why Phase 2 rewards consistency separately and why
the Rank screen centres on the member rather than the bottom of the list.

Sources: appservatory.com/case-studies/strava · blog.duolingo.com/how-duolingo-streak-builds-habit ·
blog.joinfightcamp.com (achievements update) · 9round.com/heart-rate-training · uptivo.fit/blog/fitness-gamification-gyms
(a vendor's opinion, no figures given)

## 9. Phase 1 build order

Branch `claude/athlete-mode` from `claude/challenges-on-live-v2`. Stop after each step if a check fails.

1. Disable deployments for the new branch. Save the spec as `docs/athlete-mode/SPEC.md` and the prototype as `docs/athlete-mode/prototype.html`.
2. Theme, fonts and shell. Split `(member)/layout.tsx` into a server layout (title "9th Round", fonts) and a client shell.
3. `RoundBar`, `resolveNextMove`, gap and ordinal helpers, each with tests.
4. Home.
5. Compete and the restyled competition detail.
6. Rank.
7. Me and notifications.
8. States, accessibility and performance pass. Update the browser tests whose text or location changed.

Preserve `data-testid` values (`offers-card`, `unread-count`, `my-photo`, `announcement`) and update tests deliberately,
never by deleting an assertion.

**Ask Eslam, do not fix silently:** the installed app's `start_url` is `/sales`, so a member who adds it to their home
screen opens a staff page. Propose a member manifest or a role-based start page.

### Phase 1 is done when

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` pass.
- [ ] The four member browser tests pass on the local stack (`tools/local-dev-stack/start.sh`).
- [ ] Screenshots at 360, 390, 768 and 1280 px for Home in all eight next-move states, and each other screen when loading,
      empty, failed and full. Long names and a 30-character fight name do not break layout.
- [ ] Staff screenshots before and after are identical: login, dashboard, members, challenges, TV screen.
- [ ] Text contrast is 4.5:1 or better, keyboard focus is visible, and everything works at 200% zoom.
- [ ] A second member account cannot see another member's real name, phone, photo, points or pending result.
- [ ] Home is usable in under 2.5 s on a throttled mid-range phone profile, with no layout jump when data arrives.
- [ ] No file under `supabase/` changed.

## 10. Phase 2: bring them back to train (needs Eslam's approval)

This is the part that drives loyalty. It depends on attendance, which is not connected to member logins today:
`members.linked_profile_id` exists, but migration `20261222000004` deliberately stopped using it for competitions.
Keep competitions independent of membership; use the link for attendance only.

**Gate before building:** reception must be recording nearly every visit. The live table held only about 300 check-ins for
about 260 members on 2026-12-25, so a streak built on it now would be wrong for most people. Aim for four weeks of
reliable check-in first, and have Eslam confirm the figure.

1. **Link.** When staff create a member login, suggest the matching `members` row by phone; staff confirm. Never link
   automatically. Provide a list of unlinked logins.
2. **Read path.** One `security definer` function, `my_attendance_summary()`, that resolves the member from `auth.uid()`
   and returns totals only. Members get no direct access to `check_ins`, notes or training alerts.
3. **Fight card.** Every 9 sessions complete a card. Counts one session per day at most.
4. **Weekly streak.** Weeks with at least 2 sessions, Cairo time. The current week never breaks a streak before it ends.
   One "corner break" a month is applied automatically. Gym closures and frozen memberships do not count against anyone.
5. **Badges.** First bell (1 session), Card complete (9), Three cards (27), Personal best (better approved result in the
   same test), All nine (needs per-station data, so only if that is recorded). Award in the database, once, never
   revoked by a display change.
6. **Coming back.** After 7 days without a visit, one message in a coach's voice; after 14 days, a task for staff to call
   instead of another push. At most two pushes a week, none from 21:00 to 09:00, with an off switch.

**Eslam decides:** weekly target (2 or 3), what a completed card earns, whether a consistency board is public, how
under-18 accounts receive offers and messages, and when Arabic ships.

**Measure** from check-ins, against a baseline taken before launch: share of members with 2 or more visits a week,
return within 14 days, and renewal rate for members who use the app compared with those who do not. The two groups differ
to begin with, so treat the last one as a signal, not proof.

## 11. Later

Session summary with heart-rate data if hardware is adopted, share cards for a result or badge (fight name only),
team competitions, Arabic and RTL, the TV screen restyled to match.
