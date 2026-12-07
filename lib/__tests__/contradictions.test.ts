import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  findContradictions,
  roomKey,
  ROOM_ALIASES,
  findIncomingDuplicates,
  looksLikeSameEvent,
  formatFinding,
  CLASH_WINDOW_MINUTES,
  CONCURRENT_VENUES,
  isPlaceholderTitle,
  findPlaceholderTitles,
  type CalendarRow,
} from "../contradictions";
import { computeEventKey } from "../event-key";
import { canonicalizeVenue } from "../canonicalize";

/**
 * Cases taken from the real calendar on 22 Aug 2026, plus the September 2026
 * Target Field pair that started all of this.
 */

const row = (
  id: string,
  venue: string,
  start: string,
  title: string,
  category = "music",
): CalendarRow => ({ id, venue, start, title, category });

describe("the case this exists for", () => {
  it("catches the Target Field pair that no feed was needed to disprove", () => {
    // 14 Sep 2026: the site showed a real Yankees game at 6:40 and a fictional
    // Orioles game at 7:10, same stadium. Thirty minutes apart, so an
    // exact-time check would have sailed straight past it.
    const r = findContradictions([
      row("a", "Target Field", "2026-09-14T18:40", "Minnesota Twins vs. New York Yankees", "sports"),
      row("b", "Target Field", "2026-09-14T19:10", "Minnesota Twins vs. Baltimore Orioles (Game 1)", "sports"),
    ]);
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0]).toMatchObject({ venue: "Target Field", day: "2026-09-14", minutesApart: 30 });
    expect(r.duplicates).toEqual([]);
  });

  it("catches three different acts in one room on one night", () => {
    // First Avenue, 14 Sep: Kamelot is the real show; Larry Fleet and The
    // Rapture are not. Three rows, three pairs, all conflicts.
    const r = findContradictions([
      row("a", "First Avenue", "2026-09-14T19:00", "Kamelot"),
      row("b", "First Avenue", "2026-09-14T20:00", "Larry Fleet"),
      row("c", "First Avenue", "2026-09-14T20:00", "The Rapture"),
    ]);
    expect(r.conflicts).toHaveLength(3);
    // Tightest clash first — the two at the same minute are least deniable.
    expect(r.conflicts[0].minutesApart).toBe(0);
  });
});

describe("duplicate vs conflict — two different jobs", () => {
  it("calls one title containing the other a duplicate", () => {
    const r = findContradictions([
      row("a", "Lake Harriet Bandshell", "2026-09-04T19:30", "Dan Israel"),
      row("b", "Lake Harriet Bandshell", "2026-09-04T19:30", "Free Music in the Parks – Dan Israel"),
    ]);
    expect(r.duplicates).toHaveLength(1);
    expect(r.conflicts).toEqual([]);
  });

  it("files an ABBREVIATED duplicate under conflict — the known cost of erring safe", () => {
    // The real Allianz Field pair. These are one match written two ways, but
    // "MNUFC vs. LA Galaxy" and "Minnesota United FC vs. Los Angeles Galaxy"
    // share only "galaxy" once the abbreviations are expanded, so the matcher
    // can't tell. It lands in `conflicts`, which is the direction we chose: a
    // human reads conflicts, glances at these two, and resolves it in seconds.
    // Calling it a duplicate on thin evidence is what would be dangerous.
    const r = findContradictions([
      row("a", "Allianz Field", "2026-09-19T19:30", "MNUFC vs. LA Galaxy", "sports"),
      row("b", "Allianz Field", "2026-09-19T19:30", "Minnesota United FC vs. Los Angeles Galaxy", "sports"),
    ]);
    expect(r.conflicts).toHaveLength(1);
    expect(r.duplicates).toEqual([]);
  });

  it("calls two genuinely different shows a conflict", () => {
    const r = findContradictions([
      row("a", "Hopkins Center for the Arts", "2026-09-01T20:00", "John Jorgenson Quintet"),
      row("b", "Hopkins Center for the Arts", "2026-09-01T20:00", "Ruthie Foster"),
    ]);
    expect(r.conflicts).toHaveLength(1);
  });

  it("errs toward CONFLICT when it can't tell — a conflict gets read, a duplicate doesn't", () => {
    const r = findContradictions([
      row("a", "Fitzgerald Theater", "2026-10-08T19:30", "Fitzgerald Theater Concert Event"),
      row("b", "Fitzgerald Theater", "2026-10-08T20:00", "ZOSO — The Ultimate LED ZEPPELIN Experience"),
    ]);
    expect(r.conflicts).toHaveLength(1);
  });
});

describe("looksLikeSameEvent", () => {
  it("matches identical and contained titles", () => {
    expect(looksLikeSameEvent("Apple Festival at Carpenter Nature Center", "Apple Festival at Carpenter Nature Center")).toBe(true);
    expect(looksLikeSameEvent("Dan Israel", "Free Music in the Parks – Dan Israel")).toBe(true);
    expect(looksLikeSameEvent("Fulton Oktoberfest – Weekend 2", "Fulton Brewery Oktoberfest – Weekend 2")).toBe(true);
  });

  it("does not match two different acts", () => {
    expect(looksLikeSameEvent("Kamelot", "Larry Fleet")).toBe(false);
    expect(looksLikeSameEvent("Guys and Dolls", "Irving Berlin's White Christmas")).toBe(false);
    expect(looksLikeSameEvent("John Jorgenson Quintet", "Ruthie Foster")).toBe(false);
  });

  it("refuses to let a short title dissolve into a longer one", () => {
    // Both directions must agree, so a single shared word in a long bill is not
    // enough to file a real clash under housekeeping.
    expect(looksLikeSameEvent("Sugar", "Fall Harvest Sugar Beet Festival and Parade Day")).toBe(false);
  });

  it("a SERIES is not a duplicate — same prefix, different act", () => {
    // The Lake Harriet bandshell runs "Free Music in the Parks" all summer. Three
    // of these were being filed as duplicates of each other and would have had a
    // real, distinct concert archived.
    expect(looksLikeSameEvent(
      "Free Music in the Parks – The Roundabouts",
      "Free Music in the Parks – Hurricane Blaze",
    )).toBe(false);
    expect(looksLikeSameEvent(
      "First Free Sunday — Minnesota Children's Museum",
      "First Free Sunday – Securian Financial",
    )).toBe(false);
  });

  it("…but the same act with and without the series prefix still is one", () => {
    expect(looksLikeSameEvent("Dan Israel", "Free Music in the Parks – Dan Israel")).toBe(true);
    expect(looksLikeSameEvent(
      "Free Music in the Parks – Dred I Dread",
      "Free Music in the Parks – Dred I Dread",
    )).toBe(true);
  });

  it("ignores the venue's own name inside a title", () => {
    // Two unrelated performances at the Walker looked alike purely on the
    // strength of the building they share.
    expect(looksLikeSameEvent(
      "Walker Art Center – Dorothée Munyaneza: Tituba",
      "Moriah Evans – Walker Art Center",
      "Walker Art Center – McGuire Theater",
    )).toBe(false);
    // The same two titles with no venue supplied would have matched.
    expect(looksLikeSameEvent(
      "Walker Art Center – Dorothée Munyaneza: Tituba",
      "Moriah Evans – Walker Art Center",
    )).toBe(true);
  });

  it("ignores accents, punctuation and filler words", () => {
    expect(looksLikeSameEvent("Altın Gün", "ALTIN GUN!")).toBe(true);
    expect(looksLikeSameEvent("The Show Night Live", "Show Live Night")).toBe(false); // all filler, no identity
  });
});

describe("the four-hour window", () => {
  it("leaves a real matinee and evening performance alone", () => {
    const r = findContradictions([
      row("a", "Guthrie Theater – Wurtele Thrust Stage", "2026-09-23T13:00", "Waiting for Godot – Matinee", "arts"),
      row("b", "Guthrie Theater – Wurtele Thrust Stage", "2026-09-23T19:30", "Waiting for Godot", "arts"),
    ]);
    expect(r.conflicts).toEqual([]);
    expect(r.duplicates).toEqual([]);
  });

  it("leaves an early show and a late one alone", () => {
    const r = findContradictions([
      row("a", "Parkway Theater", "2026-09-04T16:30", "Early Show"),
      row("b", "Parkway Theater", "2026-09-04T21:00", "Late Night Set"),
    ]);
    expect(r.conflicts).toEqual([]);
  });

  it("is exactly four hours", () => {
    expect(CLASH_WINDOW_MINUTES).toBe(240);
    const at = (t: string) => findContradictions([
      row("a", "V", `2026-09-04T19:00`, "One"),
      row("b", "V", `2026-09-04T${t}`, "Two"),
    ]).conflicts.length;
    expect(at("23:00")).toBe(1); // 240 minutes — still a clash
    expect(at("23:01")).toBe(0); // 241 — out of scope
  });

  it("never pairs across days", () => {
    const r = findContradictions([
      row("a", "First Avenue", "2026-09-14T22:00", "One Band"),
      row("b", "First Avenue", "2026-09-15T01:00", "Another Band"),
    ]);
    expect(r.conflicts).toEqual([]);
  });
});

describe("venues that really do run several things at once", () => {
  it("skips them — and says so, rather than dropping them silently", () => {
    const r = findContradictions([
      row("a", "Como Park Zoo & Conservatory", "2026-09-03T10:00", "General Admission", "family"),
      row("b", "Como Park Zoo & Conservatory", "2026-09-03T10:00", "Little Explorers Thursday", "family"),
    ]);
    expect(r.conflicts).toEqual([]);
    expect(r.duplicates).toEqual([]);
    expect(r.skipped).toEqual([{ venue: "Como Park Zoo & Conservatory", pairs: 1 }]);
  });

  it("matches the allowlist through punctuation and case", () => {
    const r = findContradictions([
      row("a", "CHANHASSEN DINNER THEATRES", "2026-10-24T18:00", "Guys and Dolls", "arts"),
      row("b", "CHANHASSEN DINNER THEATRES", "2026-10-24T18:00", "Irving Berlin's White Christmas", "arts"),
    ]);
    expect(r.conflicts).toEqual([]);
    expect(r.skipped[0].pairs).toBe(1);
  });

  it("every allowlist key is a roomKey fixpoint — or it can never match", () => {
    // The lookup is CONCURRENT_VENUES[roomKey], so a key that roomKey would
    // rewrite is unreachable. Two were: "crow-hassan park reserve" and
    // "murphy-hanrehan park reserve" carried hyphens, which roomKey deletes and
    // the old norm() turned into a space, so neither matched under EITHER
    // normalizer. They had been inert since the day they were added.
    for (const key of Object.keys(CONCURRENT_VENUES)) {
      expect(roomKey(key), `"${key}" is not reachable — roomKey gives "${roomKey(key)}"`).toBe(key);
    }
  });

  it("the park reserves with hyphenated names are reachable now", () => {
    expect(CONCURRENT_VENUES[roomKey("Crow-Hassan Park Reserve")]).toBeTruthy();
    expect(CONCURRENT_VENUES[roomKey("Murphy-Hanrehan Park Reserve")]).toBeTruthy();
  });

  it("a city suffix no longer costs a venue its exemption", () => {
    // THE BUG. The allowlist was read with norm(venue), which keeps the city
    // suffix, while the grouping used roomKey, which strips it. So
    // "Walker Art Center" was exempt and "Walker Art Center (Minneapolis)" —
    // the same campus, a spelling the data carries for other venues — was not.
    const r = findContradictions([
      row("a", "Walker Art Center (Minneapolis)", "2026-11-12T10:00", "Abbas Akhavan: Variations on a Garden", "arts"),
      row("b", "Walker Art Center (Minneapolis)", "2026-11-12T10:00", "Walker Design Triennial: Beyond Matter", "arts"),
    ]);
    expect(r.conflicts).toEqual([]);
    expect(r.skipped[0].pairs).toBe(1);
  });

  it("the exemption no longer depends on which spelling sorts first", () => {
    // One group, two spellings of one room. Under the old rule the allowlist was
    // read from list[0].venue, so the same two listings were exempt or not
    // depending on insertion order. Both orders must now be exempt.
    const spellings = ["Mall of America", "Mall of America (Minneapolis)"];
    for (const [first, second] of [spellings, [...spellings].reverse()]) {
      const r = findContradictions([
        row("a", first, "2026-11-26T10:00", "The Santa Experience", "family"),
        row("b", second, "2026-11-26T10:00", "Festival of Trees", "family"),
      ]);
      expect(r.conflicts, `first spelling: ${first}`).toEqual([]);
    }
  });

  it("Bryant Lake Bowl's early and late shows stop being a clash", () => {
    // The real 27 Nov 2026 double bill, from the venue's own page: the cabaret
    // at 7:00 PM and the puppet show at 9:30 PM. Reported as a clash until this
    // change because no spelling of the room had an entry.
    const r = findContradictions([
      row("a", "Bryant Lake Bowl & Theater", "2026-11-27T19:00", "A Very Carey Christmas Cabaret", "arts"),
      row("b", "Bryant Lake Bowl & Theater", "2026-11-27T21:30", "That Felt Good – Weekly Puppet Variety Show", "arts"),
    ]);
    expect(r.conflicts).toEqual([]);
    expect(r.skipped[0].pairs).toBe(1);
  });

  it("…through the hyphen spelling too, which roomKey does NOT fold", () => {
    // "Bryant-Lake Bowl" normalizes to "bryantlake" (roomKey deletes the hyphen)
    // and is a separate key on purpose: folding it in ROOM_ALIASES would reach
    // the grouping, and therefore the write-time dedupe gate, which an entry
    // here cannot.
    const r = findContradictions([
      row("a", "Bryant-Lake Bowl & Theater", "2026-11-06T19:00", "I Probably Shouldn't Tell You This", "arts"),
      row("b", "Bryant-Lake Bowl & Theater", "2026-11-06T21:30", "That Felt Good", "arts"),
    ]);
    expect(r.conflicts).toEqual([]);
  });

  it("an exempt venue still reports a DUPLICATE — the 29 Sep protection holds", () => {
    // The skip covers conflicts only. It used to run before the duplicate test
    // and swallowed both, which is how three live duplicate pairs sat at the
    // Walker and Como while the panel reported zero.
    const r = findContradictions([
      row("a", "Bryant Lake Bowl & Theater", "2026-11-27T19:00", "A Very Carey Christmas Cabaret", "arts"),
      row("b", "Bryant Lake Bowl & Theater", "2026-11-27T19:00", "A Very Carey Christmas Cabaret", "arts"),
    ]);
    expect(r.duplicates).toHaveLength(1);
  });

  it("one hall is NOT a concurrent venue, however many shows it runs in a day", () => {
    // "ordway concert hall" is deliberately not an entry. Two different concerts
    // at one minute in one hall is physically impossible, so it is exactly the
    // finding worth keeping — the five-row Ehnes cluster archived on 3 Nov 2026
    // was in this room. The Ordway CENTRE is exempt, correctly: it has two halls.
    expect(CONCURRENT_VENUES[roomKey("Ordway Concert Hall")]).toBeUndefined();
    expect(CONCURRENT_VENUES[roomKey("Ordway Center for the Performing Arts")]).toBeTruthy();
    const r = findContradictions([
      row("a", "Ordway Concert Hall", "2026-11-10T19:30", "Schubert Club Presents", "music"),
      row("b", "Ordway Concert Hall (St Paul)", "2026-11-10T19:30", "Minnesota Opera Gala", "music"),
    ]);
    expect(r.conflicts).toHaveLength(1);
  });

  it("every allowlist entry carries a reason", () => {
    for (const [venue, why] of Object.entries(CONCURRENT_VENUES)) {
      expect(why.length, `${venue} needs a justification`).toBeGreaterThan(8);
    }
  });
});

describe("placeholder venues", () => {
  it("flags a listing whose venue names no place", () => {
    const r = findContradictions([
      row("a", "TBD", "2026-09-11T00:00", "Carver Steamboat Days", "festival"),
      row("b", "Various Locations", "2026-09-11T00:00", "St. Paul Oktoberfest", "festival"),
    ]);
    expect(r.placeholderVenues.map((p) => p.title)).toEqual(["Carver Steamboat Days", "St. Paul Oktoberfest"]);
    // A non-place cannot clash with anything, so it produces no pair findings.
    expect(r.conflicts).toEqual([]);
  });

  it("leaves real venues alone", () => {
    const r = findContradictions([row("a", "Turf Club", "2026-09-04T19:00", "Red Desert")]);
    expect(r.placeholderVenues).toEqual([]);
  });
});

describe("placeholder titles — listings that name no event", () => {
  const ph = (title: string, venue = "") => isPlaceholderTitle(title, venue);

  it("catches the class the self-check only found by luck", () => {
    // Each of these was live, beside a real show, with a perfectly valid date,
    // venue and time — invisible to every other check.
    expect(ph("Turf Club Show (Sep 3)", "Turf Club")).toBe(true);
    expect(ph("Show (Aug 26)", "Amsterdam Bar and Hall (St Paul)")).toBe(true);
    expect(ph("Live Show – Berlin Minneapolis", "Berlin (Minneapolis)")).toBe(true);
    expect(ph("Early Evening Show (Sep 4)", "Berlin (Minneapolis)")).toBe(true);
    expect(ph("Concert at Ordway Concert Hall (The Ordway Presents)", "Ordway Concert Hall")).toBe(true);
    expect(ph("Hopkins Center for the Arts – Concert (September 26)", "Hopkins Center for the Arts")).toBe(true);
    expect(ph("Fitzgerald Theater Concert Event", "Fitzgerald Theater")).toBe(true);
    expect(ph("Bloomington Center for the Arts – Performance Series", "Bloomington Center for the Arts")).toBe(true);
  });

  it("spares events whose NAME is the venue's name", () => {
    // The false-positive class, and the reason a Tier A noun must be present.
    // Strip the venue words from these and nothing is left either — but that is
    // because the venue name IS the event name.
    expect(ph("Mill City Farmers Market (Saturday Market)", "Mill City Farmers Market")).toBe(false);
    expect(ph("Dead End Hayride", "Dead End Hayride")).toBe(false);
    expect(ph("Trail of Terror", "Trail of Terror Grounds")).toBe(false);
    expect(ph("Sever's Fall Festival (Weekend V)", "Sever's Fall Festival Grounds")).toBe(false);
    expect(ph("Scream Town — Opening Night 2026", "Scream Town")).toBe(false);
    expect(ph("Utepils Brewing Friday Night Live", "Utepils Brewing")).toBe(false);
    expect(ph("Minnesota Zoo – Daily General Admission", "Minnesota Zoo")).toBe(false);
  });

  it("spares a real event that merely contains a generic word", () => {
    expect(ph("Como Zoo & Conservatory Fall Flower Show (General Admission)", "Como Park Zoo & Conservatory")).toBe(false);
    expect(ph("Museum Nights", "Science Museum of Minnesota")).toBe(false);
    expect(ph("Late Night Lounge – DJ Set", "Berlin (Minneapolis)")).toBe(false);
    expect(ph("Emo Nite", "Fine Line")).toBe(false);
  });

  it("catches an unfilled slot outright", () => {
    expect(ph("Minnesota United FC vs. [Western Conference Opponent]", "Allianz Field")).toBe(true);
    expect(ph("Minnesota Gophers Football vs. Big Ten Opponent", "Huntington Bank Stadium")).toBe(true);
    expect(ph("Headliner TBA", "First Avenue")).toBe(true);
  });

  it("does NOT treat punctuation in a real title as an unfilled slot", () => {
    // The Walker programmes a piece literally called "}[…/+*^%<>€£¥$&@!!!^^^]{",
    // and a Lara Somogyi work called "a [time] pattern". A bare bracket rule
    // flags both. Only a bracket naming a SLOT counts.
    expect(ph("Moriah Evans: }[…/+*^%<>€£¥$&@!!!^^^]{", "Walker Art Center – McGuire Theater")).toBe(false);
    expect(ph("Minneapolis Premiere: Lara Somogyi – 'a [time] pattern'", "Berlin (Minneapolis)")).toBe(false);
  });

  it("reports what it found, sorted by day, with the reason", () => {
    const found = findPlaceholderTitles([
      row("a", "Turf Club", "2026-09-05T20:00", "Turf Club Show (Sep 5)"),
      row("b", "Turf Club", "2026-09-03T20:00", "Clung Tight"),
      row("c", "Allianz Field", "2026-09-19T19:30", "MNUFC vs. Opponent", "sports"),
    ]);
    expect(found.map((f) => f.title)).toEqual(["Turf Club Show (Sep 5)", "MNUFC vs. Opponent"]);
    expect(found[0].reason).toBe("names nothing");
    expect(found[1].reason).toBe("explicit");
  });

  it("an empty calendar finds nothing", () => {
    expect(findPlaceholderTitles([])).toEqual([]);
  });
});

describe("grouping", () => {
  it("folds a CITY qualifier — two spellings are one room", () => {
    // This used to assert the opposite, on the reasoning that fragmentation is
    // its own bug and folding would hide it. That cost more than it saved: a
    // verified show at "Turf Club (St Paul)" never met its duplicate at "Turf
    // Club", and the site showed one gig twice with nothing to notice it.
    const r = findContradictions([
      row("a", "Turf Club", "2026-09-04T19:00", "Red Desert"),
      row("b", "Turf Club (St Paul)", "2026-09-04T19:00", "Something Else"),
    ]);
    expect(r.conflicts).toHaveLength(1);
  });

  it("does NOT fold a parenthetical that names a different ROOM", () => {
    // The hazard the city-only restriction exists for. The Entry and the
    // Mainroom share a building and a door; folding them would make every Entry
    // show a phantom of whatever the Mainroom was doing.
    const r = findContradictions([
      row("a", "First Avenue & 7th St Entry", "2026-09-04T20:00", "Big Touring Act"),
      row("b", "First Avenue & 7th St Entry (7th St Entry)", "2026-09-04T20:00", "Small Local Band"),
    ]);
    expect(r.conflicts).toEqual([]);
  });

  it("reports the spelling variants in their own right", () => {
    const r = findContradictions([
      row("a", "Turf Club", "2026-09-04T19:00", "Red Desert"),
      row("b", "Turf Club (St Paul)", "2026-09-11T19:00", "Another Band"),
    ]);
    expect(r.venueSpellings).toEqual([
      { canonical: "turf club", spellings: ["Turf Club", "Turf Club (St Paul)"] },
    ]);
  });

  it("says nothing when a room is spelled one way", () => {
    const r = findContradictions([row("a", "Turf Club", "2026-09-04T19:00", "Red Desert")]);
    expect(r.venueSpellings).toEqual([]);
  });

  it("a lone event at a venue is never a finding", () => {
    expect(findContradictions([row("a", "First Avenue", "2026-09-14T20:00", "Kamelot")]).conflicts).toEqual([]);
  });

  it("handles an empty calendar", () => {
    const r = findContradictions([]);
    expect(r).toEqual({
      duplicates: [], conflicts: [], placeholderVenues: [], skipped: [], venueSpellings: [],
    });
  });
});

describe("formatFinding", () => {
  it("says 'both' when the clash is on the same minute", () => {
    const r = findContradictions([
      row("a", "First Avenue", "2026-09-14T20:00", "Larry Fleet"),
      row("b", "First Avenue", "2026-09-14T20:00", "The Rapture"),
    ]);
    expect(formatFinding(r.conflicts[0])).toBe(
      '2026-09-14 · First Avenue (both 20:00): "Larry Fleet" / "The Rapture"',
    );
  });

  it("shows both clocks when they differ, and trims long titles", () => {
    const r = findContradictions([
      row("a", "Target Field", "2026-09-14T18:40", "Minnesota Twins vs. New York Yankees", "sports"),
      row("b", "Target Field", "2026-09-14T19:10", "Minnesota Twins vs. Baltimore Orioles (Game 1)", "sports"),
    ]);
    const line = formatFinding(r.conflicts[0]);
    expect(line).toContain("18:40 vs 19:10");
    expect(line).toContain("…"); // the Orioles title is over the limit
  });
});

describe("the upstream guard — the pipeline must not store what it cannot name", () => {
  const read = (...parts: string[]) => readFileSync(join(__dirname, "..", "..", ...parts), "utf8");

  it("run-pipeline drops a placeholder BEFORE geocoding it", () => {
    const src = read("scripts", "run-pipeline.ts");
    expect(src).toContain('import { isPlaceholderTitle } from "../lib/contradictions"');
    // Guard first, geocode second: a listing we are going to throw away must
    // not spend a Mapbox call on the way to the bin.
    //
    // The call became `roomPin(...)` on 18 Oct 2026 — one pin per ROOM instead
    // of one per address spelling, see lib/room-pin.ts. A known room now costs
    // nothing at all, but the ordering still matters for the first event at an
    // unknown one, and that is the case a placeholder listing is most likely to
    // be. Matched loosely on the resolver name so a future rename fails LOUDLY
    // here rather than silently passing on an index of -1, which is how this
    // guard went green against a call that no longer existed.
    const guard = src.indexOf("if (isPlaceholderTitle(ev.title, ev.venue))");
    // roomPin, not geocode: the script's one direct geocode call is the live test
    // of the Mapbox token before a free-path apply, which runs before any listing.
    const geo = src.search(/await roomPin\(/);
    expect(guard).toBeGreaterThan(-1);
    expect(geo).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(geo);
  });

  it("the drop is COUNTED, not silent", () => {
    // A silent drop is as dishonest as a silent invention: if the agents start
    // guessing more, the number has to move somewhere a person looks.
    const src = read("scripts", "run-pipeline.ts");
    expect(src).toContain("unnamedDropped++");
    expect(src).toContain("unnamed_dropped = ${unnamedDropped}");
    expect(src).toContain("unnamed dropped ${unnamedDropped}");
  });

  it("both research prompts tell the agent to omit what it cannot name", () => {
    // The guard is the backstop; the prompt is the actual fix. Losing it would
    // leave the pipeline quietly binning work it never should have done.
    const src = read("lib", "agents", "prompts.ts");
    expect(src).toMatch(/IF YOU CANNOT NAME WHAT IS HAPPENING, OMIT THE EVENT/);
    expect(src).toMatch(/IF A CALENDAR SHOWS A DATE IS BUSY BUT DOES NOT NAME THE ACT, SKIP THAT DATE/);
    // Named examples, so the instruction is unambiguous rather than abstract.
    expect(src).toContain("Turf Club Show");
  });

  it("the column is additive and idempotent", () => {
    const schema = read("db", "schema.sql");
    expect(schema).toContain("alter table pipeline_runs add column if not exists unnamed_dropped int;");
  });
});

describe("findIncomingDuplicates — the gate the upsert lacked", () => {
  const row = (id: string, title: string, start: string, venue = "Xcel Energy Center (St Paul)") =>
    ({ id, title, venue, category: "music", verified: false, start });

  it("blocks the exact pairs that went live three Mondays running", () => {
    // Real rows. The SQL gate scored these under 0.6 and let all three through.
    const live = [row("live", "JOURNEY: Final Frontier Tour (An Evening With)", "2026-10-04T19:30")];
    const incoming = [
      row("new-a", "JOURNEY", "2026-10-04T19:30"),
      row("new-b", "Journey: The Final Frontier Tour", "2026-10-04T19:00"),
    ];
    const blocked = findIncomingDuplicates(live, incoming);
    expect(blocked.get("new-a")?.id).toBe("live");
    expect(blocked.get("new-b")?.id).toBe("live");
  });

  it("catches the em-dash/en-dash pair the deduper could not see", () => {
    const v = "Can Can Wonderland (St Paul)";
    const live = [row("live", "Can Can Wonderland Annual Halloween Party – Tee Time Drag Show & Costume Contest", "2026-10-25T15:00", v)];
    const incoming = [row("new", "Can Can Wonderland Annual Halloween Party — Tee Time Drag Show & Costume Contest", "2026-10-25T15:00", v)];
    expect(findIncomingDuplicates(live, incoming).has("new")).toBe(true);
  });

  it("blocks a within-batch pair, keeping the earlier of the two", () => {
    const blocked = findIncomingDuplicates([], [
      row("early", "They Might Be Giants", "2026-10-03T20:00", "Fitzgerald Theater"),
      row("late", "An Evening With They Might Be Giants", "2026-10-03T20:30", "Fitzgerald Theater"),
    ]);
    expect([...blocked.keys()]).toEqual(["late"]);
    expect(blocked.get("late")?.id).toBe("early");
  });

  it("lets a genuinely different show into the same room", () => {
    // The Parkway really did have two things that night; only one was real, but
    // the gate must not be what decides that — a human should see the clash.
    const v = "Parkway Theater";
    const live = [row("live", "Martin Zellar and The Hardways", "2026-10-17T19:30", v)];
    const incoming = [row("new", "Wallace & Gromit: The Curse of the Were-Rabbit", "2026-10-17T13:00", v)];
    expect(findIncomingDuplicates(live, incoming).size).toBe(0);
  });

  it("does not fold a series into itself", () => {
    const v = "Lake Harriet Bandshell";
    const live = [row("live", "Free Music in the Parks – The Roundabouts", "2026-07-04T19:00", v)];
    const incoming = [row("new", "Free Music in the Parks – Hurricane Blaze", "2026-07-04T19:00", v)];
    expect(findIncomingDuplicates(live, incoming).size).toBe(0);
  });

  it("ignores two rows that are both already live", () => {
    const live = [
      row("a", "JOURNEY", "2026-10-04T19:30"),
      row("b", "Journey: The Final Frontier Tour", "2026-10-04T19:30"),
    ];
    expect(findIncomingDuplicates(live, []).size).toBe(0);
  });

  it("is empty when nothing is incoming", () => {
    expect(findIncomingDuplicates([row("a", "X", "2026-10-04T19:30")], []).size).toBe(0);
  });
});

describe("the eight pairs that were live while the panel said zero", () => {
  const at = (id: string, title: string, venue: string, start: string, verified = true) =>
    ({ id, title, venue, category: "music", verified, start });

  it("calls a bare headliner and its full billing a duplicate", () => {
    const r = findContradictions([
      at("a", "Muna", "Palace Theatre", "2026-10-11T19:00"),
      at("b", "MUNA – Gets So Hot Tour (with hemlocke springs)", "Palace Theatre", "2026-10-11T19:00"),
    ]);
    expect(r.duplicates).toHaveLength(1);
  });

  it("still refuses to fold a series, even at the same minute", () => {
    // The guard that caught the first draft of the headliner rule.
    const r = findContradictions([
      at("a", "Free Music in the Parks – The Roundabouts", "Lake Harriet Bandshell", "2026-07-04T19:00"),
      at("b", "Free Music in the Parks – Hurricane Blaze", "Lake Harriet Bandshell", "2026-07-04T19:00"),
    ]);
    expect(r.duplicates).toHaveLength(0);
  });

  it("reports a duplicate at a concurrent venue instead of swallowing it", () => {
    // Walker is in CONCURRENT_VENUES; the skip used to drop duplicates too.
    const r = findContradictions([
      at("a", "Walker Art Center Free Thursday Night", "Walker Art Center", "2026-10-01T17:00"),
      at("b", "Walker Free Thursday Night: Analog Connections with Present Company", "Walker Art Center", "2026-10-01T17:00"),
    ]);
    expect(r.duplicates).toHaveLength(1);
  });

  it("still suppresses a genuine clash at a concurrent venue", () => {
    const r = findContradictions([
      at("a", "Skyline Mini Golf", "Walker Art Center", "2026-10-01T10:00"),
      at("b", "Olalekan Jeyifous: Hydricosmic Litanies", "Walker Art Center", "2026-10-01T10:00"),
    ]);
    expect(r.conflicts).toHaveLength(0);
    expect(r.duplicates).toHaveLength(0);
  });

  it("keeps a same-minute pair visible even when both rows are verified", () => {
    // Two verified rows used to cancel each other out. One room cannot start
    // two different things at one instant.
    const r = findContradictions([
      at("a", "Zach Top: Cold Beer & Country Music Tour 2026", "Grand Casino Arena", "2026-10-10T20:00"),
      at("b", "Zach Top w/ Marty Stuart & His Fabulous Superlatives", "Grand Casino Arena", "2026-10-10T20:00"),
    ]);
    expect(r.conflicts.length + r.duplicates.length).toBe(1);
  });

  it("still lets two verified rows an hour apart pass", () => {
    const r = findContradictions([
      at("a", "Opening Set", "Turf Club", "2026-10-10T19:00"),
      at("b", "Late Night Dance Party", "Turf Club", "2026-10-10T22:00"),
    ]);
    expect(r.conflicts).toHaveLength(0);
  });
});

// roomKey had NO tests before 29 Oct 2026, which is awkward for the function
// that keys venue_coords (one pin per room) and groups every comparison both
// the self-check and the write gate make.
describe("roomKey — one room is one venue, and two rooms are never one", () => {
  const CONCERT = [
    "Ordway Concert Hall",
    "Ordway Concert Hall (St Paul)",
    "Ordway Center for the Performing Arts – Concert Hall",
  ];
  const MUSIC = [
    "Ordway Music Theater",
    "Ordway Center for the Performing Arts – Music Theater",
    "Ordway Music Theater at Ordway Center for the Performing Arts",
    "Ordway Music Theatre", // the British -re; the Ordway itself spells it -er
  ];

  it("folds every spelling of a hall onto that hall", () => {
    expect(new Set(CONCERT.map(roomKey)).size).toBe(1);
    expect(new Set(MUSIC.map(roomKey)).size).toBe(1);
    expect(roomKey(CONCERT[0])).toBe("ordway concert hall");
    expect(roomKey(MUSIC[0])).toBe("ordway music theater");
  });

  // THE BOUNDARY, and the test that fails if anyone ever tidies the four entries
  // into one. The Ordway runs two halls at 345 Washington Street on one pin —
  // the Music Theater and the Concert Hall — named separately show by show on
  // ordway.org's own index. A 7:30 performance in each is an ordinary Tuesday,
  // so merging them would archive real events.
  it("never folds the Music Theater into the Concert Hall, long forms included", () => {
    for (const c of CONCERT) for (const m of MUSIC) expect(roomKey(c)).not.toBe(roomKey(m));
  });

  // The bare building name is deliberately absent from ROOM_ALIASES: it names no
  // room, AND it is an exact key in CONCURRENT_VENUES, so folding a hall into it
  // would SUPPRESS every finding at the Ordway instead of surfacing them.
  it("leaves the bare building name alone, because folding into it would silence the building", () => {
    const bare = "Ordway Center for the Performing Arts";
    expect(roomKey(bare)).toBe("ordway center for the performing arts");
    expect(roomKey(bare)).not.toBe(roomKey(CONCERT[0]));
    expect(roomKey(bare)).not.toBe(roomKey(MUSIC[0]));
    expect(CONCURRENT_VENUES[roomKey(bare)]).toBeTruthy();
    expect(Object.values(ROOM_ALIASES)).not.toContain(roomKey(bare));
  });

  // The controls this fold must not disturb. Every string here is real in
  // production. "First Avenue & 7th St Entry (7th St Entry)" is why roomKey
  // strips only CITY parentheticals: there the parenthetical names the OTHER
  // room, and folding it would turn every Entry show into a phantom.
  it("keeps the rooms that were already apart apart", () => {
    const apart = [
      "First Avenue & 7th St Entry",
      "First Avenue & 7th St Entry (7th St Entry)",
      "First Avenue & 7th St Entry (First Avenue Mainroom)",
      "Guthrie Theater – Wurtele Thrust Stage",
      "Guthrie Theater – McGuire Proscenium Stage",
      "Guthrie Theater – Target Lounge",
    ];
    expect(new Set(apart.map(roomKey)).size).toBe(apart.length);
  });

  it("still folds a city suffix, and still folds nothing it was not told to", () => {
    expect(roomKey("Turf Club (St Paul)")).toBe(roomKey("Turf Club"));
    // Two spellings of one Guthrie stage already folded without an alias entry,
    // because normalizeKeyPart strips the dash and the parentheses alike.
    expect(roomKey("Guthrie Theater (Wurtele Thrust Stage)")).toBe(
      roomKey("Guthrie Theater – Wurtele Thrust Stage"),
    );
    expect(roomKey("")).toBe("");
    expect(roomKey("Some Room Nobody Has Aliased")).toBe("some room nobody has aliased");
  });

  // THE RE-KEY GUARD. ROOM_ALIASES lives here and NOT in VENUE_ALIASES because
  // that table feeds computeEventKey, which is stored on every row and unique
  // repo-wide. Moving these four entries there re-keys 12 Ordway rows, and 7 of
  // the new keys already belong to another row, so apply-correction would refuse
  // them. The Xcel Energy Center fold only came out clean because it shipped
  // with a hand re-key of all 36 live rows in the same session. These hashes are
  // fixtured from before the fold: if one moves, the fold has leaked into the key.
  it("moves no event_key — the fold is identity for comparison, not for storage", () => {
    const FIXED: [string, string][] = [
      ["Ordway Concert Hall", "1b045e5de4be40dda4eda9df53e38080"],
      ["Ordway Music Theater", "5e07cee2c27638ce91dc10ab2df5825a"],
      ["Ordway Concert Hall (St Paul)", "6d05a16a04bfeea0d2a04d90a97ee2e5"],
      ["Ordway Center for the Performing Arts – Concert Hall", "f1d20533d9b225767d6d15cd41f1d286"],
      ["Ordway Center for the Performing Arts – Music Theater", "355f7e6920f536f9dd731377dc778a73"],
      ["Ordway Center for the Performing Arts", "c3bdc9fafa2cb171567f6966245f005f"],
      ["Ordway Music Theater at Ordway Center for the Performing Arts", "1e29bb7b192c14898cfc5f56ffe504fd"],
      ["Ordway Music Theatre", "436185774c1ce87b9f1819553426a515"],
    ];
    for (const [venue, key] of FIXED)
      expect(computeEventKey("Recital", venue, "2026-11-10T19:30"), venue).toBe(key);
    // Eight spellings, eight distinct keys: nothing has been merged in storage.
    expect(
      new Set(FIXED.map(([v]) => computeEventKey("Recital", v, "2026-11-10T19:30"))).size,
    ).toBe(8);
    // And canonicalizeVenue, which feeds that key, still returns the UNFOLDED
    // value for every alias key and every alias value.
    for (const k of Object.keys(ROOM_ALIASES)) expect(canonicalizeVenue(k), k).toBe(k);
    for (const v of Object.values(ROOM_ALIASES)) expect(canonicalizeVenue(v), v).toBe(v);
  });

  // WHAT THIS FOLD DOES NOT REACH, recorded so the next reader does not assume
  // the worked example is solved. The Nov 11 Ehnes pair already shared a room
  // before the fold — both rows carry the (St Paul) spelling — and it is still
  // not a duplicate, because the titles open on the same three words and the
  // series guard reads a shared prefix as evidence of a SERIES. It IS reported,
  // but as a CONFLICT — "two different events in one room" — which is the
  // opposite diagnosis of the truth. Venue identity was never this pair's problem.
  it("does not reach a pair whose titles differ too much, and says so", () => {
    const at = (title: string): CalendarRow => ({
      id: title,
      venue: "Ordway Concert Hall (St Paul)",
      title,
      category: "music",
      verified: true,
      start: "2026-11-11T10:30",
    });
    const rows = [
      at("James Ehnes, violin & Andrew Armstrong, piano"),
      at("James Ehnes, violin — Schubert Club International Artist Series"),
    ];
    expect(new Set(rows.map((r) => roomKey(r.venue))).size).toBe(1);
    const report = findContradictions(rows);
    expect(report.duplicates).toHaveLength(0);
    expect(report.conflicts).toHaveLength(1);
  });
});

describe("a run already underway is a shape this detector must see (10 Nov 2026)", () => {
  // The self-check fed it `start_at >= now()`, so every run already open was
  // absent — and a run is the shape most likely to BE a duplicate, because a
  // long run mints a new row on each weekly re-find. The detector was blind to
  // exactly the rows that produce the problem it exists to find.
  it("two rows of one run, same room and same opening minute, are a duplicate", () => {
    const r = findContradictions([
      row("a", "Parkway Theater", "2026-05-23T10:00", "Beach Monster Exhibit", "arts"),
      row("b", "Parkway Theater", "2026-05-23T10:00", "Beach Monster Exhibit (Special)", "arts"),
    ]);
    expect(r.duplicates).toHaveLength(1);
    expect(r.conflicts).toHaveLength(0);
  });

  it("two DIFFERENT things opening the same minute in one room are a conflict", () => {
    // One room cannot begin two different things at one instant, however well
    // sourced each is — the apart === 0 escape. This is the live shape the
    // widening surfaced: Minnesota Children's Museum, both rows 2026-05-23.
    const r = findContradictions([
      { ...row("a", "Minnesota Children's Museum (St Paul)", "2026-05-23T10:00", "Beach Monster Exhibit", "arts"), verified: true },
      { ...row("b", "Minnesota Children's Museum (St Paul)", "2026-05-23T10:00", "Monsters on Vacation", "arts"), verified: true },
    ]);
    expect(r.conflicts).toHaveLength(1);
    expect(formatFinding(r.conflicts[0])).toContain("2026-05-23");
  });

  it("a room that runs concurrent programming by design is still exempt", () => {
    // Why the widening did not flood: CONCURRENT_VENUES already lists the
    // museums whose exhibitions legitimately overlap, so their runs produce no
    // conflict even when they open on the same day.
    expect(CONCURRENT_VENUES[roomKey("Walker Art Center")]).toBeTruthy();
    expect(CONCURRENT_VENUES[roomKey("Minneapolis Institute of Art")]).toBeTruthy();
    const r = findContradictions([
      row("a", "Walker Art Center", "2026-05-23T10:00", "Paris Couture", "arts"),
      row("b", "Walker Art Center", "2026-05-23T10:00", "Design Triennial", "arts"),
    ]);
    expect(r.conflicts).toHaveLength(0);
  });
});

describe("the self-check feeds it every STILL-ON row, not every upcoming one", () => {
  const gather = readFileSync(join(__dirname, "..", "ops-inputs.ts"), "utf8").replace(/\r\n/g, "\n");
  // Sliced from a UNIQUE IDENTIFIER, not from a guess at the surrounding
  // whitespace. Three assertions in this chain have silently measured an empty
  // string because an offset anchor moved; an empty slice then passes every
  // not.toContain and fails every toContain for the wrong reason.
  const start = gather.indexOf("const contradictions = await wrap");
  const end = gather.indexOf("const report = findContradictions");
  const block = gather.slice(start, end);

  it("selects on the true span end, so an open run reaches the detector", () => {
    expect(block).toContain("greatest(start_at, end_at, multi_day_end) >= now()");
    expect(block).not.toContain("and start_at >= now()");
  });
});

describe("the slice guard — an empty region must fail loudly, not silently pass", () => {
  it("the self-check block is actually found before anything is asserted about it", () => {
    // The lesson from three broken assertions: assert the SLICE first.
    const gather = readFileSync(join(__dirname, "..", "ops-inputs.ts"), "utf8").replace(/\r\n/g, "\n");
    const start = gather.indexOf("const contradictions = await wrap");
    const end = gather.indexOf("const report = findContradictions");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(gather.slice(start, end).length).toBeGreaterThan(200);
  });
});

describe("A6 — the clash noise measured on 7 Dec 2026", () => {
  it("two date-only rows in one room are not a clash (no times to compare)", () => {
    const r = findContradictions([
      row("a", "Turf Club", "2026-12-20T00:00", "Trailer Trash: Honky Tonk Holiday Family Matinee"),
      row("b", "Turf Club", "2026-12-20T00:00", "A Charlie Brown Christmas (ft. Blue Ox Trio)"),
    ]);
    expect(r.conflicts).toEqual([]);
  });

  it("one date-only row against a timed one is not a clash either", () => {
    const r = findContradictions([
      row("a", "Turf Club", "2026-12-20T00:00", "Holiday Matinee"),
      row("b", "Turf Club", "2026-12-20T02:30", "Late Night Set"),
    ]);
    expect(r.conflicts).toEqual([]);
  });

  it("a date-only DUPLICATE is still reported", () => {
    const r = findContradictions([
      row("a", "Turf Club", "2026-12-20T00:00", "Trailer Trash Holiday Matinee"),
      row("b", "Turf Club", "2026-12-20T00:00", "Trailer Trash Holiday Matinee"),
    ]);
    expect(r.duplicates).toHaveLength(1);
  });

  it("timed rows in one room at one time still clash", () => {
    const r = findContradictions([
      row("a", "The Hook and Ladder Theater", "2026-12-11T19:30", "The Steepwater Band"),
      row("b", "The Hook and Ladder Theater", "2026-12-11T19:30", "Trailer Trash's Trashy Little X-Mas (Friday)"),
    ]);
    expect(r.conflicts).toHaveLength(1);
  });

  it("Three Rivers Park District is a park system and the Bell Museum a museum", () => {
    const r = findContradictions([
      row("a", "Three Rivers Park District", "2026-12-13T10:00", "Cross-country Ski Lessons: Family Classic", "family"),
      row("b", "Three Rivers Park District", "2026-12-13T10:00", "Family Needle Felting: Holiday Creations", "family"),
      row("c", "Bell Museum", "2026-12-23T10:00", "Winter Waltz", "family"),
      row("d", "Bell Museum", "2026-12-23T10:00", "Selections from Creating Art, Thinking Science", "family"),
    ]);
    expect(r.conflicts).toEqual([]);
    expect(CONCURRENT_VENUES[roomKey("Three Rivers Park District")]).toBeTruthy();
    expect(CONCURRENT_VENUES[roomKey("Bell Museum")]).toBeTruthy();
  });
});
