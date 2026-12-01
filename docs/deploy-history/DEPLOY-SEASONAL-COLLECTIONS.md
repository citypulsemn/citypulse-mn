# Deploy — Seasonal collections (Holiday Season and five more)

*1 Dec 2026. Taren's ask: "view all the christmas items in a single spot",
widened to every season. Option A of the three proposed that day.*

## What shipped

Six new collections, each a normal `/collections/<slug>` page with its own
calendar feed:

| Page | Season | Live count on 1 Dec |
|---|---|---|
| `/collections/holiday-season` | Nov 15 → Dec 31 | **122** |
| `/collections/new-years-eve` | Dec 26 → 31 | 5 |
| `/collections/valentines` | Feb 1 → 14 | 0 (not yet researched) |
| `/collections/st-patricks-day` | Mar 1 → 17 | 0 |
| `/collections/fourth-of-july` | Jun 28 → Jul 5 | 0 |
| `/collections/halloween` | Oct 1 → 31 | 0 |

- **In season**, the card leads the list on `/collections` and the
  homepage's "Browse by collection" strip. Out of season it's hidden from both.
- **Out of season** the page still loads. It lists any events already on the
  calendar for the *next* season, or says "Back for the season on Friday,
  October 1, 2027." Google keeps the address, and nobody hits a dead link.
- Holiday Season covers Christmas, Hanukkah and Kwanzaa, named
  "Holiday Season" on purpose.

## Why it's built this way

- **No new system.** A collection was already a named filter that gets a page,
  a feed, a sitemap entry and a strip pill. Each season is one entry.
- **Whole-word title matching.** The first count's plain search pulled in
  "Vikings vs. Carolina Panthers" through "carol". Matching whole words fixes
  it, and so does matching on the title only: a jazz night whose description
  mentions "a holiday treat" isn't a holiday event.
- **The season bounds the events, not a rolling window.** Without that, an
  August page would list a September "haunted" tour as Halloween.
- **The feed covers the whole season.** Ordinary feeds look 30 days ahead, but
  on Nov 15 the Dec 31 shows are 46 days out.

## Files

| File | Change |
|---|---|
| `lib/collections.ts` | `anyWords` + `season` fields, six entries and their word lists, `matchesAnyWord`, `seasonSpan`, `visibleCollections` |
| `lib/feeds.ts` | the feed honours both fields (same spec, same answer as the page) |
| `components/CollectionsStrip.tsx`, `app/collections/page.tsx` | show only in-season and evergreen collections |
| `app/collections/[slug]/page.tsx` | the "Back for the season on …" line |
| `lib/editorial.ts` | /for-partners feed counts: eight → fourteen collections, seventy-nine → eighty-five feeds (the drift test demanded it) |
| `lib/__tests__/collections.test.ts`, `for-partners.test.ts` | golden tests |
| `docs/COLLECTIONS.md` | seasonal section |

No database change, no pipeline change.

## Gate

- `npx tsc --noEmit` clean · `npm run build` clean · `npm audit` 0
- `npm test`: 3,480 pass. One failure, `corrections.test.ts` "the lock", is the
  known fresh-Windows-worktree CRLF quirk. The same file passes 80/80 in the
  main checkout.
- Mutation checks: substring matching instead of whole words fails 2 tests,
  and removing the season window fails 2.
- `npm run lint` isn't configured (it opens Next's setup prompt). That was
  already the case before this change.
- Smoke against the production build with live data: holiday page 200 with
  122 events and no "Carolina"; halloween page shows the "Back for the
  season" line; `/collections` and the homepage strip lead with Holiday Season;
  `/feeds/holiday-season` returns 122 events; looks right at phone width.

## Deploy

Push to `main`. Vercel deploys on its own. No env vars, no SQL.

## Verify (on www, after Vercel says Ready)

1. `https://www.citypulsemn.com/collections/holiday-season` lists 100+
   events, and the browser tab reads "Twin Cities Holiday Events".
2. The homepage's "Browse by collection" strip starts with **Holiday Season**.
   The homepage refreshes every 30 minutes, so give it that long. If your phone
   shows the old strip, it may be the service worker: reload twice.
3. `/collections/halloween` loads and says "Back for the season on Friday,
   October 1, 2027."
4. `/collections` shows a Holiday Season card and no Halloween card.

## Tuning

Word lists and dates are plain text in `lib/collections.ts`. If something
festive is missing, add its word. If something wrong sneaks in, the word that
caught it is too broad. The `anyWords` lists are title-only.

## Rollback

Revert the commit and push. Nothing is stored, so nothing is left behind.
