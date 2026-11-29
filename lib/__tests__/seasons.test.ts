import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nthWeekday, seasonRanges, pickSeason, seasonScript, ACCENTS, SEASON_IDS, SEASON_NAMES } from "../seasons";
import { contrastRatio } from "../contrast";

const at = (day: string) => pickSeason(day, seasonRanges(day));

describe("every season's window — first day in, last day in, a day either side out", () => {
  it.each([
    // [season, day before, first day, last day, day after]
    ["newyear", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"],
    ["valentine", "2027-02-09", "2027-02-10", "2027-02-14", "2027-02-15"],
    ["stpatrick", "2027-03-13", "2027-03-14", "2027-03-17", "2027-03-18"],
    ["pride", "2027-05-31", "2027-06-01", "2027-06-30", "2027-07-01"],
    ["july4", "2027-06-30", "2027-07-01", "2027-07-04", "2027-07-05"],
    ["halloween", "2027-10-23", "2027-10-24", "2027-10-31", "2027-11-01"],
  ])("%s", (id, before, first, last, after) => {
    expect(at(before)).not.toBe(id);
    expect(at(first)).toBe(id);
    expect(at(last)).toBe(id);
    expect(at(after)).not.toBe(id);
  });

  it("New Year's Day is caught from the previous year's window", () => {
    expect(at("2026-01-01")).toBe("newyear");
  });
  it("Dec 30 is still winter and Dec 31 hands over to New Year's", () => {
    expect(at("2026-12-30")).toBe("winter");
    expect(at("2026-12-31")).toBe("newyear");
  });
  it("Pride hands straight over to the Fourth on Jul 1", () => {
    expect(at("2026-06-30")).toBe("pride");
    expect(at("2026-07-01")).toBe("july4");
  });
});

describe("State Fair — the 12 days ending Labor Day", () => {
  it.each([
    [2025, "2025-08-21", "2025-09-01"],
    [2026, "2026-08-27", "2026-09-07"],
    [2027, "2027-08-26", "2027-09-06"],
  ])("%i runs %s → %s", (_y, first, last) => {
    expect(at(first)).toBe("fair");
    expect(at(last)).toBe("fair");
    const before = new Date(`${first}T12:00:00Z`);
    before.setUTCDate(before.getUTCDate() - 1);
    expect(at(before.toISOString().slice(0, 10))).toBeNull();
    const after = new Date(`${last}T12:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 1);
    expect(at(after.toISOString().slice(0, 10))).toBeNull();
  });
  it("it always opens on a Thursday and closes on a Monday", () => {
    for (let y = 2025; y <= 2035; y++) {
      const fair = seasonRanges(`${y}-06-01`).filter(([id]) => id === "fair")[1];
      expect(new Date(`${fair[1]}T12:00:00Z`).getUTCDay()).toBe(4);
      expect(new Date(`${fair[2]}T12:00:00Z`).getUTCDay()).toBe(1);
    }
  });
});

describe("honest emptiness", () => {
  it("the Winter Carnival never shows while no dates are typed in", () => {
    for (const day of ["2027-01-25", "2027-01-30", "2027-02-05"]) expect(at(day)).not.toBe("carnival");
    expect(seasonRanges("2027-01-30").some(([id]) => id === "carnival")).toBe(false);
  });
  it("ordinary days have no season", () => {
    for (const day of ["2027-01-15", "2027-04-20", "2027-08-10", "2027-09-20", "2027-11-10"]) {
      expect(at(day)).toBeNull();
    }
  });
});

describe("drift guard — every season is drawn and has a CSS rule", () => {
  const root = join(__dirname, "..", "..");
  const css = readFileSync(join(root, "app", "globals.css"), "utf8");
  const logo = readFileSync(join(root, "components", "Logo.tsx"), "utf8");
  it.each(SEASON_IDS)("%s", (id) => {
    expect(css).toContain(`[data-season="${id}"] .brand:not([class*="preview-"])`);
    expect(css).toContain(`.brand.preview-${id} `);
    if (id !== "pride") expect(logo).toContain(`"season s-${id}"`);
  });
});

describe("accents", () => {
  it("every season has a name and at least one colour", () => {
    for (const id of SEASON_IDS) {
      expect(SEASON_NAMES[id]).toBeTruthy();
      expect(ACCENTS[id].length).toBeGreaterThan(0);
    }
  });
  it("every accent colour reaches 3:1 on the navy header (WCAG graphics)", () => {
    for (const id of SEASON_IDS) {
      for (const c of ACCENTS[id]) expect(contrastRatio(c, "#0e1830"), `${id} ${c}`).toBeGreaterThanOrEqual(3);
    }
  });
});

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
  it("Thanksgiving itself is not winter", () => expect(at("2026-11-26")).toBeNull());
  it("the day after is the first day", () => expect(at("2026-11-27")).toBe("winter"));
  it("Dec 30 is the last day", () => expect(at("2026-12-30")).toBe("winter"));
  it("Dec 31 is not winter (it's New Year's)", () => expect(at("2026-12-31")).toBe("newyear"));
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
  it("11:59 PM Chicago on Dec 30 is still winter; midnight hands over to New Year's", () => {
    expect(run("2026-12-31T05:59:00Z")).toBe("winter");
    expect(run("2026-12-31T06:00:00Z")).toBe("newyear");
  });
  it("Jan 1 is New Year's, Jan 2 at midnight Chicago sets nothing", () => {
    expect(run("2027-01-02T05:59:00Z")).toBe("newyear");
    expect(run("2027-01-02T06:00:00Z")).toBeNull();
  });
  it("the Fourth (CDT, -5) turns on at 05:00Z, not 06:00Z", () => {
    expect(run("2027-07-01T04:59:00Z")).toBe("pride");
    expect(run("2027-07-01T05:00:00Z")).toBe("july4");
  });
  it("an ordinary summer day sets nothing", () => {
    expect(run("2026-08-10T17:00:00Z")).toBeNull();
  });
  it("never throws when Intl is broken — the site just stays unseasoned", () => {
    const script = seasonScript("2026-11-28");
    const doc = { documentElement: { setAttribute: () => {} } };
    expect(() => new Function("document", "Intl", script)(doc, {})).not.toThrow();
  });
});
