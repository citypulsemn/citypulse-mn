# Retro — December 2026: who comes, what they do, what it costs

*7 December 2026. Taren asked for what's working and deserves more effort,
what isn't, a roadmap built from it, and the calls that need direction pulled
out. Covers September to now. Every figure below was measured on 7 Dec; the
"Re-measuring" section at the end says how.*

## Where the numbers come from

Each source sees a different slice. Two of them mislead when read alone, and
both did while this was being written (sections 1 and 2).

| Source | Sees | Can't see |
|---|---|---|
| Vercel Web Analytics | every page, visitors, country, device | which listing; email clicks (paid add-on) |
| Search Console (`gsc-report.yml`) | Google impressions and clicks per page | other engines; what happens after the click |
| `event_stats`, `referrer_stats` | views, ticket clicks, saves per listing | every page that isn't an event page; a crawler that runs JavaScript |
| `subscribers`, `digest_sends` | sign-ups by page, every send | whether anyone opens or clicks the email |

"Visitors" below means Vercel's **US** count. Vercel counts a person once per
day, so 90 days of visitors is nearer "visits" than "people".

## The short version

- **The audience is real, comes from search, and is on a phone.** 12,198 US
  visitors in 90 days, about two-thirds from search engines, 64% on mobile.
  The last 30 days were 2,478 (−38% on the 30 before, which held the fall
  festival peak). The last 7 were 774 (+31% on the week before).
- **People come here to find a thing and go.** 2,300 of the 12,198 clicked
  through to tickets. Save, share, search, calendar, "Been there" and the
  filters were each used by fewer than 60 people in 90 days.
- **Day pages are the new front door.** Google clicks to `/day/…` went from 88
  to 377 per 28 days while clicks to event pages fell from 1,060 to 280. Day
  pages now earn more search clicks than any other page type.
- **Readers want food, festivals and the odd stuff. We mostly list concerts.**
  Per listing, Food & Drink and Unique each drew about seven times the ticket
  clicks of music, Food even without Restaurant Week. Music is 53% of what is
  listed now. Unique has no upcoming listings at all; Food & Drink has nine.
- **The email holds its readers, and nobody knows if they click.** 58
  subscribers, one unsubscribe ever, a send every week since 17 Sep. Clicks
  from it are unmeasured, and every send has gone without the postal address
  CAN-SPAM asks for.
- **The machine costs nothing now and mostly runs on schedule, but its human
  queues are growing.** $0 of API since 4 Dec, and each Sunday's research brings in
  247–375 listings. Meanwhile listings flagged as wrong but still live went
  33 → 61 in five weeks.
- **The engineering went to correctness, not audience.** November: 52 fixes
  and 8 features. About half of the fixes were multi-day runs, merges and
  duplicates.

---

## 1. Viewership

### Who comes

| Window, US only | Visitors | Change |
|---|---|---|
| 90 days to 7 Dec | 12,198 | +233% on the 90 before |
| 30 days to 7 Dec | 2,478 | −38% on the 30 before |
| 7 days to 7 Dec | 774 | +31% on the 7 before |

- **Phones:** 64% mobile, 48% iOS.
- **A third of Vercel's "visitors" are not readers.** 18,442 in total against
  12,198 in the US. Singapore (17%), China (8%) and Hong Kong (3%) make up
  most of the rest. The tell is `/report`: 1,900 visitors, nearly all from
  outside the US, to a form that has received 12 reports, ever.

### Where they land (US visitors)

| Page type | 90 days | Last 30 |
|---|---|---|
| Event pages | 8,700 | 1,300 |
| Day pages | 2,400 | 1,100 |
| /this-weekend | 903 | 147 |
| Homepage | 868 | 210 |
| Places pages | 525 | 186 |
| Venue pages | 337 | 92 |
| /this-week | 269 | 71 |

Day pages went from a quarter of event-page traffic to nearly equal.

### How they arrive (US, 90 days)

Google 5,200 · DuckDuckGo 1,300 · Bing 1,100 · Yahoo 476 · **Nextdoor 99** ·
Ecosia 79 · **ChatGPT 56**. Instagram doesn't make Vercel's list; our own
counter has 7 Instagram arrivals ever, none since 17 Oct. Nextdoor's came
almost all in the three weeks Taren posted, 20–30 readers a post, in
September and early October. A site
called woohootown.com began sending readers on 28 Nov (14 in 30 days).

### The trend, from our own counters

Ticket clicks are the cleanest reader signal we store: a crawler doesn't
press "Get tickets".

| 4 weeks from | Ticket clicks | Event-page views, crawler days removed |
|---|---|---|
| 31 Aug | 1,151 | 6,201 |
| 28 Sep | 1,489 | 4,920 |
| 26 Oct | 436 | 1,945 |
| 23 Nov (2 wks) | 340 | 1,289 |

October's 1,489 includes 565 clicks on one listing, Fall Restaurant Week.
The views column drops whole crawler days, so a week holding one is slightly
undercounted.

### Finding: a crawler is inflating "views"

On ten days since 30 Sep (30 Sep · 23 & 26 Oct · 11, 17 & 18 Nov · 3, 4, 5 &
7 Dec) something opened between 100 and 660 event pages about once each,
with no referrer, while the day's ticket clicks stayed where they were. By
8 a.m. today it had made 361 views across 359 listings, all "direct", with 0
ticket clicks. It runs JavaScript, so it fires the view beacon that was built to
ignore crawlers (`components/StatBeacon.tsx`).

This morning's ops-digest dry run printed **views 2,419 (+240% WoW)**. On 3–5
and 7 Dec "direct" arrivals ran 314–640 a day against a usual 30–100, so
well over half of that figure is this crawler.

---

## 2. Search: what happened after Halloween

Search Console, 28 days each (the 30 Oct and 7 Dec runs):

| Page type | Clicks to ~28 Oct | Clicks to ~4 Dec |
|---|---|---|
| Event pages | 1,060 | 280 |
| **Day pages** | **88** | **377** |
| Places | 23 | 20 |
| Venue pages | 5 | 16 |
| Homepage | 9 | 12 |
| Everything else | 11 | 6 |
| **Total** | **1,196** | **711** |

Impressions fell 75,951 → 46,311 (−39%); clicks −41%.

- **The October peak was mostly people looking up one haunted attraction by
  name.** "Scream Town" and its spellings were 12,118 impressions. We ranked
  #1 and got 26 clicks (0.2%), because someone typing a name wants the
  official site. Valley Scare and The Abandoned Hayride were the same shape.
  Those impressions were never going to be readers.
- **The searches that click are "what's on" questions.** "things to do in
  minneapolis this weekend" (16 clicks at #3), "events in minneapolis this
  weekend" (13), "minneapolis events this weekend" (8), and
  "chanhassen dinner theater" (29 at #1). Day pages answer that question:
  `/day/2026-12-12` alone took 65 clicks at a 7% click rate in the last 28
  days, `/day/2026-12-11` 55 at 10%.
- **Event pages rank around #9 for named events** (Mia's Paris Couture, Black
  Nativity, the Mall of America Santa) and get almost nothing there: the
  organiser's own page wins. An event page earns search clicks mainly when
  it ranks in the top three.
- **The Armory venue page** drew 5,449 impressions at #8 and 12 clicks. People
  searching for the Armory want the Armory.

**Our referrer counter told a different story, and it was wrong.** It only
sees arrivals on event pages, so it showed Google falling 90% (1,036 → 52–135
a week). Across the site the fall is 41%, and the traffic moved to day pages,
then into events as "internal" arrivals, which rose from about 300 a week in
September to 435 last week.

---

## 3. Interactions

US, 90 days, from the actions Vercel tracks:

| Action | People | Times |
|---|---|---|
| Ticket click | 2,300 | 3,100 |
| Official-site click (no ticket link) | 93 | 99 |
| Open an event from the homepage list | 72 | 163 |
| Share | 58 | 63 |
| Save | 38 | 69 |
| Homepage date range (Today, Weekend…) | 36 | 46 |
| Homepage category chip | 25 | 129 |
| Add to calendar | 23 | 33 |
| Search | 21 | 245 |
| "Been there" on Places | 7 | 11 |
| Set default view | 2 | 2 |
| Price filter | 0 | 0 |

Our own records agree:

- **Saves:** 83 ever, from 58 browsers; 47 of those saved exactly one thing.
- **Calendar feeds:** 18 subscribe clicks ever.
- **Submissions:** 9 ever (7 published). **Reader reports:** 12 ever.
- **The personalised email** (your saved events in your Thursday email) has
  gone to nobody since August.

**Reading it:** the product is "find something, go get tickets", and one in
five visitors does exactly that. Everything built around that click is used
by a handful of people.

---

## 4. What readers want, against what we list

Last 90 days, crawler days removed. "Listings" counts rows that started in
the window; "upcoming" counts the 606 published listings that haven't ended.

| Category | Ticket clicks per listing | Listings, 90 days | Upcoming now |
|---|---|---|---|
| Food & Drink | 4.2 (1.8 without Restaurant Week) | 217 | **9** |
| Unique | 1.9 | 89 | **0** |
| Festival | 1.2 | 297 | **12** |
| Arts | 0.8 | 615 | 94 |
| Family | 0.6 | 683 | 96 |
| Sports | 0.3 | 223 | 73 |
| Music | 0.3 | 1,057 | **322** |

Views per listing say the same: Food 14.6, Festival 7.9, Unique 6.6, Music 1.6.

- **The best single listings were seasonal and mostly food:** Fall Restaurant
  Week (569 ticket clicks, more than all music combined), the Black Lagoon
  cocktail pop-up at Bar Meteor, Nordeast Polish Fest, PryesFest, Trail of
  Terror, Ferguson's Orchard, Fezziwig's at the Guthrie, Baker Boo.
- **Music is a third of what we listed and a tenth of the clicks** — and 53%
  of what is listed today.
- **The coverage alarm is already ringing for exactly these.** This morning's
  ops report has Food & Drink and Festival empty for the weeks of 21 and 28
  Dec, and Unique empty all four December weeks.
- **Why:** concerts arrive without asking. The venue importer reads First
  Avenue's six rooms for free, and the venue sweeps cover 30 music rooms (12
  family, 5 Unique). Food and Festival get one research agent per band and no
  sweeps.

---

## 5. The email

- **58 subscribed**, 1 pending, **1 unsubscribed, ever**. The last 13 weeks
  added 37, about 2.8 a week. At that pace the 500-subscriber gate in the
  monetization roadmap is about three years out.
- **Sent every week since 17 Sep** (12 in a row; 55 recipients on 4 Dec).
- **Every one of those 12 sends** recorded `NO POSTAL ADDRESS IN FOOTER
  (CAN-SPAM)`. `DIGEST_POSTAL_ADDRESS` is still unset.
- **Clicks from it are unmeasured.** Its links carry
  `utm_source=email&utm_medium=digest`, but Vercel only reports UTM tags on a
  paid add-on, and our own beacon ignores them.

Where sign-ups come from, last 90 days, against US visitors to that page type:

| Page | Sign-ups | Per 1,000 visitors |
|---|---|---|
| /this-week | 5 | 19 |
| Venue pages | 5 | 15 |
| Places | 2 | 4 |
| Homepage | 3 | 3 |
| Event pages | 17 | 2 |
| Day pages | 4 | 2 |
| /this-weekend | 0 | 0 of 903 |

Small numbers, but the shape is plain: /this-week and venue pages convert
seven to ten times better than event and day pages, which is where search
traffic lands. The /this-weekend band renders (checked on the live page
today) and has never converted anyone.

---

## 6. Social

- **Instagram:** no reader has arrived from Instagram since 17 Oct, and 7
  ever, against more than a hundred reels. The Oct retro's own line still
  holds: five Nextdoor posts sent seven times the traffic of twenty-three
  reels. Today's run of the new subscription reels task stopped partway (it
  was interrupted during a tool call), so it is unproven on the new runner.
- **Nextdoor:** 99 US visitors in 90 days, nearly all in the three weeks
  Taren posted. Posting stopped after 3 Oct.

---

## 7. Stability and the machine

### Working

- **The GitHub jobs are all green** and the weekly email has gone out twelve
  weeks running. Sunday research has run 5 of 5 since it moved to the PC
  (the PC's misses are under "Not working"), upserting 247–375
  listings a run against 95–291 for the last four GitHub runs. The bands due
  differ week to week, so read that as "at least as good", not a measured
  gain.
- **Spend:** Sep $78.84 · Oct $131.05 · Nov $51.26 · Dec $18.09, the last of
  it on the morning of 4 Dec. Nothing in our spend ledger since.
- **Dependencies:** `npm audit` 0 (run today on `origin/main`); Next.js
  patched three times since October (13 Oct, 26 Oct, 28 Nov).
- **Errors get caught and become rules.** A reader caught a fabricated
  concert in September; eight year-shifted rows turned up in October. Each
  produced a rule that holds, such as confirmations having to quote the date
  they read.

### Not working

**The human queues grow faster than anyone works them.** Same instrument (the
ops digest), five weeks apart:

| | 3 Nov | 7 Dec |
|---|---|---|
| Flagged as wrong by the verify pass, still live | 33 | **61** |
| Upcoming listings hidden as drafts, no route back* | 61 | **81** |
| Self-check clashes (one room, one time, two events) | 0 | **21** |
| Upcoming, never verified | 66 | **99** |

\*The 7 Dec draft count is a direct query using the handoff's definition.

Each verify pass now flags 111–142 listings and confirms 58–89. The flags
land in an email queue that one person on a phone can't clear in a week.
Some of the 21 clashes look like rule noise: two pair date-only rows at
"Three Rivers Park District", which is a park system, not a room.

**The PC is now the only runner, and a missed run is silent.**

- Thanksgiving's Thursday verify didn't run and nothing fell back, so that
  week's email went out without its Thursday check.
- The 9 Nov Monday verify failed on the subscription's session limit.
- `UNSUBSCRIBE_SECRET` is still missing from the runner's `.env.local`. Per
  the 3 Nov handoff, that means the inbox email's one-tap buttons are signed
  with the development key and production rejects them.
- The ops digest alarms only when a whole week passes with nothing verified.
  One missed pass, like Thanksgiving's, makes no sound. It also records local
  research runs as "duration 0s".

**Two instruments mislead** — the crawler in `event_stats` (section 1) and
the referrer counter's blindness to day pages (section 2).

---

## 8. How the work went

| Month | fix | feat |
|---|---|---|
| Sep | 39 | 20 |
| Oct | 38 | 17 |
| Nov | 52 | 8 |

- **About half of November's fixes were multi-day runs, spans, merges and
  duplicates.** They were real: the homepage was showing a third of what was
  on, and one theatre run was eight listings. But each fix exposed the next.
  The merge rules changed in four commits on 9 Nov. Rule 5 broke six times.
  `lib/multiday.ts` and `lib/upsert.ts` are among the most-edited files since
  September.
- **Places took about a fifth of November** (around 250 pins moved, closed
  courses removed, aerial photos) for ~4% of US visitors and 20 search clicks
  a month from 316 pages. `lib/places.ts` is the most-edited file since
  September.
- **Work aimed at bringing in readers was almost absent until late
  November**, when the seasonal logo and the holiday collections shipped. Those are too new to judge; read
  them in January.
- **What earned its keep:** measuring before believing. While writing this
  retro, "Google −90%" became −41% once Search Console was read, and
  "views +240%" became a crawler once the days were laid side by side. Both
  would have been wrong headlines.

---

## 9. Lean in, fix, stop

**Lean in**

1. The find-and-go loop: a listing that answers "what's on" and a clean path
   to tickets. One visitor in five takes it.
2. Day pages. They are where search now lands.
3. Food & Drink, Festival and Unique supply, especially seasonal.
4. The weekly email. It keeps everyone it gets. The "every week" ask on
   /this-week and venue pages converts best.
5. Nextdoor, by hand. 20–30 readers a post.
6. The $0 local machine — and make it harder to break silently.

**Fix**

1. Supply mix: nothing Unique, nine Food & Drink, twelve Festival.
2. Instruments: a crawler in "views"; the email's clicks unmeasured; the
   referrer counter blind to day pages.
3. The human queues: 61 flagged-but-live, 81 hidden drafts, 21 clashes.
4. The email's postal address.
5. Silent misses on the PC runner.

**Stop, or freeze**

1. New interaction features (save, share, Been there, personalisation,
   feeds). Fewer than 60 people used any one of them in 90 days.
2. Places expansion and pin audits.
3. Reels — see Q5.
4. New rules in the multi-day and merge engine. Readers' bugs only, and every
   change starts with the old-vs-new differential check.

---

## 10. Roadmap

One item per session, in order. Items marked **(Q#)** wait on a decision in
section 11.

**Status, 7 Dec 2026.** Taren answered Q1–Q5 (section 11) and
asked for A1, A2, A4, A7 and A8 together. All five are built in one change;
see `docs/DEPLOY-RETRO-DEC-2026.md`. A3 built the same day, see
`docs/DEPLOY-A3-RESEARCH-MIX.md`. A6 built the same day, see
`docs/DEPLOY-A6-QUEUES.md`; it does not yet meet its done-when (about 53
flagged, not under 20). A9 is
closed (Q3 chose freeze). A5 waits on Q6.

### Now — before the holiday peak

**A1 · Count the email's clicks.** *S.* Every email link already carries
`utm_medium=digest` (or `forward`). Have `sendStat` report `email` as the
arrival source when the page URL carries it, and let `normalizeReferrer`
(`lib/referrers.ts`) accept that one word. No third party and no per-person
data, the same shape `referrer_stats` already has. *Done when* the Monday ops
email shows arrivals from Thursday's email.

**A2 · Make "views" mean readers.** *S.* Skip the view beacon when the
browser says it is automated (`navigator.webdriver`), and lead the ops
email's engagement line with ticket clicks, which crawlers don't make. *Done
when* the next crawler day is a flat line. If it still spikes, add "visible
for two seconds" before counting.

**A3 · Point research at food, festivals and the unusual. (Q1)** *S–M.*
Reallocate, don't add: give Food & Drink and Festival the venue-anchored
sweeps music has (taprooms, food halls, markets, cultural centres, the
parishes that run festivals — the shape that found Polish Fest and
PryesFest), and give Unique its winter veins. Music keeps its free
importers. Late December to February first. Every listing still needs a page
that names it. *Done when* Food & Drink, Festival and Unique meet their
weekly floors through January and weekly ticket clicks stay above
November's ~100.

**A4 · Day pages as the front door.** *M.* They draw 377 search clicks a
month at a 7–10% click rate and convert to the email at 2 per 1,000 visitors,
a tenth of /this-week's rate. Recon first: compare the day page's subscribe
band (copy, position) with /this-week's, and its title and description with
the queries that click ("things to do in minneapolis this weekend"). Then
carry the /this-week pattern over, and to /this-weekend (903 visitors, no
sign-ups). *Done when* day-page sign-ups pass 5 per 1,000 visitors and
day-page search clicks hold.

**A5 · The postal address. (Q6)** *Owner, no build.* Set the
`DIGEST_POSTAL_ADDRESS` GitHub secret; `digestSupport()` already prints it.

### January

**A6 · Shrink the human queues. (Q2)** *M.* Build the rule Q2 picks for
flagged listings. Give hidden drafts that start soon one route back (publish
or archive from `/admin`). Recon the 21 clashes and stop comparing date-only
rows and park systems. *Done when* flagged-and-live is under 20 and stays
there.

**A7 · Make the PC runner fail loudly.** *S.* An ops-digest alarm when no
verify pass has run in 5 days, and one when the newest research run is over
8 days old. Record real start and finish times for local research runs.
Owner half: copy `UNSUBSCRIBE_SECRET` from Vercel into the runner's
`.env.local`. *Done when* a skipped run is a named alert in the next Monday
email.

**A8 · A monthly audience read.** *S, process.* First Monday of each month:
Vercel US visitors (30 days), the GSC report's clicks by page type, ticket
clicks, email arrivals (after A1), subscribers — one row appended to the
table below. The next retro then starts from a series instead of a dig.

**A9 · Retire what nobody uses. (Q3)** *Closed 7 Dec: Q3 chose (a), freeze.*

### Watch, don't build

- **Places:** frozen (Q4a, 7 Dec). Fix what readers report; no new kinds or
  pin audits.
- **Reels:** keep running as a presence (Q5b, 7 Dec). Build nothing more for
  them.
- **Monetization:** the lane stays closed (no revenue build left, 16 Nov).
  The venue-side gate (≥1,000 ticket clicks a month) read 1,489 for the four
  weeks from 28 Sep and 436 for the four from 26 Oct. Re-read in February,
  after the holidays.
- **Multi-day runs and merges:** no new rules. Fix only what a reader can
  see, and start every change with the old-vs-new differential check.

### Monthly audience read (A8)

| Month | US visitors (30d) | GSC clicks (28d) | of which day pages | Ticket clicks (4 wks) | Email arrivals | Subscribers |
|---|---|---|---|---|---|---|
| Dec 2026 (7 Dec) | 2,478 | 711 | 377 | 514 (9 Nov–6 Dec) | not measured | 58 |

`npm run audience` prints the next row with the database columns filled in
and the steps for the three "?" cells (A8). Read it on the first Monday of
the month. Email arrivals count only from the day A1 deploys.

---

## 11. Decisions for Taren

**Answered 7 Dec 2026:** Q1 (a) · Q2 (a) · Q3 (a) · Q4 (a) · Q5 (b) · Q6 not
yet answered.

**Q1 · Supply mix.** Music is 53% of listings and draws the fewest clicks per
listing; Unique, Food & Drink and Festival draw the most and are nearly
empty.
- **(a) Reallocate research toward Food, Festival and Unique; music keeps its
  free venue importers.** *Recommended.*
- (b) Add research on top. Costs more subscription time, and the Monday
  verify has already hit the session limit once.
- (c) Leave it as is.

**Q2 · Listings the verify pass says are wrong.** 61 are live today. The risk
runs both ways: a wrong listing sends someone to an empty room, and a wrongly
hidden one is a real event missing. The verify pass's verdicts have been wrong
before.
- **(a) Hide automatically when the venue's own calendar contradicts us
  (`wrong_event`) and the event is within 14 days, with one tap to put it
  back.** *Recommended* — narrowest trigger, strongest evidence.
- (b) Hide after two passes in a row disagree with us.
- (c) Keep it all for human triage.

**Q3 · Features almost nobody uses** (save, share, Been there, the
personalised email, calendar feeds, homepage filters).
- **(a) Freeze: keep them, build nothing new on them, fix only breakage.**
  *Recommended* — removal is effort that doesn't reach readers either.
- (b) Freeze, and remove the two with no use: the personalised email (sent to
  nobody since August, and it sits in the weekly send path) and Been there (7
  people in 90 days).
- (c) Keep investing.

**Q4 · Places.** About 4% of US visitors, 20 search clicks a month from 316
pages, 2 sign-ups in 90 days. About a fifth of November's work.
- **(a) Freeze: no new kinds or pin audits; fix what readers report.**
  *Recommended.*
- (b) Keep building. If it is for your own family's use, that's a fine reason;
  say so and it stays on the list.
- (c) Trim to the kinds people actually visit.

**Q5 · Reels.** On 19 Oct you chose to keep them as a presence, to revisit
when something changed. Since then: no Instagram arrivals in seven weeks, and
they now run on the PC, where today's first run stopped partway.
- **(a) Stop the reels; spend the two minutes on a weekly Nextdoor post.**
  *Recommended* — 20–30 readers a post.
- (b) Keep the reels as a presence.
- (c) Stop both.

**Q6 · The postal address.** The code already enforces it; it only needs an
address you're willing to print in every email. The FTC's CAN-SPAM guidance
accepts a USPS PO box or a registered private mailbox.
- **(a) A PO box or private mailbox, set as `DIGEST_POSTAL_ADDRESS`.**
  *Recommended.*
- (b) Another address you're comfortable publishing.
- (c) Leave it off, and accept the risk.

**Owner chores (no decision needed):** copy `UNSUBSCRIBE_SECRET` into the
runner's `.env.local` (A7). And from 4 Dec, if not already done: revoke the old
Anthropic key and turn off auto-reload in the Console.

---

## Re-measuring

- **Vercel:** Analytics → Production → *Last 3 Months*, then click *United
  States* in Countries to filter. *Routes* groups pages by type.
- **Search Console:** run *GSC Report* in GitHub Actions (manual only). Read
  "IMPRESSIONS BY SECTION" for clicks by page type. It can't run locally.
- **Crawler days:** in `event_stats`, a day whose views roughly equal the
  number of distinct listings viewed, with `referrer_stats` mostly `direct`.
  Until A2 ships, take them out before reading a trend.
- **Category yield:** join `event_stats` to `events.category` over 90 days,
  crawler days excluded, and divide by the listings that started in that
  window.
