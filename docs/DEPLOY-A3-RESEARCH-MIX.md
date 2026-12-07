# Deploy — A3: research moves toward food, festivals and the unusual

Retro item A3 (`docs/RETRO-DEC-2026.md`), decided by Taren on 7 Dec 2026 as
Q1 (a): reallocate research, don't add to it, and let music keep its free
importer. No schema change, no new secret, no change to the Sunday task.

## What shipped, and why

**The problem.** Per listing, Food & Drink and Unique drew about seven times
music's ticket clicks, and Festival four times. All three run nearly empty
from late December: on 7 Dec no January week held more than 1 Food & Drink,
0 Unique or 2 Festival listings. The rooms that fed those
categories were summer and fall places (the Renaissance Festival, Sever's,
orchards, fairgrounds, Scream Town), so the supply dried up with the season.
Meanwhile 6 of the 10 weekly venue sweeps went to music, including five rooms
the free First Avenue importer already reads.

**The change**, same budget (10 sweep agents, 100 web searches a week):

| Weekly sweeps (near band) | Before | Winter now | Summer now |
|---|---|---|---|
| Music | 6 | 2 | 3 |
| Family | 3 | 3 | 3 |
| Unique | 1 | 2 | 1 |
| Food & Drink | 0 | 2 | 2 |
| Festival | 0 | 1 | 1 |

- **Music** keeps sweeping 10 rooms year-round (The Armory, Fillmore,
  Varsity, Uptown, Cedar, Dakota, Hook and Ladder, Crooners, Orchestra Hall,
  Ordway), plus the four outdoor rooms May–Sep. Off the sweep: the five rooms
  `import-venues` reads for free, the two arenas (the general music agent
  finds arena tours anyway), and the rooms with the fewest clicks per listing
  (331 Club: 91 listings, 1 click in 90 days). **Every room keeps its venue
  page**; only the sweep changed. The general music agent still runs every
  week.
- **Food & Drink:** five taprooms (Utepils, Surly, Pryes, Day Block, Bad
  Weather), Midtown Global Market, Black Forest Inn, Kramarczuk's, Travail,
  and the Germanic-American Institute. Each one already produced listings
  that readers clicked through to tickets.
- **Festival:** Union Depot, Mall of America, the State Fairgrounds, and, in
  December–February, the Saint Paul Winter Carnival and The Great Northern.
- **Unique:** the same four rooms, plus Art Shanty Projects, the U.S. Pond
  Hockey Championships and the Luminary Loppet in December–February.
- **Seasons:** a venue can carry the months it is worth sweeping, so January
  doesn't spend searches on a bandshell or a corn maze.
- **No new venue pages.** The new food, festival and winter sources live in a
  sweep-only list. An organiser like Art Shanty Projects is told to give the
  place its page names as the venue, so the listing lands on the real lake or
  park.

Every listing still needs a page that names it: the sweep prompt's rules
(source URL, check the year, no invented times) are unchanged.

## Tested

- Golden tests in `lib/__tests__/venues.test.ts`: the weekly total is exactly
  10 sweeps in winter, July and September; winter gets 2 food, 1 festival and
  2 Unique sweeps; seasons hold in both directions; the importer's rooms are
  off the sweep and still have pages; no sweep-only source gets a page; every
  new city maps to a real area; an organiser is labelled as one in the
  prompt. Four deliberate breaks (food not anchored, seasons ignored, the
  year boundary broken, an importer room swept) each failed tests.
- A real queue from `npm run pipeline -- --emit-queue` for 7 Dec: 31 tasks
  and 100 sweep searches (the same as before), with the sweeps exactly as in
  the table.
- Gate: `tsc` clean; 3,514 of 3,515 tests pass (the one failure is the known
  fresh-checkout line-ending test in `corrections.test.ts`, which fails the
  same way on untouched code); `npm run build` clean; `npm audit` 0
  vulnerabilities.

## Deploy

Push to `main`. The Sunday research task updates its own checkout to
`origin/main` before it runs, so this Sunday's pass uses the new mix.

## Verify

1. Sunday's research folder (`Documents\CityPulseMN\research\<date>\`) has
   `near-food-venues-1.md`, `near-food-venues-2.md`,
   `near-festival-venues-1.md` and `near-weird-venues-2.md`, and only
   `near-music-venues-1/2`.
2. Monday's ops email: the Coverage section. **Done when** Food & Drink,
   Festival and Unique meet their weekly floors (3, 2 and 1) every week through
   January, and weekly ticket clicks stay above about 100.
3. Spot-check a few new food or winter listings: each has a source page that
   names the event and the date with the right year.
4. Music: the venue importer's Monday and Thursday runs still add First
   Avenue's shows. Music listings will fall; that is the point. Watch only for
   a well-known room going dark on its venue page.

## Rollback

`git revert` the commit and push. The next Sunday goes back to the old mix.
Listings already found stay; they are real events.

## Not done here

- Summer festival sources (the parishes and cultural centres that found Polish
  Fest and PryesFest) aren't added yet. The spec put winter first; add them in
  spring, using the same history query.
- The family sweeps are unchanged, including Three Rivers Park District, which
  A6 flags as a source of clash noise.
