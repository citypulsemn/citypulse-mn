# First-party analytics

Roadmap 5.1. The feedback loop: which events people view, click through, save, and put on their calendars — counted in our own database, joinable against our own data, not locked in a vendor dashboard.

## Privacy by schema

`event_stats` holds one counter per **(event, Chicago-day, action)**. No user identifiers, no IPs, no cookies. The table cannot answer "who did what" — only "how many" — so there is nothing to leak or comply about. This is the design, not a policy layered on top.

## The four actions and their write paths

| Action | Counted where | Why there |
|---|---|---|
| `view` | client beacon on the event detail page | client-side, so prefetches and non-JS crawlers don't inflate it |
| `ticket_click` | client beacon in TicketButton (alongside the vendor `track()` seam) | the click ends on an external page; `sendBeacon` survives navigation |
| `calendar` | client beacon on the human click, for both the `.ics` and Google links, once per event per visit (M0.2) | the `.ics` route used to count and no longer does: crawlers and calendar apps hit it ~11× per real view |
| `save` | **server-action only** (`toggleSaveAction`, adds only) | deliberately NOT accepted by the public beacon — the one metric tied to real user state shouldn't be inflatable with a curl loop |

## The beacon endpoint

`POST /api/beacon` with `{id, action}`. `parseBeacon` (pure, tested) accepts exactly a UUID plus an allow-listed public action; everything else is dropped. The endpoint **always answers 204** — a beacon must never surface an error to a page, and a uniform response gives probes nothing to learn from. Unknown-but-valid UUIDs die silently on the foreign key. `recordStat` swallows every failure by contract: analytics must never break the feature it measures.

Honest limitation: the public actions (`view`, `ticket_click`, `calendar`) *can* be inflated by a determined script — first-party beacons always can. Counts are directional instruments for editorial decisions, not billing records.

## Referrers — attribution without identity (Sep 2026)

`referrer_stats` holds one counter per **(Chicago-day, host)**. Same shape as
`event_stats` and for the same reason: it can answer "how many came from
Google" and cannot answer "who".

The privacy guarantee is in *where the reduction happens*. The **browser**
turns `document.referrer` into a bare hostname before sending it, so a
referring URL query string — which is where someone search terms or a session
id would live — never leaves the page. `normalizeReferrer` (pure, tested)
then treats the endpoint as the trust boundary it is: it strips any path or
query that arrives anyway, maps our own hosts to `internal`, an absent
referrer to `direct`, and returns null for anything that is not plausibly a
hostname. Null is dropped, never stored as "unknown".

Only the **view** beacon carries a referrer. A ticket click or calendar add
happens after the reader is already here; counting their referrer would count
one arrival several times and flatter whichever source sends the most engaged
people.

**Two Dec 2026 changes (retro A1, A2).** A view whose URL carries
`utm_medium=digest` or `=forward` (every link in our email) reports the
fixed word `email` instead of a hostname, because mail apps usually send no
referrer and those arrivals counted as `direct`. `beaconArrival` in
`lib/referrers.ts` decides it; `normalizeReferrer` stores it; Growth labels it
"Our email". And no view is sent at all when `navigator.webdriver` is true: a
JavaScript-running crawler had been inflating views for days at a time
(views ≈ listings viewed, no ticket clicks). Ticket clicks are untouched.

**Unique visitors are deliberately absent.** Counting them needs a per-person
identifier, which is a different promise to readers than the one this page and
the privacy policy make. Vercel Analytics is mounted site-wide and has them;
`/admin/growth` links out rather than reproducing them.

## Reading it

**Admin → Growth** is the audience view: the subscriber curve by week, churn, Search Console acquisition, the funnel, and returning readers. Every rate there is earned — where a real denominator does not exist it prints an em dash and says why, because a conversion rate computed off view counts would be fiction dressed as arithmetic.

**Admin → Stats** ends with the Engagement section: totals (views, ticket clicks, view→ticket CTR, saves, calendar adds), top events, and a by-day table, over a 7d/30d toggle. `getEngagement()` in `lib/stats.ts` is the query if you want it elsewhere (it's what 5.2 trending will build on).

Vendor analytics (Vercel, via the `lib/track.ts` seam) still exists for site-wide vitals and search events; 5.1 doesn't replace that seam — it adds the per-event data that's ours.

**What leaves the site to Vercel** (disclosed on `/privacy` since 18 Nov 2026): a page view from every route (`<Analytics />`), load-speed measurements with the route (`<SpeedInsights />`), and 14 named interaction events from `track()` — including the raw text typed into the search box. A new `track()` name fails `lib/__tests__/legal-pages.test.ts` until someone checks the privacy page still covers it.

**`referrer_stats` is not a visit count.** The referrer rides on the event-page view beacon only, so its daily totals equal `event_stats` views exactly. It answers "where did event-page arrivals come from", never "how many visits". The site-wide number is Vercel's.
