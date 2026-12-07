import { describe, it, expect } from "vitest";
import { VENUES, SWEEP_ONLY, venuesFor, shardVenues, isVenueAnchored, VENUE_ANCHORED, sweepTargets, monthsTouched } from "../venues";
import { VENUE_PAGES } from "../venue-pages";
import { buildResearchQueue } from "../research-queue";
import { buildVenueSweepPrompt } from "../agents/prompts";
import { areaOf } from "../areas";
import { CATEGORY_KEYS } from "../categories";
import { classifyEvent } from "../classify";

describe("venue registry", () => {
  it("has venues and they're well-formed", () => {
    expect(VENUES.length).toBeGreaterThan(20);
    for (const v of VENUES) {
      expect(v.name.trim().length).toBeGreaterThan(0);
      expect(v.city.trim().length).toBeGreaterThan(0);
      expect(CATEGORY_KEYS).toContain(v.category);
    }
  });

  it("has no duplicate venue names", () => {
    const names = VENUES.map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
  });

  /**
   * If a venue's city isn't in the area map, every event we discover there lands
   * in the "Elsewhere" bucket and quietly disappears from area filters. This test
   * is the guard against that whole class of silent failure.
   */
  it("every venue's city maps to a real area (not 'other')", () => {
    const unmapped = VENUES.filter((v) => areaOf({ city: v.city }) === "other");
    expect(unmapped.map((v) => `${v.name} (${v.city})`)).toEqual([]);
  });

  it("covers the flagship Twin Cities music rooms", () => {
    const music = venuesFor("music").map((v) => v.name.toLowerCase()).join(" | ");
    for (const room of ["first avenue", "palace", "turf club", "icehouse", "dakota", "cedar"]) {
      expect(music).toContain(room);
    }
  });

  it("music is the biggest registry — it's the most fragmented category", () => {
    const music = venuesFor("music").length;
    expect(music).toBeGreaterThanOrEqual(20);
    for (const cat of CATEGORY_KEYS) {
      if (cat === "music") continue;
      expect(music).toBeGreaterThanOrEqual(venuesFor(cat).length);
    }
  });

  it("venue-anchors exactly the fragmented categories", () => {
    expect(isVenueAnchored("music")).toBe(true);
    expect(isVenueAnchored("family")).toBe(true);
    // A3 (Dec 2026): festival and food joined. They aggregated fine in summer
    // and ran empty in winter, while out-earning music per listing.
    expect(isVenueAnchored("festival")).toBe(true);
    expect(isVenueAnchored("food")).toBe(true);
    expect(isVenueAnchored("arts")).toBe(false);
    for (const c of VENUE_ANCHORED) expect(sweepTargets(c, "2026-12-07", "2027-01-06").length).toBeGreaterThan(0);
  });
});

describe("shardVenues", () => {
  const vs = venuesFor("music");

  it("splits into shards of the requested size, losing nothing", () => {
    const shards = shardVenues(vs, 5);
    expect(shards.flat().length).toBe(vs.length);
    for (const s of shards.slice(0, -1)) expect(s.length).toBe(5);
    expect(shards.at(-1)!.length).toBeLessThanOrEqual(5);
  });

  it("handles an empty list and a single venue", () => {
    expect(shardVenues([], 5)).toEqual([]);
    expect(shardVenues([vs[0]], 5)).toHaveLength(1);
  });

  it("rejects a nonsensical shard size", () => {
    expect(() => shardVenues(vs, 0)).toThrow();
  });

  it("preserves order (so runs are reproducible)", () => {
    expect(shardVenues(vs, 4).flat().map((v) => v.name)).toEqual(vs.map((v) => v.name));
  });
});

describe("buildVenueSweepPrompt", () => {
  const shard = venuesFor("music").slice(0, 3);
  const prompt = buildVenueSweepPrompt("music", shard, "2026-08-01", "2026-08-31");

  it("names every venue in the shard", () => {
    for (const v of shard) expect(prompt).toContain(v.name);
  });

  it("carries the date window and demands per-venue completeness", () => {
    expect(prompt).toContain("2026-08-01");
    expect(prompt).toContain("2026-08-31");
    expect(prompt.toLowerCase()).toContain("one by one");
    expect(prompt).toContain("```json");
  });

  it("tells the agent to report the true category, not force one", () => {
    // With 4.1, the classifier decides — the agent should report honestly.
    expect(prompt.toLowerCase()).toContain("report honestly");
  });
});

describe("venue sweeps compose with the 4.1 classifier", () => {
  it("a comedy night found at a music venue is still classified arts", () => {
    const r = classifyEvent({
      title: "Stand-Up Comedy Showcase",
      venue: "Turf Club",
      category: "music", // the sweep's category
    });
    expect(r.category).toBe("arts");
  });

  it("a show at First Avenue is music", () => {
    const r = classifyEvent({
      title: "Trampled by Turtles",
      venue: "First Avenue & 7th St Entry",
      category: "music",
    });
    expect(r.category).toBe("music");
  });
});

describe("A3 — research moved toward food, festivals and the unusual (Dec 2026)", () => {
  const WINTER: [string, string] = ["2026-12-07", "2027-01-06"];
  const JULY: [string, string] = ["2027-07-01", "2027-07-31"];
  const names = (c: Parameters<typeof sweepTargets>[0], w: [string, string]) => sweepTargets(c, ...w).map((v) => v.name);
  const sweepTasks = (startDate: string, endDate: string) =>
    buildResearchQueue([{ label: "near", startDate, endDate, maxSearchUses: 8 }]).filter((t) => t.id.includes("-venues-"));

  it("monthsTouched spans the year boundary and never overruns", () => {
    expect([...monthsTouched("2026-12-07", "2027-01-06")]).toEqual([12, 1]);
    expect([...monthsTouched("2027-07-01", "2027-07-31")]).toEqual([7]);
    expect([...monthsTouched("2026-11-15", "2027-02-10")]).toEqual([11, 12, 1, 2]);
    expect(monthsTouched("2026-01-01", "2027-12-31").size).toBe(12);
  });

  it("reallocates, never adds: 10 sweeps a week, winter and summer, as before", () => {
    expect(sweepTasks(...WINTER)).toHaveLength(10);
    expect(sweepTasks(...JULY)).toHaveLength(10);
    expect(sweepTasks("2027-09-01", "2027-09-30")).toHaveLength(10);
  });

  it("winter: food, festival and the frozen-lake oddities get sweeps", () => {
    const ids = sweepTasks(...WINTER).map((t) => t.id);
    expect(ids.filter((i) => i.startsWith("near-food-"))).toHaveLength(2);
    expect(ids.filter((i) => i.startsWith("near-festival-"))).toHaveLength(1);
    expect(ids.filter((i) => i.startsWith("near-weird-"))).toHaveLength(2);
    expect(ids.filter((i) => i.startsWith("near-music-"))).toHaveLength(2);
    expect(names("weird", WINTER)).toEqual(expect.arrayContaining(["Art Shanty Projects", "Luminary Loppet"]));
    expect(names("festival", WINTER)).toContain("Saint Paul Winter Carnival");
  });

  it("seasons hold: no bandshell in January, no fall farm in winter, no ice in July", () => {
    expect(names("music", WINTER)).not.toContain("Lake Harriet Bandshell");
    expect(names("music", JULY)).toContain("Lake Harriet Bandshell");
    expect(names("weird", WINTER)).not.toContain("Sever's (seasonal festivals)");
    expect(names("weird", ["2027-09-20", "2027-10-19"])).toContain("Sever's (seasonal festivals)");
    expect(names("weird", JULY)).not.toContain("Art Shanty Projects");
    expect(names("festival", JULY)).not.toContain("Saint Paul Winter Carnival");
  });

  it("music keeps its free importer: the rooms it reads are not swept, and keep their pages", () => {
    const swept = names("music", JULY);
    for (const room of ["First Avenue & 7th St Entry", "Turf Club", "Fine Line", "Palace Theatre"]) {
      expect(swept).not.toContain(room);
      expect(VENUE_PAGES.map((p) => p.name)).toContain(room);
    }
  });

  it("every registry venue keeps its page; sweep-only sources never get one", () => {
    expect(VENUE_PAGES).toHaveLength(VENUES.length);
    const pages = new Set(VENUE_PAGES.map((p) => p.name));
    for (const v of SWEEP_ONLY) expect(pages.has(v.name)).toBe(false);
    expect(VENUES.some((v) => v.organiser)).toBe(false);
  });

  it("sweep-only sources are well-formed and land in a real area", () => {
    const all = [...VENUES, ...SWEEP_ONLY].map((v) => v.name);
    expect(new Set(all).size).toBe(all.length);
    for (const v of SWEEP_ONLY) {
      expect(areaOf({ city: v.city })).not.toBe("other");
      for (const m of v.months ?? []) expect(m >= 1 && m <= 12).toBe(true);
    }
  });

  it("an organiser is named as one, so its place becomes the venue", () => {
    const p = buildVenueSweepPrompt("weird", names("weird", WINTER).map((n) => [...VENUES, ...SWEEP_ONLY].find((v) => v.name === n)!), ...WINTER);
    expect(p).toContain("Art Shanty Projects (Minneapolis) — calendar: artshantyprojects.org — an organiser, not a room");
    expect(p).not.toContain("Can Can Wonderland (St Paul) — calendar: cancanwonderland.com — an organiser");
    expect(p).toContain("for an organiser, the place its page names");
  });
});
