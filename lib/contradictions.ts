import { foldTitle, canonicalizeVenue } from "./canonicalize";
import { isDateOnlyWallClock } from "./dates";

/**
 * THINGS THE CALENDAR CAN CATCH BY LOOKING AT ITSELF.
 *
 * Both importers (sports, music) verify against an outside source. That only
 * works where an outside source exists — and 620 listings across arts, family,
 * festival, food and weird have none. This module needs no source at all: it
 * asks whether the calendar contradicts ITSELF.
 *
 * The idea is owed to the Aug 2026 sports incident. On 14 September the site
 * advertised a Yankees game at 6:40 and an Orioles game at 7:10, both at Target
 * Field. No feed was required to know one of them was false — a stadium holds
 * one game. That query costs nothing and would have caught it in June, months
 * before a reader did.
 *
 * TWO FINDINGS, because they are two different jobs:
 *   - `duplicate`  same event listed twice under different titles. A dedupe
 *                  problem: nothing is false, the calendar just repeats itself.
 *   - `conflict`   two DIFFERENT things claimed in one room at one time. A
 *                  truth problem: at most one of them is happening.
 *
 * Nothing here changes any data. It is an instrument, and it reports.
 */

// ── Inputs ───────────────────────────────────────────────────────────────────

export interface CalendarRow {
  id: string;
  venue: string;
  title: string;
  /** Chicago wall clock, "YYYY-MM-DDTHH:MM". */
  start: string;
  category: string;
  /** Confirmed against a primary source (a league feed, a venue calendar). */
  verified?: boolean;
}

export interface FindingSide {
  id: string;
  title: string;
  /** "HH:MM" */
  at: string;
}

export interface Finding {
  kind: "duplicate" | "conflict";
  venue: string;
  day: string;
  category: string;
  minutesApart: number;
  a: FindingSide;
  b: FindingSide;
}

export interface ContradictionReport {
  duplicates: Finding[];
  conflicts: Finding[];
  /** Listings whose venue is a placeholder rather than a place. */
  placeholderVenues: { id: string; title: string; venue: string; day: string }[];
  /** Pairs skipped because the venue runs concurrent programming, with why. */
  skipped: { venue: string; pairs: number }[];
  /** One room spelled several ways. Its own bug, surfaced in its own right. */
  venueSpellings: { canonical: string; spellings: string[] }[];
}

// ── Rules ────────────────────────────────────────────────────────────────────

/**
 * How close two starts must be before one room can't hold both.
 *
 * Four hours. It has to be a window rather than an exact match, because the
 * case that started this — Yankees 18:40 beside Orioles 19:10 — is thirty
 * minutes apart, and an exact-time check sails straight past it. Four hours also
 * leaves a real matinee/evening pair alone: a 2 PM and a 7:30 PM performance are
 * 5.5 hours apart and both true.
 */
export const CLASH_WINDOW_MINUTES = 4 * 60;

/**
 * Venues that genuinely run several things at once, where an overlap is not a
 * contradiction: multi-stage houses, campuses, and rooms that programme an early
 * show and a late one.
 *
 * This list SUPPRESSES findings, so it stays short and every entry earns its
 * place. Skipped pairs are counted and reported rather than silently dropped —
 * an allowlist that hides its own effect is how a check quietly stops working.
 *
 * **KEYS ARE `roomKey` OUTPUT**, which is what the grouping uses, so one entry
 * covers every spelling of a room that roomKey folds together — "Ordway Concert
 * Hall", "Ordway Concert Hall (St Paul)" and "Ordway Center for the Performing
 * Arts – Concert Hall" are one key. A test asserts every key here is a roomKey
 * fixpoint; it was added because two entries carried hyphens and therefore could
 * never match anything under either normalizer.
 *
 * Suppressing a finding is the ONLY thing an entry here does — it cannot block a
 * write, unlike ROOM_ALIASES, which feeds the grouping itself and so reaches the
 * write-time dedupe gate. That asymmetry is why adding a spelling here is cheap
 * and adding one there is not.
 */
export const CONCURRENT_VENUES: Record<string, string> = {
  // Campuses: general admission runs alongside specific programming all day.
  "como park zoo conservatory": "zoo campus — admission runs alongside programmes",
  "minnesota zoo": "zoo campus",
  "minnesota state fair": "fairgrounds — dozens of simultaneous stages",
  "minnesota state fairgrounds": "fairgrounds — dozens of simultaneous stages",
  "nickelodeon universe mall of america": "indoor park inside a mall",
  "mall of america": "mall — concurrent events by design",
  "science museum of minnesota": "museum — exhibits plus programmes",
  "walker art center": "museum — galleries plus performances",
  "minneapolis institute of art": "museum — galleries plus programmes",
  // Multi-stage theatres.
  "chanhassen dinner theatres": "main stage plus the Studio Theatre",
  "guthrie theater": "Wurtele, McGuire and Dowling run concurrently",
  "childrens theatre company": "two stages",
  "ordway center for the performing arts": "Music Theater plus Concert Hall",
  // Regional parks and nature centres: hundreds of acres, so a drop-in table
  // and a guided session at 10 AM are not competing for one room. Added 14 Sep
  // 2026 after the Three Rivers listings were repointed from the park
  // district HEAD OFFICE to the parks they actually happen in — which is what
  // made these visible as same-venue pairs in the first place.
  "mississippi gateway regional park": "regional park — drop-in and guided programmes run together",
  "elm creek park reserve": "park reserve — several programme areas",
  "hyland lake park reserve": "park reserve — several programme areas",
  "carver park reserve": "park reserve — several programme areas",
  // These two carried hyphens until 3 Nov 2026 and so could never fire: norm()
  // turns a hyphen into a space and roomKey deletes it, so neither "crow-hassan
  // park reserve" nor "murphy-hanrehan park reserve" was reachable from any
  // venue string. Spelled as roomKey actually returns them.
  "crowhassan park reserve": "park reserve — several programme areas",
  "murphyhanrehan park reserve": "park reserve — several programme areas",
  "cleary lake regional park": "regional park — several programme areas",
  // A6 (7 Dec 2026): seven of the day's 21 clashes. The venue sweep names the
  // DISTRICT, not the park, so every Three Rivers programme on a day shares
  // one "room" that is really a park system of twenty-odd parks.
  "three rivers park district": "park system — programmes run at many parks",
  // A6: a planetarium show and an exhibit both listed at opening time (three
  // of the 21) — the same shape as the Science Museum above.
  "bell museum": "museum — exhibits plus planetarium shows",
  // Rooms that book an early show and a late one on the same night.
  // Matching is EXACT, so a venue string that names a specific room needs its
  // own entry. That is deliberate: "Guthrie Theater" is a three-stage complex,
  // but "Guthrie Theater – Wurtele Thrust Stage" is one room, and two shows in
  // it at 1 PM is a real finding we must not suppress.
  // "ordway concert hall" is DELIBERATELY ABSENT, and the reason is worth
  // keeping. The 17 Nov 2026 pair that prompted this change — two real
  // performances of Gravity and Other Myths at 10:00 and 12:00 — is reported as
  // a DUPLICATE, and an entry here only ever suppresses a CONFLICT (see the skip
  // below, which was moved after the duplicate test on 29 Sep precisely because
  // it had been swallowing both). So the entry would not silence that report.
  // What it WOULD do is suppress a genuine same-minute clash in a single hall,
  // where two different concerts at one time is physically impossible and so is
  // exactly the signal worth keeping — the five-row Ehnes cluster archived on
  // 3 Nov 2026 sat in this room. The Ordway CENTRE is exempt below, correctly:
  // that is a multi-room complex. One hall is not.
  // Bryant Lake Bowl programmes a 7pm show and a 9:30pm show most nights — the
  // same shape as Icehouse and Berlin below. Three keys because roomKey does NOT
  // fold these spellings together (the hyphen in "Bryant-Lake" survives as a
  // deleted character, giving "bryantlake"), and folding them in ROOM_ALIASES
  // would reach the write-time dedupe gate, which this does not.
  "bryant lake bowl theater": "early show and a late one most nights",
  "bryantlake bowl theater": "early show and a late one most nights",
  "bryant lake bowl": "early show and a late one most nights",
  "berlin": "early set, late set and an open jam most nights",
  "berlin minneapolis": "early set, late set and an open jam most nights",
  "icehouse": "early and late sets",
  "dakota jazz club": "two seatings a night",
  "crooners supper club": "multiple rooms, multiple seatings",
};

/**
 * Venue strings that name no place. "TBD" is not a venue; a listing carrying one
 * cannot be acted on by a reader, which makes it the same class of problem as an
 * invented time.
 */
const PLACEHOLDER_VENUE =
  /^(tbd|tba|various|various locations?|various venues?|multiple venues?|multiple locations?|citywide|metro wide|to be announced|n\/?a|unknown|online|virtual)$/;

const norm = (s: string) => foldTitle(s).replace(/\s+/g, " ").trim();

/**
 * Which physical ROOM a venue string names.
 *
 * `canonicalizeVenue` only folds spellings someone has written into
 * VENUE_ALIASES, so "Turf Club" and "Turf Club (St Paul)" stayed apart — and a
 * verified show at one spelling never met its duplicate at the other.
 *
 * A trailing parenthetical is stripped ONLY when it is a city. That restriction
 * is the whole point: "First Avenue & 7th St Entry (7th St Entry)" ends in a
 * parenthetical too, and there it names the OTHER ROOM. Folding the Entry into
 * the Mainroom would turn every Entry show into a phantom.
 *
 * This deliberately does not touch canonicalizeVenue itself, which feeds
 * event_key — editing that would re-key the database.
 */
const CITY_SUFFIX =
  /\s*\((?:st\.?\s*paul|saint\s*paul|minneapolis|mpls|minnesota|mn)\)\s*$/i;

/**
 * Spellings that name the SAME ROOM and survive both canonicalizeVenue and the
 * city strip: a building name restated in front of, or behind, the room name.
 * Keys and values are roomKey OUTPUT (already normalized, no punctuation).
 *
 * ATTESTED, not inferred. ordway.org's own events index prints the venue line
 * for each show as "Ordway Concert Hall" or "Ordway Music Theater" and
 * distinguishes the two room by room (read 29 Oct 2026). The long forms are an
 * agent's restatement of building + room, not a third and fourth room. Folding
 * on the identical pin would have been the tempting shortcut and is the exact
 * reasoning this project treats as dangerous: measured, a pin-only fold wrongly
 * merges 24 real published pairs to catch 6, and 22 of those 24 are one
 * building — First Avenue's mainroom against the 7th St Entry.
 *
 * WHY HERE AND NOT IN VENUE_ALIASES. That table feeds event_key. Adding these
 * four there re-keys 12 Ordway rows, and 7 of the new keys already belong to
 * another row, so the correction path would refuse them. The Xcel Energy Center
 * fold came out clean only because it shipped with a hand re-key of all 36 live
 * rows in the same session. roomKey touches no key: 0 of 5,084 event_keys move.
 *
 * WHAT IS DELIBERATELY ABSENT: the bare "ordway center for the performing arts"
 * (4 rows). It names no room — and it is an exact key in CONCURRENT_VENUES, so
 * folding either hall into it would suppress every finding at the building
 * instead of surfacing them. The two halls must stay apart for the same reason
 * the Entry must stay out of the mainroom: a 7:30 show in each is normal.
 */
export const ROOM_ALIASES: Record<string, string> = {
  "ordway center for the performing arts concert hall": "ordway concert hall",
  "ordway center for the performing arts music theater": "ordway music theater",
  "ordway music theater at ordway center for the performing arts": "ordway music theater",
  // The British -re, one row, and the Ordway spells it -er.
  "ordway music theatre": "ordway music theater",
};

export function roomKey(venue: string): string {
  const k = canonicalizeVenue(venue.replace(CITY_SUFFIX, ""));
  return ROOM_ALIASES[k] ?? k;
}

/** Words that carry no identity, so they must not make two titles look alike. */
const NOISE = new Set([
  "the", "a", "an", "and", "at", "in", "of", "on", "for", "with", "to",
  "event", "events", "show", "shows", "live", "night", "day", "weekend",
  "presents", "featuring", "feat", "special", "annual", "series",
]);

function tokens(title: string): Set<string> {
  return new Set(
    norm(title).split(" ").filter((t) => t && !NOISE.has(t) && t.length > 1),
  );
}

/**
 * Are these two titles plausibly the SAME event written twice?
 *
 * Deliberately conservative in the direction that matters: when unsure, we call
 * it a CONFLICT rather than a duplicate, because a conflict gets a human's
 * attention and a duplicate is comparatively benign. Calling a real conflict a
 * duplicate would file "two different bands in one room" under housekeeping.
 */
export function looksLikeSameEvent(
  a: string,
  b: string,
  venue = "",
  opts: { sameStart?: boolean } = {},
): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (na && na === nb) return true;

  // THE HEADLINER RULE. Two rows in one room at the SAME MINUTE, whose titles
  // open on the same distinctive word, are one event billed two ways. Five
  // were live on 29 Sep and none of the tests below caught any of them:
  // "Muna" / "MUNA - Gets So Hot Tour (with hemlocke springs)" (Palace),
  // "Amble" / "Amble with Vincent Lima" (First Avenue), two Zach Top rows,
  // two IAMJOY rows, two SPCO rows. The token ratios fail because a bare
  // headliner shares one word with a full billing that carries eight.
  //
  // The same-minute gate is what keeps this away from a SERIES: "Free Music
  // in the Parks - X" and "- Y" are different bands on one schedule, and a
  // schedule does not put two of them on at the same instant.
  //
  // It fires only when one title is ENTIRELY the opening of the other — the
  // bare headliner against its own full billing. A shared first word is not
  // enough: "Free Music in the Parks - The Roundabouts" and "- Hurricane
  // Blaze" share five, and are two bands. (The first draft of this used a
  // shared leading word plus the same minute, and the series test written
  // yesterday caught it immediately.)
  //
  // Deliberately leaves "Zach Top: Cold Beer Tour" against "Zach Top w/ Marty
  // Stuart" alone, because neither opens the other. Those now surface as
  // CONFLICTS instead, which is the honest answer: a human should look.
  // The test is CONTAINMENT OF MEANING, not of characters: every distinctive
  // word of the shorter title also appears in the longer one. "Walker Art
  // Center Free Thursday Night" against "Walker Free Thursday Night: Analog
  // Connections with Present Company" reduces to {free, thursday} inside
  // {free, thursday, analog, connections, present, company} — the ratio test
  // below scores that 0.33 and rejects it, which is how two of these stayed
  // invisible. (A character-prefix draft of this rule also missed it, because
  // the two titles do not start the same way.)
  //
  // The series case fails it cleanly: {free, music, parks, roundabouts} is not
  // inside {free, music, parks, hurricane, blaze} — the band is the word that
  // does not carry over.
  if (opts.sameStart && na && nb && na !== nb) {
    const va = tokens(venue);
    const strip = (t: string) => new Set([...tokens(t)].filter((w) => !va.has(w)));
    const [sa, sb] = [strip(a), strip(b)];
    const [small, big] = sa.size <= sb.size ? [sa, sb] : [sb, sa];
    if (small.size > 0 && [...small].every((t) => big.has(t)) && [...small].some((t) => t.length >= 4)) {
      return true;
    }
  }
  // One title containing the other whole ("Dan Israel" inside "Free Music in
  // the Parks – Dan Israel") is the commonest duplicate shape on this site.
  if (na.length >= 6 && nb.length >= 6 && (na.includes(nb) || nb.includes(na))) return true;

  // A SERIES is not a duplicate. "Free Music in the Parks – The Roundabouts"
  // and "Free Music in the Parks – Hurricane Blaze" are two different bands on
  // one bandshell schedule; the shared prefix is the series name and carries no
  // identity at all. When both titles open with the same run of words and what
  // follows has nothing in common, they are different events.
  const wa = na.split(" ").filter(Boolean);
  const wb = nb.split(" ").filter(Boolean);
  let i = 0;
  while (i < wa.length && i < wb.length && wa[i] === wb[i]) i++;
  if (i >= 2) {
    const restA = new Set(wa.slice(i).filter((t) => !NOISE.has(t) && t.length > 1));
    const restB = new Set(wb.slice(i).filter((t) => !NOISE.has(t) && t.length > 1));
    if (restA.size && restB.size && ![...restA].some((t) => restB.has(t))) return false;
  }

  // The VENUE NAME carries no identity either — it is already the grouping key.
  // Without this, "Walker Art Center – Dorothée Munyaneza: Tituba" and
  // "Moriah Evans … – Walker Art Center" look alike on the strength of the
  // building they share, and two unrelated performances read as one.
  const venueTokens = tokens(venue);
  const strip = (s: Set<string>) => new Set([...s].filter((t) => !venueTokens.has(t)));
  const ta = strip(tokens(a));
  const tb = strip(tokens(b));
  if (!ta.size || !tb.size) return false;
  const shared = [...ta].filter((t) => tb.has(t));
  if (!shared.some((t) => t.length >= 4)) return false;
  const smaller = Math.min(ta.size, tb.size);
  const larger = Math.max(ta.size, tb.size);
  // Both directions must agree. Requiring only the smaller side to be covered
  // would let a one-word title dissolve into any longer bill that contains it,
  // which is exactly how a genuine clash gets mislabelled as housekeeping.
  return shared.length / smaller >= 0.6 && shared.length / larger >= 0.4;
}

const minutesOf = (wall: string) =>
  Number(wall.slice(11, 13)) * 60 + Number(wall.slice(14, 16));

/**
 * Find every place the calendar disagrees with itself.
 *
 * Pure. Takes the rows, returns findings, changes nothing.
 */
export function findContradictions(rows: CalendarRow[]): ContradictionReport {
  const duplicates: Finding[] = [];
  const conflicts: Finding[] = [];
  const placeholderVenues: ContradictionReport["placeholderVenues"] = [];
  const skippedCount = new Map<string, number>();

  // Group by CANONICAL venue + Chicago day.
  //
  // This grouped on the raw venue string until 26 Aug, on the reasoning that two
  // spellings of one room are their own bug and folding them would hide it. That
  // reasoning cost more than it saved: "Turf Club (St Paul)" and "Turf Club" are
  // one room, so a verified show at one spelling and its duplicate at the other
  // never met, and the site showed the same gig twice with nothing to notice it.
  //
  // The fragmentation still gets surfaced — as `venueSpellings`, in its own
  // right — rather than being inferred from clashes that go missing.
  const groups = new Map<string, CalendarRow[]>();
  const spellingsByRoom = new Map<string, Set<string>>();
  for (const r of rows) {
    const day = r.start.slice(0, 10);
    if (PLACEHOLDER_VENUE.test(norm(r.venue))) {
      placeholderVenues.push({ id: r.id, title: r.title, venue: r.venue, day });
      continue; // a non-place can't clash with anything
    }
    const room = roomKey(r.venue);
    const seen = spellingsByRoom.get(room);
    if (seen) seen.add(r.venue);
    else spellingsByRoom.set(room, new Set([r.venue]));
    const key = `${room}|${day}`;
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }

  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    // The group key IS `roomKey|day`, so the exemption is looked up on the very
    // string the grouping used. Until 3 Nov 2026 this read CONCURRENT_VENUES
    // with norm(list[0].venue) instead, which is a different normalizer — it
    // turns punctuation into a space where roomKey deletes it, and it does not
    // strip the city suffix. So the allowlist was keyed on a raw spelling while
    // the grouping was keyed on a room, and an exemption only fired when the
    // group's FIRST row happened to carry the one spelling that had an entry.
    // Bryant Lake Bowl alone carries eight spellings in the data.
    const room = key.slice(0, key.lastIndexOf("|"));
    const day = key.slice(key.lastIndexOf("|") + 1);
    // Display the spelling the listings actually carry, not the folded key.
    const venue = list[0].venue;
    const concurrent = CONCURRENT_VENUES[room];

    const sorted = [...list].sort((x, y) => x.start.localeCompare(y.start));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        const apart = Math.abs(minutesOf(b.start) - minutesOf(a.start));
        if (apart > CLASH_WINDOW_MINUTES) continue;
        const kind = looksLikeSameEvent(a.title, b.title, venue, { sameStart: apart === 0 })
          ? "duplicate"
          : "conflict";

        // A6 (7 Dec 2026): a date-only row has no time, so it cannot clash
        // with anything — "both 00:00" was eight of the day's 21 clashes. Only
        // CONFLICTS are skipped; two date-only rows with one title are still a
        // duplicate worth reporting.
        if (kind === "conflict" && (isDateOnlyWallClock(a.start) || isDateOnlyWallClock(b.start))) {
          skippedCount.set(venue, (skippedCount.get(venue) ?? 0) + 1);
          continue;
        }

        // A concurrent venue runs different things side by side, so a CONFLICT
        // there is expected. A DUPLICATE is not, and until 29 Sep this skip ran
        // before the line above and swallowed both — which is why three of the
        // live duplicate pairs sat at the Walker and Como with the panel
        // reporting zero. The comment below always said "only conflicts".
        if (concurrent && kind === "conflict") {
          skippedCount.set(venue, (skippedCount.get(venue) ?? 0) + 1);
          continue;
        }

        // Two DIFFERENT things, both confirmed against a primary source, are not
        // a contradiction — they are a room that runs concurrent programming and
        // we simply hadn't noticed. The Turf Club books three acts some nights;
        // Fine Line follows a show with a club night. The venue's own calendar
        // says so, so the calendar isn't disagreeing with itself.
        //
        // This is what keeps CONCURRENT_VENUES from growing forever: every venue
        // we bring under a primary source stops needing an entry. It suppresses
        // only conflicts — two verified rows with near-identical titles are still
        // worth reporting as a duplicate.
        // ...unless they start on the SAME MINUTE. One room cannot begin two
        // different things at one instant, however well sourced each is, so
        // the escape below stops at apart === 0. That is what keeps the Zach
        // Top, IAMJOY and SPCO pairs visible now that they are conflicts.
        if (apart > 0 && kind === "conflict" && a.verified && b.verified) {
          skippedCount.set(venue, (skippedCount.get(venue) ?? 0) + 1);
          continue;
        }

        const finding: Finding = {
          kind,
          venue,
          day,
          category: a.category,
          minutesApart: apart,
          a: { id: a.id, title: a.title, at: a.start.slice(11, 16) },
          b: { id: b.id, title: b.title, at: b.start.slice(11, 16) },
        };
        (kind === "duplicate" ? duplicates : conflicts).push(finding);
      }
    }
  }

  const order = (f: Finding) => f.day + f.venue;
  duplicates.sort((x, y) => order(x).localeCompare(order(y)));
  // Conflicts first by how tight the clash is — same minute is the least
  // deniable — then by date.
  conflicts.sort((x, y) => x.minutesApart - y.minutesApart || order(x).localeCompare(order(y)));

  const venueSpellings = [...spellingsByRoom]
    .filter(([, set]) => set.size > 1)
    .map(([canonical, set]) => ({ canonical, spellings: [...set].sort() }))
    .sort((a, b) => a.canonical.localeCompare(b.canonical));

  return {
    duplicates,
    conflicts,
    venueSpellings,
    placeholderVenues: placeholderVenues.sort((p, q) => p.day.localeCompare(q.day)),
    skipped: [...skippedCount]
      .map(([venue, pairs]) => ({ venue, pairs }))
      .sort((p, q) => q.pairs - p.pairs),
  };
}

// ── Placeholder titles ───────────────────────────────────────────────────────

/**
 * A LISTING THAT NAMES NOTHING.
 *
 * "Turf Club Show (Sep 3)" was sitting on the site beside the real, verified
 * "Clung Tight". "Hopkins Center for the Arts – Concert (September)" beside
 * "John Jorgenson Quintet". The research agents write these when they can tell a
 * venue has SOMETHING on but not what — a listing that survives every existing
 * check because its date, venue and time are all perfectly valid.
 *
 * The self-check only caught them by luck, when a real listing happened to land
 * in the same room at the same hour. This finds them directly.
 *
 * THE TEST: strip the venue name, the date, and generic event nouns. Whatever is
 * left is what the title actually tells a reader. If nothing is left, it tells
 * them nothing.
 */

/**
 * TIER A — nouns that stand in for an event name. "Show", "Concert", "Event".
 * One of these must be PRESENT for a title to be called a placeholder, and that
 * requirement is what keeps venue-named events safe.
 *
 * Half the Twin Cities' best listings are named after the place they happen:
 * "Mill City Farmers Market", "Dead End Hayride", "Trail of Terror",
 * "Sever's Fall Festival". Strip the venue words from those and nothing is left
 * either — but nothing is left because the venue name IS the event name, not
 * because the title is empty. Requiring a Tier A noun separates
 * "Turf Club Show (Sep 3)", which names nothing, from "Dead End Hayride", which
 * names everything it needs to.
 */
const PLACEHOLDER_NOUNS = new Set([
  "show", "shows", "concert", "concerts", "event", "events",
  "performance", "performances", "game", "games", "match", "gig", "session",
]);

/**
 * TIER B — qualifiers. Stripped before judging, but never a reason on their own.
 * "Scream Town — Opening Night" and "Utepils Brewing Friday Night Live" are real
 * recurring events; the qualifier modifies a name rather than replacing one.
 * "General Admission" lives here too: a zoo being open is a thin listing, but it
 * is a deliberate one, not an agent's guess.
 */
const GENERIC_QUALIFIERS = new Set([
  "live", "music", "early", "late", "evening", "afternoon", "morning", "matinee",
  "home", "away", "regular", "season", "opener", "opening", "final", "tickets",
  "presents", "featuring", "general", "admission", "daily", "visit", "visits",
  "set", "sets", "doors", "series",
]);

const MONTHS_AND_DAYS = new Set([
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
  "weekend", "weekday", "today", "tonight", "tomorrow",
]);

/**
 * Markers that announce a placeholder outright — a bracketed slot, or a "vs."
 * with nobody on the other side of it.
 */
// The bracket clause is narrow ON PURPOSE. A bare /\[[^\]]*\]/ flags the Walker's
// "Moriah Evans: }[…/+*^%<>€£¥$&@!!!^^^]{" and a Lara Somogyi piece called
// "a [time] pattern" — real works whose titles contain punctuation. Only a
// bracket that names an unfilled SLOT counts.
const EXPLICIT_PLACEHOLDER =
  /\[[^\]]*\b(opponent|tbd|tba|team|artist|performer|headliner|act|title|name)\b[^\]]*\]|\b(tbd|tba|to be announced|to be confirmed)\b|\bopponent\b/i;

export interface PlaceholderTitle {
  id: string;
  title: string;
  venue: string;
  day: string;
  category: string;
  reason: "explicit" | "names nothing";
}

/**
 * Does this title name an actual event, once the things every listing already
 * carries are taken away?
 *
 * Conservative: a single distinctive word is enough to pass. "Open Jam" keeps
 * "jam"; "Museum Nights" at the Science Museum keeps "nights". The aim is to
 * catch titles with NOTHING left, not to judge whether a name is a good one.
 */
/**
 * Grammar words only. Deliberately NOT the NOISE set used by the duplicate
 * matcher: that one discards "show", "event" and "live" as meaningless, which is
 * right when comparing two titles and exactly wrong here — those words are the
 * entire signal we are looking for.
 */
const CONNECTORS = new Set([
  "the", "a", "an", "and", "at", "in", "of", "on", "for", "with", "to", "by",
  "from", "this", "that", "its",
]);

const wordsOf = (s: string) => foldTitle(s).split(" ").filter((t) => t.length > 1);

export function isPlaceholderTitle(title: string, venue = ""): boolean {
  if (EXPLICIT_PLACEHOLDER.test(title)) return true;
  const words = wordsOf(title);
  // No stand-in noun, no verdict — see PLACEHOLDER_NOUNS.
  if (!words.some((t) => PLACEHOLDER_NOUNS.has(t))) return false;
  const venueWords = new Set(wordsOf(venue));
  const rest = words.filter(
    (t) =>
      !venueWords.has(t) &&
      !PLACEHOLDER_NOUNS.has(t) &&
      !GENERIC_QUALIFIERS.has(t) &&
      !MONTHS_AND_DAYS.has(t) &&
      !CONNECTORS.has(t) &&
      !/^\d+(st|nd|rd|th)?$/.test(t),
  );
  return rest.length === 0;
}

export function findPlaceholderTitles(rows: CalendarRow[]): PlaceholderTitle[] {
  const out: PlaceholderTitle[] = [];
  for (const r of rows) {
    if (EXPLICIT_PLACEHOLDER.test(r.title)) {
      out.push({ ...pick(r), reason: "explicit" });
    } else if (isPlaceholderTitle(r.title, r.venue)) {
      out.push({ ...pick(r), reason: "names nothing" });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

function pick(r: CalendarRow) {
  return {
    id: r.id,
    title: r.title,
    venue: r.venue,
    day: r.start.slice(0, 10),
    category: r.category,
  };
}

/**
 * One line per finding, for the ops digest and the CLI. Kept here so the email
 * and the terminal can never drift into describing the same finding differently.
 */
export function formatFinding(f: Finding): string {
  const when = f.minutesApart === 0 ? `both ${f.a.at}` : `${f.a.at} vs ${f.b.at}`;
  return `${f.day} · ${f.venue} (${when}): "${trim(f.a.title)}" / "${trim(f.b.title)}"`;
}

function trim(s: string, n = 44): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/**
 * Which incoming rows are already on the calendar under another name.
 *
 * The self-check found these every week and the upsert kept re-creating them,
 * because the two used different definitions of "duplicate": the upsert's SQL
 * gate is `similarity(title_a, title_b) > 0.6`, a trigram score that collapses
 * when one title is much longer than the other. "JOURNEY" against "Journey:
 * The Final Frontier Tour" scores nowhere near 0.6, so three copies of one
 * concert went live across three consecutive Mondays. `looksLikeSameEvent`
 * reads both as one event, and always did — it was simply downstream of the
 * damage.
 *
 * So this reuses `findContradictions` outright rather than restating the rule.
 * A second implementation of "same event" is exactly how the two drifted apart
 * in the first place. Room folding, the four-hour window, the series guard and
 * the concurrent-venue exemptions all come along for free, and anything that
 * improves the panel improves the gate on the same commit.
 *
 * Returns incoming id -> the live row it duplicates. An incoming row that
 * duplicates ANOTHER incoming row maps to that one instead, so a single batch
 * carrying both spellings cannot seed the pair it is about to be blamed for.
 */
export function findIncomingDuplicates(
  live: CalendarRow[],
  incoming: CalendarRow[],
): Map<string, FindingSide> {
  if (incoming.length === 0) return new Map();
  const isIncoming = new Set(incoming.map((r) => r.id));
  const dups = findContradictions([...live, ...incoming]).duplicates;
  const out = new Map<string, FindingSide>();

  // Pass 1: incoming rows that duplicate something already on the calendar.
  // These run first so the recorded keeper is always a row that survives — a
  // trail that says "blocked X because Y" is worthless when Y was blocked too.
  for (const f of dups) {
    const aNew = isIncoming.has(f.a.id);
    const bNew = isIncoming.has(f.b.id);
    if (aNew === bNew) continue; // both live (the panel's problem) or both new (pass 2)
    const [blocked, kept] = aNew ? [f.a, f.b] : [f.b, f.a];
    if (!out.has(blocked.id)) out.set(blocked.id, kept);
  }

  // Pass 2: one batch carrying both spellings of the same event. Groups are
  // sorted by start, so `a` is the earlier and it keeps the slot — unless it
  // is itself blocked, in which case neither is a keeper and pass 1 has
  // already dealt with whichever of them a live row matched.
  for (const f of dups) {
    if (!isIncoming.has(f.a.id) || !isIncoming.has(f.b.id)) continue;
    if (out.has(f.a.id) || out.has(f.b.id)) continue;
    out.set(f.b.id, f.a);
  }
  return out;
}
