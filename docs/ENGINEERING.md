# Engineering rules — City Pulse MN

The standing rules, each earned by a production incident. They apply to every build, and every deploy guide assumes them. (Roadmap 2.3.)

## 1. The never-break contract for analytics & aux paths
Any read or write that isn't core to serving events — stats, trending, digest logging, ops gathers — is wrapped: try/catch → empty/no-op + console.error. **Origin:** the 5.1 admin-stats 500 — a live page crashed because a read assumed a table that hadn't been created yet. A missing instrument must never take down the panel it reports to.

## 2. DB-backed pages never prerender at build
On-demand ISR is the default; `generateStaticParams` needs a positive reason. **Origin:** the 5.5 Vercel build stampede — 16 parallel build-time prerenders exhausted the Supabase connection pool; 60s timeouts × 3 retries killed the build. Index pages doing ONE query at build (homepage, /ongoing) are the allowed pattern; per-slug fleets are not.

**If a build fails with "took more than 60 seconds" on an index page, click Redeploy.** 30 Nov 2026, 1528ff9: /collections/trending timed out 3 times and /neighborhoods once, so the deploy failed and the previous one stayed live. Measured right after, the queries took 0.3s (trending) and 0.15s (all published events), so it was one stuck database connection, not a slow page. Redeploy built cleanly. We deliberately didn't add a build-time query timeout: it would let trending prerender "nothing has broken out yet" for up to 30 minutes, which is untrue. Building those pages on every visit instead is the August CPU/egress shape. If it fails twice in a row, it's no longer a one-off: look at the Supabase pooler and `lib/db.ts` (one connection per process, no query timeout).

## 3. Know your environment's blind spots

> **Scope note (July 2026):** written for the ephemeral chat container. Work now happens on a local machine with a database, live-site egress, and a modern browser, so most of this dissolves — see `docs/HANDOFF.md`. The habit it taught (write DB paths defensively, name production-only failure modes in deploy guides) is worth keeping.

The dev container has **no database** (all DB paths ship pre-wrapped and are exercised for the first time in production — write them defensively), an **old WebKit renderer** (no flex-gap; some live CSS bugs won't reproduce here — the background-seam fix was verified by construction, not reproduction), and **no egress to the live site or Mapbox**. Production-only failure modes are named in deploy guides, not discovered by users.

## 4. Verify the axis the user reported
**Origin:** the venue-map fix that centered the pin when the complaint was page layout. A user report names an axis; the fix is verified on THAT axis before shipping. Screenshots beat assumptions.

## 5. True spans, not capped expansions
`daysSpanned` caps at `EXPAND_MAX_DAYS` (14) to keep the calendar grid sane. Any surface asking "is this running on day X?" uses TRUE span intersection (`spanEnd`), never the capped expansion. **Origin:** the 17-day fair invisible on /this-weekend; encoded as regression tests there and in lib/ongoing.

**Broken a third time, 5 Nov 2026 — and this time the cause was removed.** `isUpcoming`,
the one predicate behind every venue / city / neighborhood page, their index counts and
the sitemap's supply test, read `daysSpanned(ev).at(-1)`. For an over-cap run that is the
START day, so every run longer than two weeks read as finished on its second day: measured
through the callers on live data, 31 of 600 published rows, with the Grinch at Children's
Theatre among them and two venue pages claiming they had nothing on while an exhibition ran
inside them. The first two breaks (R1.5 on /this-weekend, then lib/ongoing) each fixed
themselves locally and left the shared predicate alone.

The rule generator was **duplication**: the span derivation existed twice, as
`lib/multiday.ts spanEnd` and inlined in `daysSpanned`, each commented as a mirror of the
other — so a new surface reached for whichever was nearest, and `daysSpanned`'s copy has a
cap welded on. In the record read path it now lives once, as `lib/dates.ts spanEndISO`;
`spanEnd` delegates to it and a test compares the two across ten shapes. **If you add a
surface, ask `spanEndISO` / `spanEnd` whether a run is on, and `daysSpanned` only when you
are painting grid cells.**

**THREE derivations still cannot delegate, so change them by hand with it.** Two successive
reviews on 5 Nov caught this paragraph undercounting — first saying one, then two, while the
day-page shelf was adding another in the same working tree. Count them before you trust this
list: `lib/events.ts readEventsForDay` re-expresses the rule in SQL with `EXPAND_MAX_DAYS`
hardcoded as `<= 13`; `lib/events.ts readAlsoRunningForDay` does it again with the cap
inverted to `> 13`; and `lib/event-view.ts` takes a string-max of start/end/multiDayEnd with
no later-date guard and no late-night rule (`eventTimeState`, live on the event page).
See [DEPLOY-ISUPCOMING-OVERCAP.md](deploy-history/DEPLOY-ISUPCOMING-OVERCAP.md).

## 6. Honest emptiness
Strips self-hide below minimum (trending, ongoing); pages render honest empty states; generators mark thin cards incomplete rather than padding. No sad placeholders, no fake content, no silent filtering — exclusions are reported with reasons.

## 11. Never derive a fact from prose when the primary source publishes it
The pipeline learned the Twins' September from *news articles about the schedule
release*. Four runs read four different articles and produced four Septembers that
disagreed; 13 of 20 published Twins listings were wrong, and the Wild the same. A
reader found it before we did (Aug 2026). MLB, the NHL and ESPN all publish exact
schedules as free JSON — see `docs/SPORTS-IMPORT.md`. A sportswriter's paragraph is
at best a hint that the feed changed.

Two corollaries, each paid for in the same incident:
- **A feed's placeholder is not a fact.** "Time not announced" arrives as a
  real-looking instant (MLB `08:33Z`, ESPN Eastern midnight). Taken literally it
  puts games on the wrong DAY. Carry the absence; render "All day".
- **Silence is not evidence of absence.** An empty feed and an offseason look
  identical. Derive the window from what the source actually returned and judge
  nothing outside it, or one bad morning at an API archives a season.

Corollary from the same audit: **two published events in the same venue at the same
time is a contradiction the site can detect on its own.** One query. It would have
caught this in June.
## 12. A fuzzy match may confirm, but it must never destroy
The music importer matches our listing titles against a venue's calendar, and that
matching is unavoidably loose — "Mastodon" is their "Mastodon with Deafheaven and
Alcest (18+)". So the verdicts are split by how much the evidence actually
supports: the room being DARK that night, or the show being visible ELSEWHERE on
the calendar, are strong enough to hide a listing. "The room is busy and nothing
matched" is not — that is likelier to be our matcher failing than the venue
forgetting a show, so it is flagged for a person and nothing is touched.

Two corollaries from building it (Aug 2026, `docs/MUSIC-IMPORT.md`):
- **Tightening a fuzzy matcher can cost more than it saves.** Adding a second
  threshold to guard an invented edge case broke headliner-plus-support, which is
  most of a venue calendar. Test matchers against real data, not imagined data.
- **A record must be able to match ITSELF.** `[^a-z]` folding turned "Altın Gün"
  into `alt n` and "Eivør" into `eiv r`, so both were hidden and re-created on
  every run. Any dedupe or reconcile key needs a round-trip test on the real
  values, accents and two-character band names included.
## 7. Smoke conventions
One `next start` cycle per build (repeated cycles exhaust the container — use plain `node -e`/tsx for pure-lib checks). RSC streaming inserts `<!-- -->` between text expressions — grep static strings only. wkhtmltoimage for visuals, minding rule 3's renderer caveats.

## Restore & package
```
cd /home/claude && rm -rf citypulse-mn && mkdir citypulse-mn && cd citypulse-mn \
  && unzip -q /mnt/user-data/outputs/citypulse-mn.zip && npm ci
cd /home/claude/citypulse-mn && rm -f /mnt/user-data/outputs/citypulse-mn.zip \
  && zip -rq /mnt/user-data/outputs/citypulse-mn.zip . -x "node_modules/*" ".next/*" ".git/*"
```
Quality gate per item: pure logic in lib/ + golden tests · idempotent additive schema · tsc clean · build clean · audit 0 · one smoke cycle · deploy guide.

## 10. Never compare a wall string against a real instant
Event times are naive Chicago wall strings. `new Date(wallString).getTime()` vs
`Date.now()` reads 7 PM Chicago as 7 PM UTC — five/six hours early on every Vercel and
Actions runner — and it is the single bug class behind Roadmap v5's R0.1 and all six R1
findings (evening events vanishing from collections, related strips, digests, and
event-page status every afternoon). All "is it past?"/window logic goes through
**`lib/clock.ts`** (R1.1): convert *now* into the wall frame (`chiNow`, `chiWallClock`)
and compare strings or day keys; `wallToInstant` exists only for true serialization
boundaries (ICS, JSON-LD, SQL params). In SQL, the same rule is rule 9's sibling:
compare `(col at time zone 'America/Chicago')::date`-style expressions, never bare casts.
**Origin:** the Jul 20 audit — six modules compared frames against each other; the
Minnehaha Falls Art Fair's page called the fair "already happened" on its own final day,
live on prod.

## 9. Timestamp params cross the driver as timestamptz — cast ::text first
Any SQL that interprets a *parameterized* ISO-shaped string as a Chicago wall time must cast
`::text` before `::timestamp at time zone 'America/Chicago'`. postgres.js infers timestamptz
for ISO-looking string params, so without the text cast the value is treated as UTC first and
the expression silently adds 5–6 hours — while the identical expression with a **literal**
works correctly, which is why hand-pasted SQL (COLLAPSE-1.1) never showed the bug.
**Origin:** the 2026-07-20 verify pass — three `multi_day_end` writes read back one day late
and a start-time fix landed at 10 PM instead of 5 PM; probed and confirmed against prod
(literal round-trip correct, param round-trip +5h). Admin event edits carried the same latent
bug. Reads (`at time zone` in SELECT) are unaffected.

## 8. Verify the artifact, not the intention

> **Scope note (July 2026):** the literal archive-parity check is obsolete now that deliverables are commits rather than zips. The principle generalizes: after changes, confirm `git status` / `git diff --stat` shows exactly what you believe you changed, and that tests ran against the tree you edited.

A rate-limit interruption mid-`zip` produces a structurally valid but PARTIAL archive — and a grep that "verifies" it can pass on what it finds while missing what it doesn't. **Origin:** the 3.1 zip shipped without docs/INDEXING.md; the operator caught it, not the build. The rule: after packaging, compare COUNTS — files in tree vs entries in archive — and re-zip on any mismatch:
```
T=$(find . -type f ! -path "./node_modules/*" ! -path "./.next/*" ! -path "./.git/*" | wc -l)
Z=$(unzip -l /mnt/user-data/outputs/citypulse-mn.zip | grep -cE "^\s+[0-9]+\s+[0-9-]+ [0-9:]+   .+[^/]$")
echo "tree=$T zip=$Z"; [ "$T" = "$Z" ] && echo PARITY || echo "MISMATCH - re-zip"
```
