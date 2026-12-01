import { matchesQuery, type QueryScope } from "./search";
import { matchesPrice, matchesArea } from "./filters";
import { chiWallClock, chiDayKey } from "./clock";
import { foldTitle } from "./canonicalize";
import { weekendDays } from "./weekend";
import { dayOf, spanEnd, spansDay, spansWindow } from "./multiday";
import type { EventRecord, CategoryKey, PriceTier } from "./types";
import type { AreaKey } from "./areas";

/**
 * Collections are curated, shareable views — essentially named filter
 * combinations with their own SEO landing pages. Editorial only (never
 * for sale). The selection logic is pure and unit-tested.
 */

export type CollectionWindow = "weekend" | "week" | "month" | "all";

export interface CollectionSpec {
  slug: string;
  title: string;
  tagline: string;
  /** Optional SEO <title> override — lets the browser-tab/search title carry the
   *  keyword phrase people actually search ("Minnesota Food Truck Festivals")
   *  while the on-page H1 + collection card stay short and clean. Defaults to
   *  `title` when absent. */
  seoTitle?: string;
  categories?: CategoryKey[];
  prices?: PriceTier[];
  areas?: AreaKey[];
  query?: string;
  /** Which fields `query` matches. Defaults to "all" (title+venue+city+description,
   *  the search default). Use "title" for a high-precision topical collection where
   *  a body mention is a false positive — e.g. Food Truck Festivals must not catch a
   *  jazz fest whose description merely says "food trucks on site". */
  queryScope?: QueryScope;
  window?: CollectionWindow;
  /** Seasonal collections (Dec 2026). ANY one of these whole words or phrases in
   *  the TITLE admits an event. Whole words because "carol" must not catch the
   *  Carolina Panthers (it did, in the first count). Matched on foldTitle, so
   *  write them lowercase with punctuation as spaces: "st patrick s",
   *  "trick or treat". */
  anyWords?: string[];
  /** Seasonal collections: the days the season covers, "MM-DD" inclusive, within
   *  one calendar year (no wrap past Dec 31). Events are drawn from the season's
   *  next occurrence only, and the card shows on the index and homepage only
   *  while today is inside it. The page itself stays up year-round. */
  season?: { from: string; to: string };
}

/** Seasonal word lists. Plain lowercase words — Taren edits these freely. */
const HOLIDAY_WORDS = [
  "christmas", "xmas", "christmastide", "holiday", "holidays", "santa", "nutcracker",
  "krampus", "hanukkah", "chanukah", "kwanzaa", "yule", "yuletide", "carol", "carols",
  "caroling", "grinch", "scrooge", "gingerbread", "jingle", "mistletoe", "reindeer",
  "wreath", "elf", "tree lighting", "st nick", "st nikolaus", "st nicholas",
];
const HALLOWEEN_WORDS = [
  "halloween", "haunted", "haunt", "spooky", "boo", "ghost", "ghosts", "ghoul",
  "zombie", "zombies", "pumpkin", "pumpkins", "jack o lantern", "trick or treat",
  "trunk or treat", "costume", "fright", "frightmare", "witch", "witches", "vampire",
];

export const COLLECTIONS: CollectionSpec[] = [
  {
    slug: "free-this-week",
    title: "Free This Week",
    tagline: "Great things to do across the metro that cost exactly nothing.",
    prices: ["Free"],
    window: "week",
  },
  {
    slug: "live-music",
    title: "Live Music",
    tagline: "Shows, gigs, and concerts around the Twin Cities this week.",
    categories: ["music"],
    window: "week",
  },
  {
    slug: "family-fun",
    title: "Family Fun",
    tagline: "Kid-friendly outings and events for the whole crew.",
    categories: ["family"],
    window: "week",
  },
  {
    slug: "date-night",
    title: "Date Night Ideas",
    tagline: "Music, arts, and food for a night out this weekend.",
    categories: ["music", "arts", "food"],
    window: "weekend",
  },
  {
    slug: "arts-and-culture",
    title: "Arts & Culture",
    tagline: "Theatre, galleries, and performances across the metro.",
    categories: ["arts"],
    window: "month",
  },
  {
    slug: "festivals-and-markets",
    title: "Festivals & Markets",
    tagline: "Festivals, fairs, and food happenings all month.",
    categories: ["festival", "food"],
    window: "month",
  },
  {
    // Demand-validated by the GSC read (Aug 2026): "mn/minnesota food truck
    // festival" is a repeated, high-CTR, position-1 query cluster. A permanent
    // topical page for it — no year in the title (evergreen, like /this-week).
    // Query "food truck" needs BOTH tokens present (matchesQuery), so it catches
    // the named rallies/festivals without dragging in every brewery mention.
    slug: "food-truck-festivals",
    title: "Food Truck Festivals",
    seoTitle: "Minnesota Food Truck Festivals — Twin Cities Calendar",
    tagline:
      "Every food truck festival, rally, and roundup across the Minneapolis–St. Paul metro — where to find the trucks this season.",
    query: "food truck",
    queryScope: "title", // title-only: a real food-truck festival names itself one; a body mention isn't the topic.
    window: "all",
  },
  {
    slug: "only-in-minnesota",
    title: "Only in Minnesota",
    tagline: "The wonderfully unique events you won't find anywhere else.",
    categories: ["weird"],
    window: "month",
  },
  // ── Seasonal (Dec 2026). Each shows on the index and homepage only in season.
  // Taglines are placeholders in the house voice; Taren's wording wins.
  {
    slug: "holiday-season",
    title: "Holiday Season",
    seoTitle: "Twin Cities Holiday Events — Christmas, Hanukkah & More",
    tagline: "Nutcrackers, Krampus nights, Santa at the zoo, carols, and the Christmas market — every holiday event on the calendar in one place.",
    anyWords: HOLIDAY_WORDS,
    season: { from: "11-15", to: "12-31" },
  },
  {
    slug: "new-years-eve",
    title: "New Year's Eve",
    seoTitle: "New Year's Eve in the Twin Cities",
    tagline: "Countdowns, late shows, and the noon-year parties for kids who won't make midnight.",
    anyWords: ["new year", "new years", "nye", "noon year", "noon years", "countdown", "ball drop"],
    season: { from: "12-26", to: "12-31" },
  },
  {
    slug: "valentines",
    title: "Valentine's Day",
    seoTitle: "Valentine's Day Events in the Twin Cities",
    tagline: "Dinners, shows, and a few Galentine's and anti-Valentine's nights for good measure.",
    anyWords: ["valentine", "valentines", "galentine", "galentines", "cupid", "sweetheart", "sweethearts"],
    season: { from: "02-01", to: "02-14" },
  },
  {
    slug: "st-patricks-day",
    title: "St. Patrick's Day",
    seoTitle: "St. Patrick's Day in the Twin Cities — Parades, Pubs & Music",
    tagline: "The St. Paul parade, the pub crawls, and the fiddles that come out every March.",
    anyWords: ["st patrick", "st patricks", "saint patrick", "st paddy", "st paddys", "shamrock", "irish", "celtic", "leprechaun"],
    season: { from: "03-01", to: "03-17" },
  },
  {
    slug: "fourth-of-july",
    title: "Fourth of July",
    seoTitle: "Fourth of July Fireworks & Events in the Twin Cities",
    tagline: "Fireworks over the river, small-town parades, and Red, White & Boom.",
    anyWords: ["fireworks", "fourth of july", "4th of july", "independence day", "july 4th", "july 4", "red white boom", "red white and boom"],
    season: { from: "06-28", to: "07-05" },
  },
  {
    slug: "halloween",
    title: "Halloween",
    seoTitle: "Halloween Events in the Twin Cities — Haunts, Trick-or-Treats & More",
    tagline: "Haunted houses, pumpkin patches, trunk-or-treats, and costume parties all October.",
    anyWords: HALLOWEEN_WORDS,
    season: { from: "10-01", to: "10-31" },
  },
];

/** Whole word or phrase match on the folded title. */
export function matchesAnyWord(title: string, words: string[]): boolean {
  const hay = ` ${foldTitle(title)} `;
  return words.some((w) => hay.includes(` ${w} `));
}

export interface SeasonSpan {
  startKey: string;
  endKey: string;
  inSeason: boolean;
}

/** This season's dates if it hasn't ended yet this year, otherwise next year's. */
export function seasonSpan(season: { from: string; to: string }, todayKey: string): SeasonSpan {
  let y = Number(todayKey.slice(0, 4));
  if (todayKey > `${y}-${season.to}`) y += 1;
  const startKey = `${y}-${season.from}`;
  const endKey = `${y}-${season.to}`;
  return { startKey, endKey, inSeason: startKey <= todayKey && todayKey <= endKey };
}

/** Collections to show on the index and homepage today: every evergreen one,
 *  plus seasonal ones in season, which go first while they last. */
export function visibleCollections(todayKey: string): CollectionSpec[] {
  const inSeason = COLLECTIONS.filter((c) => c.season && seasonSpan(c.season, todayKey).inSeason);
  return [...inSeason, ...COLLECTIONS.filter((c) => !c.season)];
}

export function getCollection(slug: string): CollectionSpec | undefined {
  return COLLECTIONS.find((c) => c.slug === slug);
}

const DAY_MS = 86_400_000;

/**
 * Collection window in the CHICAGO WALL FRAME (rule 10, R1.2). The old
 * version compared fake-UTC epochs from naive wall strings against real
 * `now.getTime()` — on UTC servers every evening event fell out of its
 * collection from ~1–2 PM CT onward, and its weekend math ran `getDay()` in
 * the server-local frame, jumping to NEXT weekend on Sunday evenings.
 *
 * `fromWall` is the "not already past" floor; `days` (weekend kind) or
 * `endKey` (day-granular horizon) bound the far edge. The weekend kind reuses
 * weekendDays(), which owns the "Sunday is still the weekend" philosophy.
 */
export interface CollectionWindowKeys {
  fromWall: string;
  endKey: string;
  days: Set<string> | null;
}

export function collectionWindow(kind: CollectionWindow, now: Date): CollectionWindowKeys {
  const fromWall = chiWallClock(now);
  if (kind === "weekend") {
    const days = weekendDays(now);
    return { fromWall, endKey: days[days.length - 1], days: new Set(days) };
  }
  const ahead = kind === "week" ? 7 : kind === "month" ? 30 : 365;
  return { fromWall, endKey: chiDayKey(new Date(now.getTime() + ahead * DAY_MS)), days: null };
}

export function selectCollection(
  events: EventRecord[],
  spec: CollectionSpec,
  now: Date,
): EventRecord[] {
  const w = collectionWindow(spec.window ?? "all", now);
  // A seasonal collection draws from its season's next occurrence, not a rolling
  // window: in August the Halloween page lists October's haunts, not September's.
  const season = spec.season ? seasonSpan(spec.season, chiDayKey(now)) : null;
  const cats = spec.categories ? new Set(spec.categories) : null;
  const prices = new Set(spec.prices ?? []);
  const areas = new Set(spec.areas ?? []);

  // RULE 5, THE FIFTH BREAK (fixed 5 Nov 2026). This asked the START DAY only:
  //
  //     if (e.start < w.fromWall) return false;
  //     const day = e.start.slice(0, 10);
  //     return w.days ? w.days.has(day) : day <= w.endKey;
  //
  // so a run that opened before the window and is open right now was absent from
  // its own collection. The proof it was wrong rather than merely different: the
  // SAME CollectionSpec already got true-span treatment in lib/feeds.ts, which
  // builds its feeds from COLLECTIONS — so /collections/<slug> and
  // /feeds/<slug>.ics answered one question two ways, and the under-reporting
  // one was the indexed HTML page. Both now call multiday's spansWindow/spansDay.
  //
  // R1.2’S FLOOR IS KEPT, and a test pins it: a SINGLE-DAY event that already
  // started today is past, and a collection is what is coming up. A RUN that
  // started earlier is not past — that distinction is the whole change. The
  // floor is why /collections and /feeds still differ on one narrow axis: the
  // feed has no such floor, so this morning’s concert stays in the ICS all day.
  // Deliberate, measured, and recorded in the guide rather than quietly aligned.
  const fromKey = w.fromWall.slice(0, 10);
  return events
    .filter((e) => e.status === "published")
    .filter((e) =>
      spanEnd(e) !== null ||
      // An ALL-DAY row is stored at midnight (lib/time-integrity.ts), so a
      // wall-time floor drops a TBD game or a no-listed-time show from 00:01 on
      // the very day it happens. Everywhere else treats all-day as past only
      // once the DAY has passed (lib/event-view.ts isEnded, lib/dates.ts
      // isUpcoming); this arm matches them. Caught by a review of the first cut.
      (e.allDay ? dayOf(e.start) >= fromKey : e.start >= w.fromWall),
    )
    .filter((e) =>
      season
        ? spansWindow(e, fromKey > season.startKey ? fromKey : season.startKey, season.endKey)
        : w.days
          ? [...w.days].some((d) => spansDay(e, d))
          : spansWindow(e, fromKey, w.endKey),
    )
    .filter((e) => (cats ? cats.has(e.category) : true))
    .filter((e) => matchesPrice(e, prices))
    .filter((e) => matchesArea(e, areas))
    .filter((e) => (spec.query ? matchesQuery(e, spec.query, spec.queryScope ?? "all") : true))
    .filter((e) => (spec.anyWords ? matchesAnyWord(e.title, spec.anyWords) : true))
    .sort((a, b) => a.start.localeCompare(b.start));
}
