# Deploy — Seasonal graphics S2 (all the seasons)

*29 Nov 2026. Roadmap: `docs/ROADMAP-SEASONAL.md`, item S2, plus S3's
Winter Carnival slot. Builds on S1 (`DEPLOY-SEASONAL-S1.md`).*

## What shipped

Every season from the roadmap menu now has its own logo accent. Each one turns
on and off by Chicago date:

| Season | Window | Accent |
|---|---|---|
| New Year's | Dec 31 → Jan 1 | gold and cream fireworks |
| Winter Carnival | **only once dates are typed in** | ice-blue spires, one with a flag |
| Valentine's | Feb 10 → 14 | two pink hearts |
| St. Patrick's | Mar 14 → 17 | a green shamrock |
| Pride | all of June | the skyline itself turns rainbow |
| Fourth of July | Jul 1 → 4 | red, cream and blue fireworks |
| State Fair | the 12 days ending Labor Day (Thu → Mon) | a Ferris wheel on the left roof |
| Halloween | Oct 24 → 31 | an orange moon with a bat, and a second bat |
| Winter holidays | day after Thanksgiving → Dec 30 | snowflakes (S1, unchanged) |

**New: `/admin/seasons`** (a "Seasons" tab in admin). It shows every accent
pinned at desktop and phone size, each season's dates this year and next, and
which one is on now. Use it to review any season on your phone, any day of the
year.

## Files

| File | Change |
|---|---|
| `lib/seasons.ts` | Nine seasons, `ACCENTS` (the colours), `SEASON_NAMES`, `SEASON_IDS`, Labor Day rule, empty `CARNIVAL_DATES` |
| `lib/__tests__/seasons.test.ts` | 20 → 48 tests (below) |
| `components/Logo.tsx` | Draws all accents; optional `preview` prop for the admin page; `burst`/`heart`/bat helpers |
| `app/globals.css` | One show-rule per season, Pride's rainbow stroke, preview tile styles |
| `app/admin/seasons/page.tsx` | The preview page (per-request, no DB) |
| `components/admin/AdminTabs.tsx` | The "Seasons" tab |

## Design decisions

- **Pride = all of June.** Twin Cities Pride's festival weekend moves, and no
  rule predicts it reliably. Guessing it would break the honest-dates stance.
  To narrow it to the weekend instead, make it a typed-in season like the
  carnival.
- **The Winter Carnival shows nothing until you add its dates.** Add one line
  per year to `CARNIVAL_DATES` in `lib/seasons.ts`, e.g.
  `2027: ["2027-01-28", "2027-02-07"],`, using the official dates. Then push.
  If its dates ever overlap Valentine's, the carnival wins.
- **State Fair is computed, not typed.** The fair's own rule is "12 days
  ending Labor Day". The test checks it opens on a Thursday and closes on a
  Monday for every year from 2025 to 2035, and matches 2025's actual dates
  (Aug 21 – Sep 1).
- **No fair, Pride or carnival branding.** These are generic shapes only.
- **The preview never fights the live season.** The CSS shows an accent when
  `<html data-season>` names it, *unless* that logo is pinned with a
  `preview-…` class. Checked live: with the site in winter, each of the nine
  preview logos showed only its own accent.
- **Every colour clears 3:1 on navy** (WCAG for graphics), and a test enforces it.

## Quality gate

- `npx tsc --noEmit`: clean
- `npm test`: 3,475 / 3,476. The one failure is the known Windows CRLF
  `corrections.test.ts` case, which passes 80/80 with LF endings, proven 28 Nov.
  `seasons.test.ts` has 48/48: every window's first and last day and the days
  either side; Dec 30→31 and Jun 30→Jul 1 handovers; New Year's Day
  caught from the previous year; State Fair 2025–2027 plus Thu/Mon over
  11 years; carnival never shows with no dates; ordinary days show nothing;
  the shipped script at the Chicago-midnight boundaries in both CST (-6) and
  CDT (-5); a drift guard that every season has its drawing and CSS rule; and
  colour contrast.
- `npm run build`: clean · `npm audit`: 0 vulnerabilities
- `npm run lint`: not configured in this repo (it opens ESLint's setup
  prompt), so it isn't part of the gate.
- **Smoke** (local production build): `/admin/seasons` returns 401 without a
  login and 200 with one. The local server ran on a throwaway test password,
  never the real one. Every date line was checked against the table above. All
  nine accents were rendered and screenshotted at 240px, 80px, 44px and 30px.
  Two overlaps were found and fixed: the right-hand firework and bat touched
  the tower. At phone size (30px) each accent reads as a small coloured mark
  beside the skyline, a hint rather than a picture, which is by design.

## Deploy

```powershell
git -C C:\Users\mccul\Documents\Event_Site\citypulse-mn\.claude\worktrees\seasonal push origin HEAD:main
```

## Verify on production

1. Open `https://www.citypulsemn.com/admin/seasons` and log in. You should see
   nine rows, "On now: Winter holidays", and each logo with its own accent.
2. The homepage should still show snowflakes, as before.
3. `curl -sL https://www.citypulsemn.com/ | Select-String '"newyear"'`
   should find the script's ranges.
4. **Dec 31:** snowflakes swap to fireworks. **Jan 2:** plain logo.

## Rollback

- **One season off:** delete its line from `SEASONS` in `lib/seasons.ts` and
  push. The drift-guard test will then ask you to remove its CSS rule too, or
  you can leave the rule; it's harmless.
- **All of S2:** `git revert <this commit>` and push. That returns the site to
  S1, winter only.
