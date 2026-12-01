# Collections

Roadmap 2.4. Collections are **curated, shareable views** — named filter combinations with their own SEO landing pages. They give the site linkable, indexable pages ("Free This Week", "Live Music", "Family Fun") that IG posts and emails can point to, and they turn repeated searches into editorial destinations. Curation is editorial only — never for sale (per the monetization philosophy).

## What ships

- **`/collections`** — an index of all curated collections, each card showing a live event count.
- **`/collections/[slug]`** — a landing page per collection: hero (title + tagline), events grouped by day (reusing `EventDayCard`), a branded 1200×630 OG image, full SEO metadata (title, description, canonical, OpenGraph/Twitter), and `ItemList` JSON-LD.
- A **Browse by collection** strip on the homepage, and all collections in the sitemap.

## How selection works

`lib/collections.ts` (pure, unit-tested):
- `COLLECTIONS` — the curated registry (slug, title, tagline, and any of: categories, prices, areas, query, window).
- `selectCollection(events, spec, now)` — applies, as AND: a time window, category, price (`lib/filters`), area (`lib/areas`), and text query (`lib/search`), then sorts chronologically. It reuses the exact same predicates the on-site filters use, so a collection and the equivalent hand-set filters return the same events.
- `collectionWindow(kind, now)` — `weekend` (coming Fri–Sun), `week` (7d), `month` (30d), or `all`.

## The current set

free-this-week · live-music · family-fun · date-night · arts-and-culture · festivals-and-markets · food-truck-festivals · only-in-minnesota (this-weekend moved to its own URL).

**Seasonal (Dec 2026):** holiday-season (Nov 15–Dec 31) · new-years-eve (Dec 26–31) · valentines (Feb 1–14) · st-patricks-day (Mar 1–17) · fourth-of-july (Jun 28–Jul 5) · halloween (Oct 1–31).

## Seasonal collections

Two optional fields on a spec:

- `anyWords` — the event's **title** must contain ANY one of these, as a whole word or phrase. Whole words because "carol" caught the Carolina Panthers in the first count. Titles are folded (`foldTitle`): lowercase, punctuation becomes a space, so "Trunk-or-Treat" is `trunk or treat` and "New Year's" is `new year s` (the word `new year` covers it).
- `season: { from: "MM-DD", to: "MM-DD" }` — inclusive, within one calendar year. The page and its feed draw from the season's **next** occurrence only, so in August the Halloween page lists October's haunts (or says "Back for the season on …"). The card appears on `/collections` and the homepage strip only while today is inside the season, ahead of the evergreen ones. The URL, sitemap entry and feed stay up all year.

To tune a season, edit its word list or dates in `lib/collections.ts`. The word lists are plain strings, safe to edit.

## Adding or editing a collection

Add an entry to `COLLECTIONS` in `lib/collections.ts` — that's it. The landing page, OG image, index card, sitemap entry, and homepage strip all derive from the registry. `generateStaticParams` pre-renders every collection at build.

## Notes

- Pages revalidate every 5 minutes, so newly published events appear automatically.
- Collections are the on-ramp to future personalization (a "For You" view is just a per-user collection) and a natural anchor for sponsorship ("this collection presented by …") down the line.
