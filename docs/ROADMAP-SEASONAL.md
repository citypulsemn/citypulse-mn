# Roadmap — Seasonal graphics

> **S1 BUILT 28 Nov 2026**; see `deploy-history/DEPLOY-SEASONAL-S1.md`. One
> design change from the draft below: the **browser** picks the season (a
> 3-line inline script), not the server, because ~370 pages are fully static and
> a server stamp would freeze on them. Decision 1 below is updated to match.
>
> **S2 BUILT 29 Nov 2026, with S3's carnival slot folded in**; see
> `deploy-history/DEPLOY-SEASONAL-S2.md`. All nine seasons from the menu are
> drawn. Pride runs **all of June** (the festival weekend isn't
> rule-predictable). The Winter Carnival is wired up but shows nothing until
> its dates are typed into `CARNIVAL_DATES` in `lib/seasons.ts`. What's left of
> S3 is only the optional ops-digest nudge; S4 (email) is still open.

*28 Nov 2026. Taren's ask: "simple and on theme
graphic updates that only run during specific events or time ranges." Recon'd
against the working tree before writing. The standing quality gate applies to
every item. Sizes are honest estimates.*

## What it is, in one paragraph

A small seasonal touch on the **skyline logo** (snowflakes over the skyline at
Christmas, a pumpkin at Halloween, fireworks for the Fourth and New Year's, a
Ferris wheel for State Fair week). It turns itself on and off by date. There's
one plain calendar file Taren can edit, no database, and a 3-line inline script. Outside
every window the site looks exactly as it does today.

## What recon found (the facts the design rests on)

| Fact | Where | Why it matters |
|---|---|---|
| The skyline is a single inline SVG path, gold stroke, 44×40 (30px wide on phones) | `components/Logo.tsx` | It's the natural place for the accent, and it's **small**, so accents have to read at 30px. |
| `Logo` appears on every surface: TopBar, the homepage explorer, 404, error, offline | `components/TopBar.tsx`, `EventsExplorer.tsx:482`, `app/not-found.tsx`, `app/error.tsx`, `app/offline/page.tsx` | One component change covers the whole site. |
| The homepage explorer is a **client component** (`"use client"`) and renders `Logo` | `components/EventsExplorer.tsx:1` | If `Logo` worked out the date itself, the server (page built up to 30 min ago) and the phone (now) could disagree near a boundary. That causes a React hydration mismatch. **Key design decision below.** |
| Homepage, day and weekend pages cache for 30 minutes (`revalidate = 1800`). **~370 pages are fully static** and built once per deploy: Places detail pages and `/places/discover` (`revalidate = false`), plus privacy, terms, submit and the partner pages | `app/page.tsx:22`, `app/places/[kind]/[slug]/page.tsx` | Found while building S1. A season stamped by the server would freeze on the static pages until the next push. **Decision 1 is built around this.** |
| "Today" must be Chicago time, never UTC | `lib/clock.ts` (`chiTodayKey`), ENGINEERING rule 10 | On UTC servers, a UTC date flips the theme at 6 PM Chicago the night before. |
| The service worker never caches HTML. Only hashed build assets and the offline page are cached | `public/sw.js:4-12` | Seasonal HTML can't go stale on phones. The offline page can keep whatever season it had at install, which is harmless. |
| A WCAG contrast helper already exists | `lib/contrast.ts` | Any new accent colour gets a contrast test on navy for free. |
| No date-rule helpers exist (Thanksgiving, Labor Day) | grep for `thanksgiving`/`nthWeekday` in `lib/` | We write one small `nthWeekday` function. That's the only new logic. |

## Key design decisions

1. **The browser picks the season before first paint; CSS does the rest.**
   The root layout embeds absolute date ranges (last, this and next year) in a
   3-line inline `<head>` script. The script compares them to today's Chicago
   date and sets `<html data-season="…">`. `Logo` draws every accent group (a
   few short paths each), and CSS shows only the one that matches. *Why:* it's
   correct on fully static pages, and there's no flash because it runs before
   paint. `suppressHydrationWarning` on `<html>` covers only that one
   attribute. (A server-only stamp was the first design. It was dropped once
   recon found ~370 static pages; adding `revalidate` to the layout instead
   would have made Places pages regenerate on crawler hits, which is the
   August CPU incident.)
2. **The calendar is code, not database.** `lib/seasons.ts` holds a plain list,
   in the same spirit as `lib/editorial.ts`. Taren can edit it from GitHub on a
   phone. There's no schema change, and the build never touches the DB (rule 2).
3. **Honest dates only.** A window is either a fixed date (Oct 24–31), a rule
   that is genuinely true (State Fair = the 12 days ending Labor Day), or a date
   Taren types in for that year. We never guess a variable date like the Winter
   Carnival. If no date is entered for this year, it simply doesn't show.
   That's honest emptiness (rule 6).
4. **Static, not animated.** No falling snow and no motion. It's calmer, it
   costs nothing, and `prefers-reduced-motion` doesn't come into it. (A CSS-only
   twinkle could come later if Taren wants it, with reduced-motion respected.)
5. **When two windows overlap, the more specific one wins** (New Year's Eve
   beats "winter holidays"). Each entry has a priority, and a golden test pins
   the overlaps.
6. **The name, aria-label and wordmark stay the same.** The accents are
   `aria-hidden` decoration. Screen readers and Google see nothing new.

## Proposed calendar (Taren's call; this is a starting menu)

| Season | Window | Rule type | Accent idea |
|---|---|---|---|
| Winter holidays | Day after Thanksgiving → Dec 30 | rule (4th Thursday of Nov) | 3–4 small snowflakes above the skyline |
| New Year's | Dec 31 → Jan 1 | fixed | fireworks bursts |
| Valentine's | Feb 10 → Feb 14 | fixed | one small heart on a tower |
| St. Patrick's | Mar 14 → Mar 17 | fixed | shamrock (St. Paul's parade is the local hook) |
| Pride | Twin Cities Pride weekend, or all of June | Taren decides which | rainbow stroke on the skyline |
| Fourth of July | Jul 1 → Jul 4 | fixed | fireworks |
| State Fair | 12 days ending Labor Day (starts the Thursday before) | rule (1st Monday of Sep) | small Ferris wheel beside the skyline, no fair branding |
| Halloween | Oct 24 → Oct 31 | fixed | pumpkin + a bat |
| Winter Carnival | Taren types this year's dates | manual, per year | ice-palace spire; doesn't show if no date entered |

Deliberately **not** proposed: weather-driven themes such as "first snow",
which need a weather API and an always-on dependency (YAGNI), and anything
using an organisation's logo or trademark (the Fair, Pride org, Carnival).

## The roadmap

### S1 — The engine + one season (Winter holidays) · Size **S**
This one is worth shipping now, because today (28 Nov) falls in the winter window.

- `lib/seasons.ts`: the calendar list, `nthWeekday(year, month, weekday, n)`,
  and `seasonFor(dayKey): SeasonId | null`. All of it is pure.
- `lib/__tests__/seasons.test.ts` golden tests:
  - Boundary days: the first day in, the last day in, the day after out.
  - Thanksgiving across several years, including years where Nov 1 falls on a Thursday.
  - The Labor Day and State Fair start rule.
  - Overlap priority (Dec 31).
  - Honest emptiness: an ordinary day returns `null`, and a manual season
    with no date for this year returns `null`.
  - The Chicago-vs-UTC boundary: 11:30 PM Chicago on Oct 23 is not Halloween.
- `app/layout.tsx`: `data-season` goes on `<html>` only when a season is active,
  so outside a season the HTML is identical to today's.
- `components/Logo.tsx`: add the `<g className="s-winter">` group.
  `globals.css`: hide every group by default and show the matching one.
- **Verify:** load the site and check `data-season="winter"` on the
  production HTML (`curl -L` www). Screenshot the logo at phone (30px) and
  desktop sizes, on the homepage and a TopBar page. Confirm the console shows
  no hydration warning.
- **Rollback:** delete the entry from the calendar (one line), or revert the commit.

### S2 — The rest of the fixed-date and rule seasons · Size **S**
Halloween, Fourth of July, New Year's, Valentine's, St. Patrick's and State
Fair. This is mostly SVG drawing. Each accent must read at 30px. If it doesn't,
cut detail until it does.
- **Preview without waiting for the date:** a `/admin/seasons` page behind the
  existing admin auth (`lib/admin-auth.ts`). It shows every logo variant side
  by side at both sizes, so Taren can review on a phone. It doesn't use a
  `?season=` URL override, because reading the query string would switch the
  cached pages to per-request rendering.
- **Verify:** golden tests extended, admin preview screenshot, and every accent
  colour checked against navy with `lib/contrast.ts` (≥3:1 for graphics).

### S3 — Manual-date seasons (Winter Carnival, Pride if chosen) · Size **XS**
The `manual` entry type keeps a per-year date map that Taren fills in. A test
pins "no date this year → doesn't show." The ops digest can add a one-line
reminder when a manual season has no dates for the coming year, but only if
Taren wants the nudge.

### S4 — Optional: a seasonal line in the weekly email · Size **S** · *ask first*
The digest header could carry the same season, as a small hosted PNG or a
text accent, because email clients strip inline SVG. It's worth it only if
Taren wants the email to feel seasonal. Copy goes in `lib/editorial.ts` per
the voice rules.

## Explicitly out of scope (and why)

- **Favicon / PWA home-screen icon.** Phones and browsers cache these for
  weeks and won't reliably switch back, so you could get a pumpkin in December.
- **Social share (OG) images.** Facebook and others cache them per URL for a
  long time, so a snowflake card could keep circulating in July.
- **Instagram reels/cards.** Per the 19 Oct decision, we build nothing more for Instagram.
- **Popups, banners or overlays.** These violate the product stance (no dark
  patterns), and a banner takes space from the events.
- **A DB table or admin editor for seasons.** A code file does the job, and
  edits ship through the normal deploy.

## Open questions for Taren

1. Which seasons from the menu, and should Pride run for the weekend or all of June?
2. Is snowflakes-on-the-skyline the right first one to ship now, while it's in season?
3. Should the email carry the season too (S4), or keep it site-only?
