# No paid API, step 2: reels are answered on the subscription

Shipped 4 December 2026. Step 2 of 3 (step 1 was GitHub and the inbox, in
`DEPLOY-NO-PAID-API-STEP1.md`; step 3 is the hand-run tools and removing the keys).

## Why

Reels were the last scheduled job calling the Anthropic API. Every Monday and
Friday at 6:30am, Windows Task Scheduler ran `npm run reels`, which made four
kinds of paid call:

- the brand screen on the five finalists,
- a web-search top-up when a pool ran short (weird nearly always does),
- the copywriter,
- a vision check on each b-roll line's Pexels thumbnails.

Taren's call (4 Dec): nothing scheduled calls the API.

## What shipped

**The answer box**, `lib/reels/answer-box.ts`. Each of the four questions is
written to `DIR/asks/<key>.json`. The key is a hash of the question, so an
answer can only ever be read back against the exact question it answers. The run
then exits **3** and builds nothing. The `citypulse-reels` scheduled task answers
every open ask with subagents, saving each answer to `DIR/answers/<key>.md`, then
runs the same command again. A rerun asks the same questions in the same words,
finds the answers, and gets further. When nothing is left to ask, it builds
exactly as before.

- `npm run reels -- --answers=DIR` is the only real run. A plain
  `npm run reels` now refuses (`--smoke` still works with no key).
- Nothing under `lib/reels` or `scripts/reels` imports the SDK any more, and
  `lib/__tests__/no-paid-api.test.ts` fails the suite if one does.

## Design decisions

- **Two passes.** Pass 1 asks every question for every reel. Pass 2 downloads
  clips, picks audio and runs ffmpeg, and starts only when nothing is waiting.
  A round with open questions downloads nothing and **saves no history**. That
  keeps every round's choices identical, so the answers stay valid.
- **Picture questions are accepted provisionally while they wait.** Without
  that, the 7 b-roll lines would ask one per round. With it, one round asks all
  of them. A line whose real answer rejects everything asks about its next term
  in the following round.
- **Pexels searches are cached in the answer folder.** Each round sees the same
  candidates, and the free tier's 200 searches an hour are not spent again.
- **A waiting answer is never "the screen is down".** The old code shipped on
  patterns alone when the brand screen failed, and accepted b-roll unscreened
  when the vision check failed. Both still happen for a broken answer, but a
  waiting one now stops the reel instead. Tests pin both cases.
- **Top-up searches can't be proven any more.** The paid path refused a reply
  that used zero web searches. A saved answer can't show its searches, so the
  task tells the subagent to search and fetch, and `parseTopUpEvents` still drops
  any row without a source URL. This is weaker than before.

## Also fixed: a Free nobody saw

In that smoke the top-up subagent marked both markets `priceTier: "Free"` while
its own price field said "No admission price listed". `coerceTier` trusted any
valid tier, though its comment says only the price text earns Free. Now a Free
that the price text does not back becomes `$$`, the same mid-tier a bad tier
gets. This holds whoever answers, paid model or subagent. Tested and mutation-checked.

## Gate

- `npx tsc --noEmit` clean.
- `npm test`: 3,487 tests in 158 files. All pass except the known
  fresh-checkout line-ending failure in `corrections.test.ts`, which this change
  does not touch.
- `npm run build` clean.
- `npm audit`: 0 vulnerabilities.
- Mutation-tested. Removing any of the three "waiting" guards turns the tests red.
- **Smoked end to end against the live database, with subagents answering:**
  - Friday 5–6 Dec regular reel, into a scratch folder: 5 rounds (screen, copy,
    7 picture asks, 2 follow-up picture asks, then the build), 33.1s mp4.
  - The frames were checked by eye: correct card, in-season b-roll.
  - Weird reel, same weekend: 0 weird events in the database, so the run asked
    for a web top-up. The subagent searched, found 2 events it could verify (both
    on one Racket roundup) and returned only those. The run skipped the reel with
    "only 2/5 events after top-up — reel not built", which is the honest outcome.

## Deploy

1. Push to `main`. Nothing on Vercel changes.
2. Disable the two Windows tasks that ran the old command (the publish tasks
   stay):

   ```powershell
   schtasks /Change /TN "CityPulse Reels Monday" /DISABLE
   ```

   ```powershell
   schtasks /Change /TN "CityPulse Reels Friday" /DISABLE
   ```

3. Create the `citypulse-reels` scheduled task (Mon and Fri 6:30am) from the
   runner checkout, with answers in `Documents\CityPulseMN\Reels\answers\<date>`.

## Verify

- [ ] The first Monday or Friday `citypulse-reels` run ends with "done — 3/3
      reels built" (or a short weird reel skipped with its reason) before 8:30.
- [ ] The 8:30 publish posts the regular reel as before.
- [ ] Console › Cost shows no usage on reels days.

## Rollback

`git revert` the commit, then re-enable the two Windows tasks and disable
`citypulse-reels`. The old path needs `ANTHROPIC_API_KEY` in the main
checkout's `.env.local` and bills the card again.
