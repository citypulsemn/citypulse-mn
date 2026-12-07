import type { CategoryKey } from "./types";

/**
 * VENUE REGISTRY (roadmap 4.2).
 *
 * THE PROBLEM: the pipeline gave each category ONE agent with a small web-search
 * budget (8 searches for a 30-day window). That works for festivals — a handful
 * of big, well-indexed events. It fails completely for music, which is the most
 * fragmented category in any city: dozens of independent venues, each with its
 * own calendar, none of them aggregated. The result was a Live Music collection
 * with zero First Avenue / Palace / Turf Club shows in it.
 *
 * THE FIX: anchor discovery to the venues themselves. The pipeline shards this
 * registry across several sub-agents, each sweeping a handful of named venue
 * calendars, so coverage is a function of the venue list rather than of what a
 * generic search happens to surface.
 *
 * Cities here are deliberately ones `lib/areas.ts` knows, so venue-sourced
 * events land in a real area bucket instead of "Elsewhere" (enforced by a test).
 */

export interface Venue {
  name: string;
  city: string;
  category: CategoryKey; // the venue's PRIMARY programming (the classifier still
  // decides each event — a comedy night at a music club is arts)
  /** Optional hint for the agent about where the venue's calendar lives. */
  calendarHint?: string;
  /**
   * A3 (Dec 2026 retro). False keeps the venue's PAGE but drops it from the
   * weekly research sweep. Music rooms the free importer already reads, and the
   * rooms that earned the fewest ticket clicks per listing, gave their sweep
   * budget to Food & Drink, Festival and Unique.
   */
  sweep?: boolean;
  /** Months (1-12) worth sweeping. Absent = all year. A bandshell in January
   *  or a fall farm in February spends a search on an empty calendar. */
  months?: number[];
  /** An organiser rather than a room (Art Shanty Projects): the agent gives the
   *  place its page names as the venue. Sweep-only, never a venue page. */
  organiser?: boolean;
}

export const VENUES: Venue[] = [
  // ── Music: the flagship rooms ────────────────────────────────────────────
  { name: "First Avenue & 7th St Entry", city: "Minneapolis", category: "music", calendarHint: "first-avenue.com", sweep: false /* A3: read free by import-venues */ },
  { name: "The Armory", city: "Minneapolis", category: "music" },
  { name: "Palace Theatre", city: "St Paul", category: "music", sweep: false /* A3: read free by import-venues */ },
  { name: "The Fillmore Minneapolis", city: "Minneapolis", category: "music" },
  { name: "Fine Line", city: "Minneapolis", category: "music", sweep: false /* A3: read free by import-venues */ },
  { name: "Varsity Theater", city: "Minneapolis", category: "music" },
  { name: "Uptown Theater", city: "Minneapolis", category: "music" },
  { name: "Turf Club", city: "St Paul", category: "music", sweep: false /* A3: read free by import-venues */ },
  { name: "Icehouse", city: "Minneapolis", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "The Cedar Cultural Center", city: "Minneapolis", category: "music" },
  { name: "Dakota Jazz Club", city: "Minneapolis", category: "music" },
  { name: "The Hook and Ladder Theater", city: "Minneapolis", category: "music" },
  { name: "Berlin", city: "Minneapolis", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "Amsterdam Bar and Hall", city: "St Paul", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "Green Room", city: "Minneapolis", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "331 Club", city: "Minneapolis", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "Crooners Supper Club", city: "Fridley", category: "music" },
  { name: "Parkway Theater", city: "Minneapolis", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "Cabooze", city: "Minneapolis", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "Mystic Lake Amphitheater", city: "Prior Lake", category: "music", months: [5, 6, 7, 8, 9] },
  { name: "Surly Brewing Festival Field", city: "Minneapolis", category: "music", months: [5, 6, 7, 8, 9] },
  { name: "Lake Harriet Bandshell", city: "Minneapolis", category: "music", months: [5, 6, 7, 8, 9] },
  { name: "Como Lakeside Pavilion", city: "St Paul", category: "music", months: [5, 6, 7, 8, 9] },
  { name: "Orchestra Hall", city: "Minneapolis", category: "music" },
  { name: "Ordway Concert Hall", city: "St Paul", category: "music" },
  // Renamed in 2025. The events were folded to this name on 28 Sep 2026 and
  // this line was missed, which left the metro's biggest room reading empty on
  // /venues while 23 events sat under the new name.
  // A3: arena tours are the best-indexed shows there are; the category's
  // general research agent finds them without a sweep.
  { name: "Grand Casino Arena", city: "St Paul", category: "music", sweep: false },
  { name: "Target Center", city: "Minneapolis", category: "music", sweep: false },
  { name: "Ames Center", city: "Burnsville", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "Hopkins Center for the Arts", city: "Hopkins", category: "music", sweep: false /* A3: fewest clicks per listing */ },
  { name: "Paisley Park", city: "Chanhassen", category: "music", sweep: false /* A3: fewest clicks per listing */ },

  // ── Family: the reliable anchors ─────────────────────────────────────────
  { name: "Minnesota Zoo", city: "Apple Valley", category: "family" },
  { name: "Como Park Zoo & Conservatory", city: "St Paul", category: "family" },
  { name: "Minnesota Children's Museum", city: "St Paul", category: "family" },
  { name: "Science Museum of Minnesota", city: "St Paul", category: "family" },
  { name: "Bell Museum", city: "St Paul", category: "family" },
  { name: "Nickelodeon Universe / Mall of America", city: "Bloomington", category: "family" },
  { name: "Minnesota Landscape Arboretum", city: "Chanhassen", category: "family" },
  { name: "Children's Theatre Company", city: "Minneapolis", category: "family" },
  { name: "Hennepin County Library (system-wide events)", city: "Minneapolis", category: "family" },
  { name: "Saint Paul Public Library (system-wide events)", city: "St Paul", category: "family" },
  { name: "Three Rivers Park District", city: "Plymouth", category: "family" },
  { name: "Eagan Community Center", city: "Eagan", category: "family" },

  // ── Unique/weird: the reliable oddity rooms (F1.1 — the under-served,
  //    highest-interest category; anchor it like music so it stops running dry).
  { name: "Can Can Wonderland", city: "St Paul", category: "weird", calendarHint: "cancanwonderland.com" },
  { name: "Bauhaus Brew Labs", city: "Minneapolis", category: "weird" },
  { name: "Sisyphus Brewing", city: "Minneapolis", category: "weird" },
  { name: "Bryant-Lake Bowl & Theater", city: "Minneapolis", category: "weird" },
  { name: "Sever's (seasonal festivals)", city: "Shakopee", category: "weird", months: [9, 10] },
];

/**
 * A3 (Dec 2026 retro) — sweep targets with NO venue page.
 *
 * Per listing, Food & Drink, Festival and Unique drew about seven times music's
 * ticket clicks, and all three ran empty from late December: the rooms that fed
 * them were summer and fall places (the Renaissance Festival, Sever's, orchards,
 * fairgrounds). The year-round ones below were picked from our own history on
 * 7 Dec 2026: rooms that already produced listings readers clicked. The winter
 * organisers are swept only December to February.
 *
 * Kept out of VENUES on purpose: VENUE_PAGES maps every VENUES entry to a public
 * page, and an organiser is not a place.
 */
const WINTER = [12, 1, 2];
export const SWEEP_ONLY: Venue[] = [
  // ── Food & Drink: taprooms, a food hall, and restaurants that ticket events
  { name: "Utepils Brewing", city: "Minneapolis", category: "food" },
  { name: "Surly Brewing Co.", city: "Minneapolis", category: "food" },
  { name: "Pryes Brewing Company", city: "Minneapolis", category: "food" },
  { name: "Day Block Brewing Company", city: "Minneapolis", category: "food" },
  { name: "Bad Weather Brewing Company", city: "St Paul", category: "food" },
  { name: "Midtown Global Market", city: "Minneapolis", category: "food" },
  { name: "Black Forest Inn", city: "Minneapolis", category: "food" },
  { name: "Kramarczuk's East European Deli", city: "Minneapolis", category: "food" },
  { name: "Travail Kitchen and Amusements", city: "Robbinsdale", category: "food" },
  { name: "Germanic-American Institute", city: "St Paul", category: "food" },

  // ── Festival: the places that host one all year, and winter's two big ones
  { name: "Union Depot", city: "St Paul", category: "festival" },
  { name: "Mall of America", city: "Bloomington", category: "festival" },
  { name: "Minnesota State Fairgrounds", city: "Falcon Heights", category: "festival" },
  { name: "Saint Paul Winter Carnival", city: "St Paul", category: "festival", organiser: true, months: WINTER, calendarHint: "wintercarnival.com" },
  { name: "The Great Northern", city: "Minneapolis", category: "festival", organiser: true, months: WINTER, calendarHint: "thegreatnorthernfestival.com" },

  // ── Unique: winter's own oddities, on frozen lakes and trails
  { name: "Art Shanty Projects", city: "Minneapolis", category: "weird", organiser: true, months: WINTER, calendarHint: "artshantyprojects.org" },
  { name: "U.S. Pond Hockey Championships", city: "Minneapolis", category: "weird", organiser: true, months: WINTER },
  { name: "Luminary Loppet", city: "Minneapolis", category: "weird", organiser: true, months: WINTER, calendarHint: "loppet.org" },
];

/** The months (1-12) a window touches, inclusive. Dates are YYYY-MM-DD. */
export function monthsTouched(startDate: string, endDate: string): Set<number> {
  const out = new Set<number>();
  let [y, m] = startDate.split("-").map(Number);
  const [ey, em] = endDate.split("-").map(Number);
  for (let i = 0; i < 13 && (y < ey || (y === ey && m <= em)); i++) {
    out.add(m);
    m = m === 12 ? 1 : m + 1;
    if (m === 1) y++;
  }
  return out;
}

/** A3 — what a category's venue sweep covers for one window, in registry order. */
export function sweepTargets(category: CategoryKey, startDate: string, endDate: string): Venue[] {
  const months = monthsTouched(startDate, endDate);
  return [...VENUES, ...SWEEP_ONLY].filter(
    (v) =>
      v.category === category &&
      v.sweep !== false &&
      (!v.months || v.months.some((m) => months.has(m))),
  );
}

/** Venues whose primary programming is a given category. */
export function venuesFor(category: CategoryKey): Venue[] {
  return VENUES.filter((v) => v.category === category);
}

/** Categories that get venue-anchored sweeps IN ADDITION to topic research —
 *  the ones a generic search can't cover. Music/family are fragmented across
 *  many calendars; `weird` is scarce and Instagram-buried, so anchoring a few
 *  reliable oddity rooms (F1.1) stops it running dry the way the coverage check
 *  keeps flagging. Anchoring is additive: the topic-research agent still runs. */
export const VENUE_ANCHORED: CategoryKey[] = ["music", "family", "weird", "food", "festival"];
// A3 (Dec 2026): food and festival added. "Festivals aggregate fine" held in
// summer; in winter the general agent found almost nothing, and both categories
// out-earn music per listing.

export function isVenueAnchored(category: CategoryKey): boolean {
  return VENUE_ANCHORED.includes(category);
}

/**
 * Split venues into shards, each handled by its own sub-agent. Small shards mean
 * each agent can actually visit every calendar it's given within its budget.
 */
export function shardVenues(venues: Venue[], perShard: number): Venue[][] {
  if (perShard < 1) throw new Error("perShard must be >= 1");
  const shards: Venue[][] = [];
  for (let i = 0; i < venues.length; i += perShard) {
    shards.push(venues.slice(i, i + perShard));
  }
  return shards;
}
