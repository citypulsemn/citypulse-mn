# The Weekly Pipeline

> **4 December 2026: no API calls from GitHub any more.** Research runs only as the `citypulse-sunday-research` scheduled task (Sunday 7pm Central). The research step is gone from `weekly-research.yml`; its free steps (sports, venue calendars, source check) and the ops digest after it still run on Mondays. Why and how: `docs/deploy-history/DEPLOY-NO-PAID-API-STEP1.md`. Older sections below describe the paid path as history.

How events get researched and written every week, fully automated. Code: [`scripts/run-pipeline.ts`](../scripts/run-pipeline.ts) (orchestrator), [`lib/agents/`](../lib/agents) (agents), [`lib/upsert.ts`](../lib/upsert.ts) (write).

## What runs it

**Primary: GitHub Actions** ([`.github/workflows/weekly-research.yml`](../.github/workflows/weekly-research.yml)).
A weekly cron (Mondays 06:00 UTC) checks out the repo, installs deps, and runs `npm run pipeline`. Why Actions for this job:
- A multi-category research run takes minutes; **serverless functions cap out at ~10–60s**, so a Vercel cron route would time out. Actions has a generous job timeout.
- Zero extra services and **no added runtime dependencies** — it just runs the same script you can run locally.
- Free for this cadence.

You can also trigger it on demand from the Actions tab (`workflow_dispatch`). A manual dispatch always runs the paid research, at about $12. Only Monday's scheduled run stands down after a local pass: see [The free path](#the-free-path-nov-2026).

**Optional: Trigger.dev** ([`examples/trigger-alternative/`](../examples/trigger-alternative)).
Graduate to this when you want durable multi-step execution, automatic retries, run-level observability, or **human-in-the-loop approval** (its v4 waitpoints can pause a run until you approve a step). It's the same logic as a scheduled task. Note: the Trigger.dev SDK brings OpenTelemetry/telemetry transitive dependencies with their own advisories; those run on Trigger.dev's infrastructure and are intentionally **not** installed in the default project, which is why this lives under `examples/`.

## The flow, step by step

```
run-pipeline.ts
  └─ for each horizon BAND due this week (near / mid / far):
       └─ for each category (music, sports, family, arts, food, weird, festival):
            1. researchCategory()   → Claude (Sonnet) + web_search → raw events (JSON)
            2. geocode()            → Mapbox: address → lat/lng  (skip if it fails)
            3. computeEventKey()    → stable dedup id
            4. normalizeTier()      → Free / $ / $$ / $$$
            5. upsertEvents()       → dedupe batch, then INSERT … ON CONFLICT DO UPDATE, status=published
       └─ markCancelled()           → events the agent flagged cancelled → status=cancelled
  └─ archivePastEvents()            → published events that have ended → archived
```

### 0. The research horizon (how far ahead, how hard)

Defined in `lib/horizon.ts`. Instead of one flat look-ahead, the pipeline researches in **bands**, so the calendar fills months out *and* the near term stays accurate:

| Band | Window | Depth | Cadence |
|---|---|---|---|
| near | next 0–30 days | deepest (8 searches) | **every week** |
| mid | 31–60 days | medium (6) | **every 2 weeks** |
| far | 61–92 days | lighter (4) | **every 3 weeks** |

The windows **slide forward every week**. The **near** band runs every week so the 0–30 day window users actually browse is always fresh; **mid** and **far** run on a stagger (Aug-2026 cost pass) because far-out listings barely change week to week. Nothing is lost: far-out events are re-found and enriched as they migrate into the nearer, more frequent bands (idempotent upserts), and a far event is 2+ months out — caught well before its date. Coverage spans the whole metro — both downtowns plus all first- and second-ring suburbs (Plymouth, Maple Grove, Champlin, Bloomington, Edina, Eden Prairie, Woodbury, Eagan, and the rest). Edit the `HORIZON` array to change ranges, depth, or cadence (`everyNWeeks`); dial any band back to `1` if a run looks thin.

### 1. Research agents (the "Sonnet executes" half)

One subagent per category (`lib/agents/research-agent.ts`). Each calls **Claude Sonnet** with the **`web_search` tool** and a category-specific prompt (`lib/agents/prompts.ts`) that lists good local sources and the exact fields to return. The agent does the searching and returns a JSON array of events. The orchestrator (`run-pipeline.ts`) is the "Opus plans" half — it fans out, normalizes, and writes.

The prompts steer each agent at the right sources. The **Unique** category (internally keyed `weird`) is the differentiator and the hardest to automate — its prompt leans on venue Instagrams and neighborhood newsletters rather than APIs.

### 2. Normalize

- **Geocode** every address to coordinates (`geocode()`); events that can't be geocoded are skipped (they can't be mapped). Geocoding is server-side only.
- **Dedup key** from normalized title + venue + start date.
- **Price tier** inferred from the price string: Free only when the text leads with free and names no other amount (`isFreeToAttend`); otherwise the lowest dollar amount buckets it. A stored column — `npm run retier` recomputes it after a rule change.

### 3. Upsert (idempotent)

`upsertEvents()` writes a batch with `ON CONFLICT (event_key) DO UPDATE`. A re-found event updates in place — **no duplicates across weekly runs**. New events land as `status = 'draft'`. Status is left untouched on update, so already-published events stay published.

### 4. Changes, cancellations, and archive

- **Changed events** are updated in place on re-find (same dedup key → the upsert refreshes time, price, description, etc.). One caveat: if an event's **date** moves, the key changes, so the new date is added and the old entry falls off on its own when that original date passes.
- **Cancellations**: when an agent confirms a previously-listed event was called off, it returns it with `"cancelled": true`. The pipeline flips the matching row to `status = 'cancelled'` (via `markCancelled`), which removes it from the site even if it was published.
- `archivePastEvents()` moves ended `published` events to `archived`. History is kept; nothing is hard-deleted.

## Publishing (auto-publish, opt-out hide)

New events go live **automatically** — the pipeline writes them as `published`, set by the single policy constant `NEW_EVENT_STATUS` in `lib/pipeline-config.ts`. There's no pre-review step.

To pull an event from the site, move it to **`draft`** (Supabase Table Editor, or the snippets in `db/moderate-events.sql`). Because status is **sticky on update**, that's durable: the weekly pipeline never republishes an event you've hidden — the on-conflict UPDATE leaves your status alone. Set it back to `published` any time to restore it.

If you ever want the old review gate (nothing goes live until you approve it), flip `NEW_EVENT_STATUS` to `"draft"` — one line, and new events arrive hidden for you to publish by hand.

## Tuning

- **Horizon (how far ahead / how deep / how often):** edit the `HORIZON` bands in `lib/horizon.ts`. Widen `far` to fill more of the calendar; raise a band's `everyNWeeks` to run it less often and save cost.
- **Cadence of the whole run:** the cron in the workflow (default weekly).
- **Model:** set in `lib/agents/research-agent.ts` (default `claude-sonnet-4-6`).
- **Search breadth:** each band's `maxSearchUses` (passed through to the web_search tool).
- **Resilience:** a single category failing is logged and skipped; the run continues.

## Cost & observability

- Cost per run ≈ (7 categories × bands due that week) Claude calls incl. web search, + the near-band venue sweeps (~10), + geocoding. With the staggered cadence the generic calls average **~13/week** (7 near + 7/2 mid + 7/3 far) instead of 21 — a run is `near` only (7), `near+mid` (14), `near+far` (14), or all three (21) depending on the week, on a 6-week cycle. Raise a band's `everyNWeeks` or trim `maxSearchUses` in `lib/horizon.ts` (and `VENUE_SWEEP_SEARCHES` in `lib/pipeline-config.ts`) to trade freshness for cost; lower them to spend more.
- GitHub Actions gives you per-run logs (now grouped by band). Trigger.dev adds step-level observability and retries if you adopt it.

## Run it locally

```bash
# .env.local must have DATABASE_URL, ANTHROPIC_API_KEY, and a Mapbox token
npm run pipeline
```

That bills the API, at about $12 a run.

## The free path (Nov 2026)

The research itself can be done in a scheduled Claude Code session, on the subscription. The script keeps every gate after it:

```bash
npm run pipeline -- --emit-queue=<dir>/queue.json   # no model call, nothing written
# ... the session answers each task in <dir>/<id>.md ...
npm run pipeline -- --from=<dir> --dry-run          # reads only, writes nothing
npm run pipeline -- --from=<dir>                    # applies
```

A scheduled task does this on Sundays at 7pm Central on Taren's PC. `lib/research-queue.ts` builds the tasks from the paid agents' own prompts, plus rules for a session's tools. `--from` then runs the answers through the same normalise, classify, geocode and upsert path, and writes a normal `pipeline_runs` row at $0.

**The gate.** Monday's scheduled run passes `--skip-if-researched-recently=24`. It stands down only for a pass that answered at least 80% of its tasks and wrote at least 100 listings, recorded as a `research_pass` row in `admin_audit`. Only the paid research step stands down: the importers, the source check and the ops digest still run. A smaller pass is printed and ignored, and an unreadable database runs the paid step. A manual dispatch always runs it.

**A wrong flag is refused.** `lib/cli-flags.ts` refuses a swallowed, valueless or misspelled flag, and `--dry-run` without `--from` is refused, because the paid run has no dry run. One form still reaches the paid run: a misspelled flag with no bare `--`, such as `npm run pipeline --form=x`, because npm swallows it and the name cannot be known.

**A thin answer cannot damage a row.** A session often reads pages that print no address, time or price. A blank address, "See listing", a blank ticket link or image, shorter prose, or a date with no time never overwrites what the row knows. A blank address is filled from the room's other listings, and a room already on the calendar reuses its pin. A real `--from` first tests Mapbox with a live lookup, and refuses to apply if it fails.

**The trade, measured on 6 Nov 2026.** Two rehearsals took about 12 minutes, 11% of a five-hour window and 1–2% of the weekly limit. Run through the real pipeline on a shadow copy of the database, the second wrote 283 listings, 151 of them new and published, against 22–117 new from the last four paid runs. A blind audit of the first rehearsal found 0 of 18 wrong, against 2 of 18 from paid runs. It reads venue calendars directly, so it is strongest on music rooms. Its weak spots are sites that refuse its fetches, including the Guthrie, Orchestra Hall, the Fillmore and the library systems, and pages that print no time, such as The Cedar's calendar. A listing with no time reads as all-day. Those rooms depend on research, so watch their future listings for thinning.

See [`deploy-history/DEPLOY-LOCAL-RESEARCH.md`](deploy-history/DEPLOY-LOCAL-RESEARCH.md).

## Classification (roadmap 4.1)

The category an event ends up with is **not** the category of the agent that found it. After research and geocoding, every event runs through `lib/classify.ts`, which decides the category from the event's own title/venue/description. The pipeline logs each correction and reports a `reclassified` count. See `docs/CLASSIFICATION.md`.

## Venue-anchored sweeps (roadmap 4.2)

For fragmented categories (music, family), the near-band run also shards `lib/venues.ts` across sub-agents that walk named venue calendars directly — a generic search budget can't cover a city's club calendars. Sweeps are additive to the generic agent; dedup on `event_key` collapses overlap. See `docs/VENUES.md`.

## Multi-day collapse (roadmap 4.4)

Each run ends by folding consecutive-day runs into one spanning event and merging same-day duplicates the geo rule misses. Weekly series are never collapsed. See `docs/MULTIDAY.md`.

## Freshness verification (roadmap 4.5)

The verify pass re-checks the next 7 days of events against their sources, twice a week: `verify-events` on Monday at 20:00 UTC (hours after this pipeline, so it reads what the agents just wrote, and standing down if a supervised pass already did), and again as a step inside `weekly-digest` immediately before Thursday's email. Cancellations with evidence are applied automatically (audited); everything else is flagged, never auto-edited. See `docs/VERIFICATION.md`.

## Time integrity (roadmap 4.6)

Agent times are normalized before storage (`lib/time-integrity.ts`): zone suffixes stripped as noise, the wall-clock face kept, the DST-correct Chicago offset attached, date-only inputs marked `all_day`. Improbable starts (before 7 AM) are flagged in the run log. See `docs/TIME.md`.
