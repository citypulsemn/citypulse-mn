# No paid API, step 1: GitHub stops calling the API, the inbox moves to the PC

Shipped 4 December 2026. Step 1 of 3 (step 2 is reels, step 3 is the hand-run
tools and removing the keys).

## Why

The Console's Billing page, read 4 Dec 2026 with Taren signed in:

- **Auto-reload was on**: "topped up to $15 when your balance falls below $5".
- The card was charged about $10 on **Nov 19, Nov 26, Dec 1 and Dec 4**, the same
  days GitHub ran the paid verify pass. It ran because the local pass on Taren's
  PC confirmed fewer than the floor of 80: 64 on Nov 19, 71 on Nov 30 and 58 on
  Dec 3. For Nov 26 the database records no local pass at all.
- The $100 Max API credit dated Nov 6 reads **Expired**, and no December credit
  is listed.
- The last 30 days cost $59.06, all `claude-sonnet-4-6`. That matches the site's
  own `model_spend` ledger, so nothing unknown is spending.

Taren's call: every check runs as a scheduled task on the Claude subscription, and
none of them calls the API.

## What shipped

| Before | Now |
|---|---|
| `verify-events.yml`: a paid Monday pass whenever the 11am local one confirmed under 80 | **Deleted.** The Monday task is the only Monday pass. |
| `weekly-digest.yml`: a paid pass before the Thursday email, same rule | **Step removed.** The free venue-calendar step stays. The 8am Thursday task is the only pre-send check. |
| `weekly-research.yml`: a paid research run whenever Sunday's local one came in short | **Step removed.** Sports, venue calendars, the source check and the ops digest still run every Monday. |
| `check-reports.yml`: a paid inbox check every half hour, plus a dispatch from the report and submit forms | **Deleted, dispatch removed.** The `citypulse-inbox` scheduled task checks every two hours, 8am–10pm Central. |
| `scripts/check-inbox.ts` called the model | **No model call.** `--emit=DIR` writes the prompts, `--from=DIR` saves the answers and emails. The bare command only says what's waiting. |

Deleted code: `lib/check-dispatch.ts` and its test, and `checkReportedListings`
and `checkSubmissions` in `lib/agents/research-agent.ts`. The prompts and parsers
they used (`lib/report-check.ts`, `lib/submission-check.ts`) are unchanged, so a
report gets the same questions answered the same way.

New: `inboxLagWarning` in `lib/report-check.ts`, which replaces the dispatch-token
warning. It flags a report that waited more than 12 hours, longer than the
overnight gap. That means runs were missed: the PC was off, the task was
disabled, or the usage limit was hit.

New guard, `lib/__tests__/no-paid-api.test.ts`:

- No workflow may contain `secrets.ANTHROPIC_API_KEY`.
- No workflow may run a script whose default path calls the model.
- `check-inbox` may not import anything that can reach the API.

## Design decisions

- **A short week stays short.** Without the paid top-up, a local pass under 80
  means that week's listings, and that Thursday's email, are less checked. It
  was Taren's decision to accept this rather than pay.
- **The inbox waits longer.** A report used to be checked about a minute after it
  arrived. Now it waits up to two hours by day and until 8am overnight, and only
  while the PC is on. The form still says "usually within a day", which stays
  true.
- **`--from` only saves answers for the items `--emit` sent out.** A report that
  arrives mid-run waits for the next run, instead of being stamped "no verdict"
  against answers that never saw it.
- **The scheduled tasks run from their own checkout**,
  `C:\Users\mccul\Documents\CityPulseMN\runner`, reset to `origin/main` at the
  start of every run.
  - The main folder was 10 commits behind and holds other sessions' unsaved work,
    so tasks there ran stale code.
  - The runner's `.env.local` is a copy **without `ANTHROPIC_API_KEY`**, so a
    task cannot bill the API even if it runs the wrong command.

## Gate

- `npx tsc --noEmit` clean.
- `npm test`: 3,474 tests in 157 files.
  - All pass except `corrections.test.ts > the edit path sets the lock`, the
    known fresh-Windows-checkout line-ending failure. It passes in the main
    checkout and this change does not touch it.
- `npm run build` clean.
- `npm audit`: 0 vulnerabilities.
- Mutation-tested. Each of these turned the new tests red:
  - Adding the key back to `weekly-digest.yml`.
  - Dropping the queue filter in `--from`.
  - Moving the lag threshold by one minute.
- Smoked against the live database: bare, `--emit`, `--from --dry-run`, and both
  flags together (refused). The inbox was empty, so **the save-and-email path has
  not yet run on a real item**. The first real report is that test.

## Deploy

1. Push to `main`. Vercel redeploys the forms without the dispatch, and GitHub
   picks up the edited workflows. No schema change.
2. Create the runner checkout (done by Claude on 4 Dec):
   - `git worktree add --detach C:\Users\mccul\Documents\CityPulseMN\runner origin/main`
   - `npm ci` inside it.
   - Copy `.env.local` without the `ANTHROPIC_API_KEY` line.
3. Create the `citypulse-inbox` scheduled task, every two hours from 8am to 10pm.
   Point the Sunday, Monday and Thursday tasks at the runner and remove their
   "the paid pass covers it" lines.
4. Optional for Taren: delete `GH_DISPATCH_TOKEN` from Vercel, since it has no job
   now. The GitHub `ANTHROPIC_API_KEY` secret is no longer read by anything; it is
   removed in step 3.

## Verify

- [ ] GitHub › Actions shows no "Verify Upcoming Events" or "Inbox" workflows.
- [ ] Monday's "Weekly Event Research" run has no research step and finishes green.
- [ ] Thursday's "Weekly Email Digest" run has no verify step and sends.
- [ ] Console › Cost shows no new usage on days the GitHub jobs run.
- [ ] The first `citypulse-inbox` run lists 0 or more items and ends cleanly.
- [ ] The first real report produces one email with a verdict.

## Rollback

`git revert` the commit. That restores both workflows, the paid steps and the
dispatch. The paid paths only work again if the `ANTHROPIC_API_KEY` secret still
exists in GitHub. Disable the `citypulse-inbox` task so two checkers don't both
email.
