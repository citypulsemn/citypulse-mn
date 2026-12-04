# No paid API, step 3: nothing left can call it, and the keys are gone

Shipped 4 December 2026. Step 3 of 3. Step 1 (GitHub and the inbox) and step 2
(reels) are in `DEPLOY-NO-PAID-API-STEP1.md` and `DEPLOY-NO-PAID-API-STEP2.md`.

## Why

After steps 1 and 2 nothing *scheduled* called the API, but the code still could:

- `npm run verify` and `npm run pipeline` with no flags ran their old paid pass.
- Three hand-run tools always called it.
- The key sat in the main checkout's `.env.local` and in GitHub's secrets.

One mistyped command could still reach the card. Taren's call (4 Dec): nothing
calls the API.

## What shipped

| Before | Now |
|---|---|
| `npm run verify` (no flags) ran the paid pass; `--skip-if-verified-recently` and `--budget-mins` served it | **Refuses** (exit 2). Only `--emit-queue` / `--from` remain, which the Monday and Thursday tasks already use. |
| `npm run pipeline` (no flags) ran paid research; `--skip-if-researched-recently` served it | **Refuses** (exit 2). Only `--emit-queue` / `--from` remain, as the Sunday task uses. |
| `scripts/restore-drafted.ts` made one paid call per batch | `--emit=DIR` writes the batches and prompts. A session answers into `DIR/batch-N.md`, then `--answers=DIR [--apply]` applies. The decisions are still `lib/restore-check.ts`. |
| `scripts/research-places.ts` made one paid call | `--emit=FILE` writes the question; `--answer=FILE` reads the answer and writes the draft block. |
| `scripts/resweep-verified.ts`: a one-off from 5 Sep 2026 to clear stamps made under an old prompt | **Deleted.** Its job finished in September; the current verify prompt is the one it re-asked with. It is in git history. |
| `examples/trigger-alternative/`: an unused Trigger.dev version of the paid pipeline | **Deleted**, along with its doc mentions. |
| `lib/agents/research-agent.ts` held the four paid calls | Only `AgentEvent` and `parseAgentEvents` remain. |
| `@anthropic-ai/sdk` installed | **Uninstalled.** |

The setup docs (`.env.example`, `README.md`, `SETUP.md`, `ARCHITECTURE.md`,
`CONNECTORS-AND-TOOLS.md`, `PIPELINE.md`) no longer tell anyone to add the key.

**The guard** (`lib/__tests__/no-paid-api.test.ts`) now walks every source file in
`app`, `components`, `lib` and `scripts`. The suite fails if any of these happens:

- a source file imports the SDK or reads `ANTHROPIC_API_KEY`,
- the SDK comes back into `package.json`,
- verify or the pipeline loses its refusal.

## Design decisions

- **Retire rather than convert `resweep-verified`.** It was built for one sweep
  of stamps from before 5 Sep 2026. Converting it would keep a tool with no job.
- **The stand-down floors stay in `lib/`.** `STAND_DOWN_MIN_DECIDED` (80) and
  `RESEARCH_MIN_UPSERTED` (100) now only feed the reports, which say when a
  week came in short. Their CLI gates went with the paid passes.
- **The spend ledger stays.** `model_spend` and `recordRunSpend` now record
  nothing, because a run with no calls writes no row. An empty ledger is the
  evidence that this worked.

## Gate

- `npx tsc --noEmit` clean.
- `npm test`: 3,491 tests in 158 files. All pass except the known
  fresh-checkout line-ending failure in `corrections.test.ts`. One old test
  pinned the paid ordering in `run-pipeline.ts`; it now pins the refusal instead.
- `npm run build` clean.
- `npm audit`: 0 vulnerabilities.
- Smoked against the live database:
  - verify and pipeline: bare (refused, exit 2), and `--emit-queue` (16 events,
    31 tasks).
  - restore-drafted: bare (refused), `--emit`, and `--answers` dry run.
    **There are 0 drafted rows today**, so the answers path has only run on an
    empty queue.
  - research-places: `--emit` wrote the question. `--answer` with a test file
    turned the sourced row into a draft and dropped the unsourced one.

## Deploy

1. Push to `main`. Nothing visible on Vercel changes.
2. The runner checkout picks up the new lockfile and re-runs `npm ci` at the
   start of the next scheduled task.
3. Remove the key (done by Claude, 4 Dec, at Taren's request):
   - delete the `ANTHROPIC_API_KEY` line from the main checkout's `.env.local`,
   - delete the GitHub repository secret `ANTHROPIC_API_KEY`.
4. For Taren, in the Console (claude.com/platform):
   - revoke the key itself under API Keys, so no copy anywhere still works,
   - turn auto-reload off under Billing.

## Verify

- [ ] `npm run verify` and `npm run pipeline` with no flags print the refusal and exit 2.
- [ ] GitHub › Settings › Secrets has no `ANTHROPIC_API_KEY`.
- [ ] Console › Cost shows no usage from 5 Dec on.
- [ ] Sunday's research, Monday's verify and Monday's reels finish as before.

## Rollback

`git revert` the commit, then re-add the key to `.env.local` and to GitHub. That
restores the paid paths. It also restores the risk to the card.
