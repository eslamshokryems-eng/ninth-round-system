# Images — what's used, what's still missing

## Already in place

- `public/brand/logo-lockup-dark.png` — full logo lockup (icon + "9TH ROUND" + "Kenpo & Fitness"), bone/red colors, transparent background. Used in the site header and footer. Composited from two of the provided logo files (colors from the black-canvas version, alpha mask from the transparent version) since no ready-made transparent dark-mode lockup was supplied.
- `public/brand/logo-lockup-light.png` — same lockup, black/red colors, transparent background. Not currently used anywhere (no light-background section needs it yet); kept in case one is added later.
- `public/brand/logo-mark-red.png` — icon-only mark, red/bone, transparent background. Used as the site favicon.
- `public/brand/logo-mark-black.png` — icon-only mark, black, transparent background. Not currently used; kept alongside the red mark in case a light-background spot needs it.
- `public/gym/gym-floor-wide.jpg` — hero background (homepage).
- `public/gym/gym-floor-angle.jpg` — available, not yet placed on a page.
- `public/gym/gym-ring.jpg` — used as the "Your First Session Is Free" trial-CTA background.
- `public/gym/gym-ring-corner.jpg` — available, not yet placed on a page.
- `public/gym/gym-ring-detail.jpg` — available, not yet placed on a page.
- `public/founder/islam-shokry.jpg` — founder portrait (Islam Shokry), used in the new Founder section on `/about`. Background isolated from the supplied photo and composited onto a 9th Round–branded dark background (black with a soft red glow), permission to publish confirmed by the founder himself.

## Still needed

- **Coach photos (3, one per coach)** — currently `photoUrl: null` in `src/data/coaches.ts` for:
  - Coach Amr Habish (Boxing)
  - Coach Mohamed Abdelhamid (MMA & Kickboxing)
  - Coach Karim El-Badry (Strength & Conditioning)

  Every coach card (homepage preview + `/coaches` page) renders a branded initials monogram (`src/components/coach-avatar.tsx`) instead of a photo. The monogram is a deliberate interim state, not a broken image; setting `photoUrl` on a coach switches that card to the photo with no page edits. Needs explicit confirmation that we have permission to publish each coach's photo, per the brand brief's rule against publishing photos of real people without confirmed permission.

  Suggested format once ready: square or portrait crop, at least 800×800px, JPG or WebP.

## Text content still needed

- **Per-station descriptions (9)** — `src/data/stations.ts` carries the nine official station NAMES only. An earlier version also printed a one-line description under each ("Jump rope, movement prep", "Med-ball & combinations", and so on); those came from an unverified source alongside an incorrect station list, and were removed rather than rewritten when 9th Round supplied the official names. The grid reads well as names alone, so this is optional — but if descriptions are wanted, supply one short line per station in both languages and add a `detail` field to `Station`.

- **Two circuit claims awaiting confirmation** — both removed from the site for the same reason, and currently published nowhere:
  - Cadence: "you move to the next station every three minutes, three short exercises per round with brief rests".
  - Programming phases: the year moving through "Build, Ignite, Challenge and Master".

  Confirm or discard. If confirmed, both go back into `src/i18n/dictionary.ts` under `howItWorks`.

- ~~Arabic wording check on one station~~ — **settled 2026-12-10.** "Coordination" is "كوردينيشن", chosen for consistency: five of the nine stations are already transliterations (كيك بوكسينج, سبيد بول, بير باج, MMA), so a transliteration matches both the site's voice and how the term is said on the gym floor.

## Open question, not an image gap

- FIT PRO package pricing (1/3/6 months) is `null` in `src/data/packages.ts` and renders as "TBC" — this was left blank in the original brief, not an image issue, just flagging it alongside the coach photos since both are the two known content gaps in this batch.
