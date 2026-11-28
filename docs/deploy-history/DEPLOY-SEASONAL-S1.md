# Deploy — Seasonal graphics S1 (winter snowflakes)

*28 Nov 2026. Roadmap: `docs/ROADMAP-SEASONAL.md`, item S1.*

## What shipped

Four small cream snowflakes now sit in the sky above the skyline logo, on
every page. They show from the day after Thanksgiving through Dec 30, using
Chicago dates. Outside that window the logo looks exactly as it did before.

| File | Change |
|---|---|
| `lib/seasons.ts` | The calendar (one entry: winter), `nthWeekday`, `seasonRanges`, `pickSeason`, and `seasonScript`, which builds the inline script |
| `lib/__tests__/seasons.test.ts` | 20 golden tests: Thanksgiving 2024–2030 (including the earliest and latest possible dates), first and last days, Dec 31 out, old-deploy expiry, and the shipped script run at the Chicago-midnight boundaries |
| `app/layout.tsx` | One inline `<script>` in `<head>`, plus `suppressHydrationWarning` on `<html>` |
| `components/Logo.tsx` | A hidden `<g class="season s-winter">` holding four snowflake paths |
| `app/globals.css` | Two rules: accents are hidden by default, and the winter one shows when `data-season="winter"` |

## Why it's built this way

- **The browser picks the season, not the server.** This changed from the
  roadmap draft, which had the server stamp it. About 370 pages are fully
  static and built once per deploy: every Places detail page, plus
  `/places/discover`, privacy, terms, submit and the partner pages. A
  server-stamped season would freeze on those until the next push. Instead the
  server embeds absolute date ranges for last year, this year and next year.
  A 3-line script compares them to today's Chicago date before the page
  paints, so there's no flash. If a static page somehow survives more than a
  year, it shows no season rather than a wrong one.
- **We didn't add `revalidate` to the layout** to keep those pages fresh.
  The lowest `revalidate` across a route wins, so it would have made the Places
  pages (`revalidate = false`) regenerate on crawler hits. That's the August
  CPU-overage shape.
- **`suppressHydrationWarning` covers only `<html>`'s own attributes**, which
  is exactly the one the script sets. Hydration warnings anywhere else on the
  page still show.
- **Honest dates.** Thanksgiving is computed (4th Thursday of November), never
  hard-coded or guessed.

## Quality gate

- `npx tsc --noEmit`: clean
- `npm test`: 3,447 / 3,448. The one failure is `corrections.test.ts` "the
  edit path sets the lock…", the known Windows CRLF failure in a fresh
  checkout (see memory). It's unrelated: that test reads a SQL source file,
  and this change touches no SQL.
- Mutation check: changing `<=` to `<` in the script fails 1 test, and
  dropping the "+1 day after Thanksgiving" fails 3. Both were restored.
- `npm run build`: clean
- `npm audit`: **1 moderate. This is not 0, and it is not from this change.**
  It's a new advisory against `next@15.5.28` (fix: `npm audit fix`), and the
  main checkout shows it too. It's a separate dependency bump.
- Smoke (production build, `next start`, worktree): `/` and `/terms` (static)
  both have `data-season="winter"` and the accent showing at 44px (desktop)
  and 30px (375px phone). With the attribute removed, the accent is
  `display: none`. The console has no hydration warning. The only errors are
  Vercel's analytics scripts 404ing locally, which is expected.

## Deploy

Pushing to `main` deploys on Vercel.

```powershell
git -C C:\Users\mccul\Documents\Event_Site\citypulse-mn\.claude\worktrees\seasonal push origin HEAD:main
```

## Verify on production

1. `curl -sL https://www.citypulsemn.com/ | Select-String 'data-season'`
   should find the script, with ranges that include `"2026-11-27","2026-12-30"`.
2. On a phone, open citypulsemn.com and look for snowflakes above the skyline.
   If you don't see them, the service worker may be serving the old JS, so pull
   to refresh twice.
3. Open a Places detail page (static) and check the flakes are there too.
4. **On Dec 31**, check the flakes are gone.

## Rollback

- **Turn it off only:** delete the `winter` line from `SEASONS` in
  `lib/seasons.ts` and push. The script then sets nothing.
- **Remove it all:** `git revert <this commit>` and push.
