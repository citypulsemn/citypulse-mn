# Deploy — A6: shrink the human queues

Retro item A6 (`docs/RETRO-DEC-2026.md`), built on 7 Dec 2026 on Taren's Q2
answer (a): within 14 days, a listing the venue contradicts comes down, with
one tap to put it back. No schema change, no new secret, no new dependency.

## What shipped, and why

**1. The hide rule** (`lib/verify-hide.ts`, called from
`scripts/verify-events.ts` after each verify pass).

A `wrong_event` verdict means the venue's own calendar shows something else in
that room that night. If the listing starts today or within the next 14 days,
the pass now sets it to `draft` (hidden, never deleted) and writes an audit
row. Further out, it stays a flag as before.

Two cases stay with a person, because the 7 Dec notes showed the rule would be
wrong there:

- **Sports.** The one sports flag was a real Gophers game that the pass read
  at the wrong time. Hiding it would remove a real game. `import-sports` reads
  the team's own schedule anyway.
- **Two contradicted listings in one room on one day.** The Hook and Ladder
  had two such pairs (10 and 11 Dec). A venue calendar can't show "something
  else" instead of both unless the pass is misreading it, and on 11 Dec one of
  the two was a private booking. These need a person.

Run against 7 Dec's data, the rule hides **5** of the 10 `wrong_event` flags:
an Uproar open mic on a wrong date, the Como Santa storytime (its source is
the 2025 page), a Nickelodeon workshop on dates the park doesn't list, a
Krampus show listed under a second title, and the Saturday Trailer Trash show
a day late. It holds back 5: the Gophers game and the four Hook listings.

**2. One tap to put it back** (`app/event-action/route.ts`).

Monday's ops email gets a section, **Hidden by the verify pass**, with a "Put
it back" button for each listing hidden in the last 7 days. The link opens a
confirm page and changes nothing, because mail scanners open every link. The
button on that page republishes the listing and stamps it checked, so the next
pass doesn't hide it again. The link is signed. It refuses any listing this
rule did not hide, so it can't publish a draft held back for another reason.

**Corrected 28 Dec 2026:** the buttons did not work as shipped. The Monday email
runs in GitHub Actions, but `ops-digest.yml` never passed a signing secret to the
job. It now passes `REPORT_ACTION_SECRET`, which must hold the same value in
GitHub, Vercel and the PC runner's `.env.local`. The hiding itself runs on the PC runner and
needs only the database.

**3. A route back for hidden drafts** (`/admin`).

The status menu has a new option, **Hidden, starting in the next 14 days**,
listing them soonest first. On 7 Dec it showed 32. From there, each one can be
published or archived with the existing buttons.

**4. Less noise in the queues.**

- **Sold out is no longer a flag.** It means the pass found the show on the
  venue's page. That was 3 of the 61.
- **Clashes no longer compare a date-only row with a timed one.** A 00:00
  start means "time unknown", not midnight.
- **Clashes no longer compare inside park systems.** Three Rivers Park
  District and the Bell Museum run several things at once, and those pairs
  were noise.
- The clash list went from 21 to 11. The rest look real: 331 Club pairs,
  Parkway's two Cyril Neville listings, and the Hook pair.

## Where the queue stands, honestly

The done-when was "flagged-and-live under 20". This change gets to about
**53** (61 open, minus 3 sold out, minus 5 hidden). It does **not** meet the
target.

Most of the rest are 28 `unproven` flags. Many are club calendars that quote
the date without a year ("Dec 8 Tue"), which the pass rightly won't take as
proof. One way through is to accept a year-less date when its weekday matches
this year's calendar. That rule touches the fabrication gate (two invented
listings have already got past it, see `docs/VERIFICATION.md`), so it's a
decision for Taren, not something to slip in here.

## Tested

- Golden tests in `lib/__tests__/verify-hide.test.ts` cover:
  - the 14-day window, both ends inclusive;
  - every other verdict is left alone;
  - a run that has already opened is left alone;
  - sports is left alone;
  - the same-room pair, including venue names that differ only in case or
    spacing;
  - the put-back link, which won't accept another listing's id, a wrong
    secret, or a report link.
- The clash and ops-email additions have their own tests in
  `contradictions.test.ts` and `ops-digest.test.ts`.
- Eight deliberate breaks each failed a test:
  - five on the first build;
  - one each on removing the sports guard, the same-room guard, and the venue
    name clean-up.
- Gate:
  - `tsc` clean.
  - 3,533 of 3,534 tests pass. The one failure is the known fresh-checkout
    line-ending test in `corrections.test.ts`, which fails the same way on
    untouched code.
  - `npm run build` clean; `npm audit` 0 vulnerabilities.
- Smoked on a local production build with live data:
  - The confirm page renders and changes nothing.
  - A bad link gets "Link expired": 400 on both opening it and pressing the
    button.
  - A real link for a listing this rule never hid gets "Not found", and the
    listing was unchanged afterwards.
  - The admin filter's query returns the 32 drafts.
- **Not smoked:** an actual hide followed by an actual put-back. Both write to
  the live database, so the first real run will be the first use. Verify steps
  2 and 3 below cover it.

## Deploy

Push to `main`. Vercel deploys the page and the admin filter. The PC runner
updates its checkout to `origin/main` before each run, so Thursday's verify
pass (10 Dec) is the first to hide.

## Verify

1. After Thursday's pass, its log has a line for each listing it hid, and
   `/admin` → **Hidden, starting in the next 14 days** lists them.
2. Monday's ops email (14 Dec) has **Hidden by the verify pass** with a
   button per listing. Tap one only if you think the listing is real. The
   confirm page should say nothing has happened yet. Press **Put it back**
   and the listing is live again.
3. The open-flag count in Monday's email is lower than 61.
4. If a hide looks wrong, the button is the fix. If several look wrong in one
   week, roll back.

## Rollback

`git revert` the commit and push. Listings already hidden stay drafts. To
republish them, use the `/admin` filter above or the Monday buttons, which
keep working until the revert deploys. Each hide is in `admin_audit` with the
action `hide:verify-wrong-event`.
