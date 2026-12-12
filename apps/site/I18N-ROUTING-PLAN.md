# Plan: `/en` and `/ar` routes with hreflang

**Status: PROPOSAL. Nothing in this plan has been implemented.**
Written 2026-12-10 against `site/phase-2-content`. Approve, amend or discard.

---

## 1. The problem this solves

Locale is currently client-side only. `LanguageProvider` reads
`localStorage` after hydration and imperatively sets `<html lang>` and
`<html dir>`. The server always renders English.

Three consequences:

1. **Google indexes zero Arabic content.** The whole site exists in
   Arabic — the `Dictionary` TypeScript interface forces both locales to
   implement identical keys, so parity is guaranteed by the compiler —
   and none of it is reachable by a crawler. For a gym in New Cairo,
   Arabic is the primary search language of the market.
2. **`hreflang` is impossible.** It requires one URL per language. Today
   both languages share a URL, so there is no way to tell Google the two
   are translations rather than duplicates.
3. **Arabic visitors see a flash of English** before hydration swaps
   `lang`/`dir`, which also costs a layout shift on the slowest
   connections — the ones most common on mobile data.

## 2. Measured scope

Counted on this branch, not estimated:

| Item | Count |
|---|---|
| Internal `href="/..."` occurrences | **16** |
| Files containing them | **10** |
| Routes to move under `app/[lang]/` | 9 |
| Static pages after the split | 21 → ~40 |
| New files needed | 1 (`middleware.ts`) |
| Files outside `apps/site` affected | **0** |

The surface is small because CTAs are already centralised in
`cta-buttons.tsx` and the nav arrays live in two components.

## 3. Implementation steps

1. **Move routes.** `app/{about,programs,coaches,classes,trial,contact,shop}`
   and `page.tsx` move under `app/[lang]/`. Shop keeps its own layout.
2. **`generateStaticParams`** returns `[{lang:"en"},{lang:"ar"}]` on each
   route, so both locales prerender. No runtime locale negotiation on a
   page request.
3. **`middleware.ts`** redirects a bare path to a locale: `/about` →
   `/en/about`. Match on `Accept-Language` for the root only; everything
   else uses a 308 so link equity transfers.
4. **Locale comes from the route, not storage.** `LanguageProvider`
   keeps serving the dictionary but takes `lang` as a prop from the
   layout instead of reading `localStorage`. The `useEffect` that sets
   `lang`/`dir` is deleted — the root layout sets both server-side, which
   is what removes the English flash.
5. **Rewrite the 16 internal links** to carry the prefix. Introduce a
   `href(lang, path)` helper so this is never hand-written again.
6. **`alternates.languages`** on every route, emitting `hreflang="en"`,
   `hreflang="ar"` and `hreflang="x-default"`.
7. **`sitemap.ts`** emits both locales, each entry carrying its
   alternates.
8. **The language toggle** becomes a link to the same page in the other
   locale rather than a state setter — which also makes it crawlable.

## 4. Redirect map

Every current URL changes, so every current URL needs a permanent
redirect. Put these in `next.config.mjs` `redirects()` as `permanent:
true` (Next emits 308, preserving the request method):

| From | To |
|---|---|
| `/` | `/en` (or `/ar` by `Accept-Language`) |
| `/about` | `/en/about` |
| `/programs` | `/en/programs` |
| `/coaches` | `/en/coaches` |
| `/classes` | `/en/classes` |
| `/trial` | `/en/trial` |
| `/contact` | `/en/contact` |
| `/shop` | `/en/shop` |
| `/shop/:slug` | `/en/shop/:slug` |

Note the existing `VERCEL_PRODUCTION_HOST` redirect in `next.config.mjs`
stays as-is and is unrelated; these are additive.

## 5. Risks

| Risk | Severity | Mitigation |
|---|---|---|
| Ranking loss while Google re-crawls the new URLs | **High** | 308s from every old URL; submit both sitemaps; expect a few weeks of flux. Do it sooner rather than later — the cost grows with every inbound link accumulated. |
| GA4 historical continuity breaks (page paths change) | Medium | Annotate the change date in GA4; build comparison views on page title rather than path. |
| Shop product URLs change | Medium | Covered by the `/shop/:slug` redirect above. |
| A missed internal link 308s on every click | Low | The `href()` helper plus a lint rule banning bare internal `href="/`. |
| Deploy releases the internal gym app too | **High** | Both Vercel projects build from the same production branch. This needs its own deployment window and approval, exactly as every other production change in this project has. |

## 6. Rollback

Revert the commit and redeploy. The `/en` and `/ar` URLs would then
404 for as long as they stay in Google's index, so rollback is cheap
technically but not free in SEO terms. Decide before merging, not after.

## 7. Recommendation

Worth doing, and worth doing **before** the site accumulates more inbound
links. But it is a distinct phase with its own review, its own deployment
window, and its own approval — not something to fold into the content
work on this branch.
