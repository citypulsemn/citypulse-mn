# Deploy — Dec 2026 retro items A1, A2, A4, A7, A8

Five small items from `docs/RETRO-DEC-2026.md`, built together on 7 Dec 2026
because Taren asked for them together. No schema change, no new secret, no new
dependency.

## What shipped, and why it is shaped this way

**A1 · Email clicks are counted.** Every link in the Thursday email already
carries `utm_medium=digest` (or `forward`). When an event page opens with that
tag, the view beacon now reports the word `email` as where the reader came
from, instead of a hostname. Mail apps usually send no referrer, so these
arrivals used to land in "direct" and the email's clicks were invisible.
Vercel can show UTM tags only with its paid Plus add-on; this uses the
counter we already own. It sends *less* than before (one fixed word, not a
hostname), so the privacy page needs no change.
Files: `lib/referrers.ts` (`beaconArrival`, plus `email` in
`normalizeReferrer`, `referrerLabel`, `referrerChannel`),
`components/StatBeacon.tsx`.
*Limit:* only event pages carry the beacon, so a click on the email's "See
everything" button (home page) or a Places link is not counted. Most email
links are event links.

**A2 · A browser that says it is automated doesn't count as a view.** The
JavaScript-running crawler that inflated views (361 views of 359 listings on
the morning of 7 Dec, no ticket clicks) is skipped when it sets
`navigator.webdriver`, as automated Chrome does. Only views are skipped;
ticket clicks are untouched. The ops email's Engagement line now leads with
ticket clicks. *If the next crawler day still spikes,* the crawler does not
set the flag, and the next step is the retro's fallback: count a view only
after the page has been visible for two seconds.

**A4 · Day pages and /this-weekend say there is an email.** /this-week opens
with a line saying it is the Thursday email, linking to its sign-up box, and
converts about 19 readers per 1,000. Day pages (2 per 1,000) and
/this-weekend (0 of 903) had no such line. Both now have one under the
header, jumping to the page's one sign-up box. Still one box per page and no
popup. The copy is in `lib/editorial.ts` → `SUBSCRIBE_HOOKS`; edit it freely.
The page titles and descriptions were **not** changed: day pages are the one
search surface that grew (88 → 377 clicks), and a title change risks it.

**A7 · The PC runner fails loudly.** A new **PC runner** section in the
Monday ops email alerts when the newest verified listing is 5+ days old (the
healthy maximum is Thursday→Monday, 4 days; Thanksgiving's miss read 7) or
the newest research run started 8+ days ago. Local research runs now record
the time their queue was written as their start, so the Pipeline section
shows real durations instead of "0s". (`judgeRunner` / `RUNNER_STALE` in
`lib/ops-digest.ts`, the read in `lib/ops-inputs.ts`, `researchStartedAt` in
`lib/research-queue.ts`.)

**A8 · The monthly audience read.** `npm run audience` (read-only) prints the
next row for the table in the retro doc: ticket clicks and email arrivals for
the last 28 days, subscribers, and new sign-ups by page. It leaves the
Vercel and Search Console cells as "?" with the steps to fill them, because
neither can be read from here. On 7 Dec it printed 514 ticket clicks
(9 Nov–6 Dec) and 58 subscribers, matching the retro's hand count.

## Tested

- New golden tests: `referrers.test.ts` (A1), `ops-digest.test.ts` (A1, A2,
  A7 boundaries at 5 and 8 days, nothing recorded, failed read),
  `research-queue.test.ts` (A7 start time: recent, future, stale, exactly 2
  days), `audience-read.test.ts` (A8). Four deliberate breaks of the new rules
  each failed a test.
- Gate: `tsc` clean; 3,506 of 3,507 tests pass. The one failure,
  `corrections.test.ts` "the edit path sets the lock", fails the same way on
  untouched code in a fresh Windows checkout (line endings, a known local
  artefact). `npm run build` clean; `npm audit` 0 vulnerabilities.
- Smoked on a local production build with live data, phone width:
  - an event page opened with `?utm_medium=digest` produced
    `{"action":"view","ref":"email"}`; with `navigator.webdriver` set, no view
    was produced; with neither, `ref` was the plain referrer as before. (The
    beacon was captured in the page, not sent, so no test counts reached the
    live tables.)
  - /day/2026-12-12 and /this-weekend show the new line; its link lands on
    the sign-up box; one box per page.
  - `npm run ops-digest -- --dry-run` showed "PC runner: last verify pass 3
    days ago" and "0 event-page arrivals from our email".

## Deploy

Push to `main`; Vercel deploys on its own. Nothing to set in Vercel, GitHub
or Supabase.

## Verify after deploy

1. `curl -sL https://www.citypulsemn.com/this-weekend | grep -o "Get Thursday"`
   prints a match (the line is live). Same for a day page with `Get it free`.
2. On your phone, open a day page. If the line is missing, the old page is
   cached by the site's service worker: close the tab and reopen.
3. After Thursday's email goes out: Admin → Growth's referrer list shows
   **Our email**, and next Monday's ops email shows a non-zero "event-page
   arrivals from our email". Zero after a send means A1 is not working.
4. Monday's ops email has a **PC runner** section with no alert.
5. The next crawler day (views roughly equal to listings viewed, no extra
   ticket clicks) should look flat. If it still spikes, see A2's fallback.

## Rollback

`git revert` the commit and push. No data to undo: the only new stored value
is the `email` row in `referrer_stats`, which harms nothing if left.

## Owner half (Taren)

- Copy `UNSUBSCRIBE_SECRET` from Vercel into the runner's `.env.local` (the
  inbox email's one-tap buttons need it).
- First Monday of each month: `npm run audience`, then fill the three "?".
