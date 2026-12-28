# Ops digest

Roadmap 2.1 — the cockpit, delivered. One email to the operator after the weekly pipeline run (and on demand), reading every instrument the site has: pipeline health, coverage floors, the verify pass, engagement with week-over-week deltas, trending, subscribers.

## The resilience contract IS the design

Every section is gathered independently in `scripts/send-ops-digest.ts`; a failed source renders "section unavailable: <reason>" — which itself counts as an alert — and the email still sends. A cockpit that dies when an instrument fails is a smoke detector wired to the stove's fuse. The one thing that fails LOUDLY is the send itself (exit 1, per the 5.4 lesson: infra failures are reported, not swallowed).

## Sections that exist because an instrument died quietly

Three sections judge whether another instrument is still alive, rather than
reporting its output. Each was added after that instrument's silence read as
good news:

- **Verification** — a dying verify pass used to read as a quiet week twice
  over: `verified7` falls to zero, and with nothing checking anything the flag
  queue stops growing, so Queue calms down too.
- **Source check** (27 Oct 2026) — `check-sources` was dead for four weeks
  behind a broken step in front of it, and the only evidence was
  `source_checked_at` going stale in a column nothing read. The workflow
  conclusion *was* failure and the `/admin/ops` Actions tile *was* red, for four
  Mondays, and neither produced action. So this verdict goes in the **email**,
  which is the surface that gets opened; `/admin/ops` carries the same verdict
  as a tile from the same judge (`judgeSourceSweep`) and the same query
  (`getSourceSweepHealth`), so the page and the email cannot disagree. It asks
  whether the sweep has run since it was last DUE rather than how long ago it
  ran, because this email is composed minutes after the workflow it watches —
  judged on elapsed time the first dead Monday reads green.

- **PC runner** (7 Dec 2026, retro A7) — verify and research moved to
  scheduled tasks on Taren's PC in November, where a skipped run leaves no red
  tile anywhere. Thanksgiving's Thursday verify never ran and nothing noticed.
  `judgeRunner` alerts when the newest `verified_at` is 5+ days old (healthy
  maximum is Thursday→Monday, 4) or the newest research run started 8+ days
  ago. Local research runs now record the queue's `generatedAt` as their
  start, so their duration is real rather than "0s".

The Engagement section leads with **ticket clicks** (crawlers don't make them)
and adds **event-page arrivals from our email** (retro A1).

The rule both follow is the vendor tiles' rule: **"we could not tell" is never
green.** A failed read, a null measurement and an `unknown` verdict all alert.

## Pieces

- `lib/ops-digest.ts` — pure: `composeOpsDigest(inputs, now)` → subject/html/text. Subject: `✅ all green` or `⚠️ N alerts`, Chicago-dated. Golden-tested (14): healthy week, failed run, the kill signature (`finished_at` null), coverage breaches, WoW math including first-run and divide-by-zero, unavailable sections, all-sections-down, dark-trending-is-not-an-alarm.
- `ops_digest_runs(id, sent_at, totals jsonb)` — the WoW baseline, written only on real sends so deltas always compare against what was actually reported. Dry runs leave no trace. **A baseline row must also be at least `BASELINE_MIN_AGE_HOURS` (72h) old**: the Monday job writes its row at ~09:01, so until 3 Nov 2026 every later read that day — a dry run, a second Actions run, or any load of `/admin/ops` — compared today against this morning and printed `±0%` over a week that had halved. `pickBaseline()` in `lib/ops-digest.ts` is the one definition of that rule, and all three baseline reads come through it (`DEPLOY-WOW-BASELINE-AGE-GUARD.md`). A falling number also now **raises a flag**: `declineReason()` escalates a one-week cliff (-80%), four consecutive down weeks, or — for the sitemap and GSC impressions only — a cumulative -25% over 8 weeks. Every threshold was calibrated against the stored series, and the calibration is pinned by tests against the real numbers (`DEPLOY-DECLINE-ALERTS.md`).
- `lib/actions-health.ts` — the **Jobs** section: each watched workflow’s own run conclusion, read from the Actions API. The one instrument a failing STEP cannot fake — Oct 5/12/19/26 the research workflow went red while `pipeline_runs.ok` said true and the source check sat at 0 pages for three weeks. Watches the four SCHEDULED workflows only. **No token (Vercel) = a quiet “not reported here”; a configured read that times out ALERTS** — the two states are deliberately different (`DEPLOY-JOBS-SECTION.md`).
- `.github/workflows/ops-digest.yml` — `workflow_run` on "Weekly Event Research" **completed** (success OR failure — the cockpit reports especially when the news is bad) + manual dispatch with dry-run.
- `npm run ops-digest -- --dry-run` — compose and print without sending. The text prints on a laptop only. In GitHub Actions only the subject line is logged, because the repo and its logs are public and the email holds readers' comments and signed links.

New env: `OPS_DIGEST_TO` (GitHub Actions secret). Reuses `DATABASE_URL`, `RESEND_API_KEY`, `DIGEST_FROM`, and `REPORT_ACTION_SECRET`, which signs the one-tap buttons and must match the value in Vercel.
