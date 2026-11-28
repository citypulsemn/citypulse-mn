import { describe, it, expect, vi, afterEach } from "vitest";
import { nthWeekday, seasonRanges, pickSeason, seasonScript } from "../seasons";

describe("nthWeekday — Thanksgiving is the 4th Thursday of November", () => {
  it.each([
    [2024, "2024-11-28"],
    [2025, "2025-11-27"],
    [2026, "2026-11-26"],
    [2027, "2027-11-25"],
    [2029, "2029-11-22"], // Nov 1 is itself a Thursday: the earliest possible date
    [2030, "2030-11-28"], // Nov 1 is a Friday: the latest possible date
  ])("%i → %s", (year, expected) => {
    expect(nthWeekday(year, 11, 4, 4)).toBe(expected);
  });
});

describe("pickSeason — winter runs the day after Thanksgiving through Dec 30", () => {
  const at = (day: string) => pickSeason(day, seasonRanges(day));

  it("Thanksgiving itself is not winter", () => expect(at("2026-11-26")).toBeNull());
  it("the day after is the first day", () => expect(at("2026-11-27")).toBe("winter"));
  it("Dec 30 is the last day", () => expect(at("2026-12-30")).toBe("winter"));
  it("Dec 31 is out (kept for New Year's)", () => expect(at("2026-12-31")).toBeNull());
  it("the window moves with Thanksgiving (2029 starts Nov 23)", () => {
    expect(at("2029-11-22")).toBeNull();
    expect(at("2029-11-23")).toBe("winter");
  });
  it("an ordinary day has no season", () => {
    expect(at("2026-07-15")).toBeNull();
    expect(at("2027-01-02")).toBeNull();
  });
});

describe("seasonRanges — a static page stays right for a year, then shows nothing", () => {
  it("a page built in Jan 2026 still knows winter 2026", () => {
    expect(pickSeason("2026-12-01", seasonRanges("2026-01-10"))).toBe("winter");
  });
  it("a page built in 2026 knows winter 2027", () => {
    expect(pickSeason("2027-12-01", seasonRanges("2026-12-01"))).toBe("winter");
  });
  it("a page from three years earlier shows no season rather than a guess", () => {
    expect(pickSeason("2029-12-01", seasonRanges("2026-12-01"))).toBeNull();
  });
});

describe("seasonScript — the shipped inline script, run as the browser runs it", () => {
  afterEach(() => vi.useRealTimers());

  function run(instant: string): string | null {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(instant));
    let season: string | null = null;
    const doc = {
      documentElement: {
        setAttribute: (name: string, value: string) => {
          if (name === "data-season") season = value;
        },
      },
    };
    new Function("document", seasonScript("2026-11-28"))(doc);
    return season;
  }

  it("11:30 PM Chicago on Thanksgiving (05:30Z next day) is not winter yet", () => {
    expect(run("2026-11-27T05:30:00Z")).toBeNull();
  });
  it("midnight Chicago after Thanksgiving (06:00Z) turns winter on", () => {
    expect(run("2026-11-27T06:00:00Z")).toBe("winter");
  });
  it("11:59 PM Chicago on Dec 30 is still winter, midnight is not", () => {
    expect(run("2026-12-31T05:59:00Z")).toBe("winter");
    expect(run("2026-12-31T06:00:00Z")).toBeNull();
  });
  it("a summer day sets nothing", () => {
    expect(run("2026-07-04T17:00:00Z")).toBeNull();
  });
  it("never throws when Intl is broken — the site just stays unseasoned", () => {
    const script = seasonScript("2026-11-28");
    const doc = { documentElement: { setAttribute: () => {} } };
    expect(() => new Function("document", "Intl", script)(doc, {})).not.toThrow();
  });
});
