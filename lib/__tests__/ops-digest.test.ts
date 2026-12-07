import { describe, it, expect } from "vitest";
import { composeOpsDigest, judgeVerification, judgeRunner, RUNNER_STALE, buildSections, parseStoredTotals, pickBaseline, baselineSeries, declineReason, wowLabel, deltaTag, isStampede, stampedeReason, recentBaseline, PIPELINE_STAMPEDE, STALE_REPORT_DAYS, DIGEST_STALE_DAYS, BASELINE_MIN_AGE_HOURS, DECLINE, BASELINE_READ_ROWS, type OpsInputs, type PipelineRow } from "../ops-digest";

const NOW = new Date("2026-07-20T15:30:00Z"); // a Monday, 10:30am Chicago

/** A recent successful run carrying just the counts the stampede baseline uses. */
const recentRow = (archived: number, collapsed: number): PipelineRow => ({
  started_at: "2026-07-06T13:00:00Z", finished_at: "2026-07-06T13:20:00Z", ok: true,
  upserted: 130, cancelled: 2, archived, collapsed, collapsed_runs: 5, unnamed_dropped: 0, error: null,
});

function healthy(overrides: Partial<OpsInputs> = {}): OpsInputs {
  return {
    pipeline: {
      started_at: "2026-07-20T13:00:00Z",
      finished_at: "2026-07-20T13:22:10Z",
      ok: true,
      upserted: 148, cancelled: 3, archived: 12, collapsed: 5, collapsed_runs: 4,
      unnamed_dropped: 0,
      error: null,
    },
    prevPipeline: {
      started_at: "2026-07-13T13:00:00Z",
      finished_at: "2026-07-13T13:20:00Z",
      ok: true,
      upserted: 136, cancelled: 2, archived: 15, collapsed: 8, collapsed_runs: 6,
      unnamed_dropped: 0,
      error: null,
    },
    // Rolling stampede baseline: the last few successful runs (archived ~15,
    // deduped ~8) — the healthy run's 12/5 sit well under both floor and ratio.
    recentPipeline: [recentRow(15, 8), recentRow(14, 7), recentRow(16, 9)],
    coverageHealthy: true,
    coverageAlerts: ["[coverage] all categories meet their weekly floor ✓"],
    verify: { verified7: 41, neverVerifiedUpcoming: 12 },
    // A healthy sweep: that Monday morning, 372 of the 400 pages it was
    // allowed. The 41 never-checked are the hosts that refuse a script, which
    // is a fact in the report and deliberately not part of the verdict.
    sourceSweep: {
      newestIso: "2026-07-20T06:10:00Z",
      pagesSwept: 372, pagesTotal: 593, pagesExpected: 400,
      neverChecked: 41, listings: 902, runWindowHours: 24,
      unverifiedBy: [{ category: "blocked", listings: 41 }],
    },
    engagement: {
      totals: { view: 412, ticket_click: 38, save: 21, calendar: 9 },
      daily: [],
      top: [{ title: "Aquatennial Fireworks" } as never],
    },
    prevTotals: { view: 350, ticket_click: 40, save: 21, calendar: 0 },
    // Empty by default: declineReason is silent without history, so no existing
    // case changes. The slide/cliff cases pass their own series.
    prevSeries: [],
    actions: null, // default: not reported, which is quiet by design
    trending: { count: 6, top: ["Aquatennial Fireworks", "Trampled by Turtles", "Como Family Day"] },
    subscribers: { total: 84, delta7: 6 },
    lastDigestNote: "84 sent, 17 personalized",
    lastDigestDaysAgo: 4, // healthy: Thursday send, Monday report
    feeds: { clicks7: 9, top: [{ label: "venue-first-avenue", count: 5 }, { label: "live-music", count: 3 }] },
    queue: { submissions: 0, reports: 0, oldestReportDays: null, musicReview: 0, verifyFlags: 0, verifyFlagExamples: [] },
    contradictions: { conflicts: 0, duplicates: 0, placeholderVenues: 0, placeholderTitles: 0, examples: [], dupExamples: [], titleExamples: [] },
    folds: { count7: 0, drift7: 0, examples: [] },
    sitemapUrls: 121,
    prevSitemapUrls: 118,
    search: null, // default: not wired → manual GSC line (today's state)
    prevSearchImpressions: null,
    errors: {},
    ...overrides,
  };
}

describe("parseStoredTotals — jsonb baseline read-back", () => {
  it("passes a proper object through untouched", () => {
    const totals = { view: 68, ticket_click: 15, save: 4, calendar: 1062 };
    expect(parseStoredTotals(totals)).toEqual(totals);
  });
  it("recovers the legacy double-stringified rows (the WoW-always-'first-report' bug)", () => {
    expect(parseStoredTotals('{"view":7,"ticket_click":3,"save":3,"calendar":117}')).toEqual({
      view: 7, ticket_click: 3, save: 3, calendar: 117,
    });
  });
  it("honest emptiness: garbage shapes → null, never a fake object", () => {
    expect(parseStoredTotals(null)).toBeNull();
    expect(parseStoredTotals(undefined)).toBeNull();
    expect(parseStoredTotals("not json")).toBeNull();
    expect(parseStoredTotals("42")).toBeNull(); // valid JSON, wrong shape
    expect(parseStoredTotals([1, 2])).toBeNull();
  });
});

describe("wowLabel — week-over-week math", () => {
  it("computes signed percentages", () => {
    expect(wowLabel(412, 350)).toBe("+18% WoW");
    expect(wowLabel(38, 40)).toBe("-5% WoW");
    expect(wowLabel(21, 21)).toBe("±0%");
  });
  it("first run: no prior row → 'first report' (never a fake 0% or NaN)", () => {
    expect(wowLabel(412, null)).toBe("first report");
  });
  it("prev of zero: 'new' when activity appears, ±0% when both zero", () => {
    expect(wowLabel(9, 0)).toBe("new");
    expect(wowLabel(0, 0)).toBe("±0%");
  });
});

describe("pickBaseline — a baseline must be old enough to mean last week", () => {
  const FLOOR = BASELINE_MIN_AGE_HOURS * 3600;
  const hours = (h: number) => h * 3600;
  const row = (ageSeconds: number, totals: unknown) => ({ age_seconds: ageSeconds, totals });

  it("takes the newest row that is old enough", () => {
    expect(
      pickBaseline([row(hours(24 * 8), { view: 10 }), row(hours(24 * 15), { view: 99 })]),
    ).toEqual({ view: 10 });
  });

  it("THE BUG: skips this morning's own row and uses last week's", () => {
    // ops_digest_runs gains a row on every real send. Monday's job writes at
    // ~09:01, so a dry run or an /admin/ops load later that day used to compare
    // today against a few hours ago and call it week-over-week.
    const todays = row(hours(6), { view: 569, sitemap_urls: 1409 });
    const lastWeek = row(hours(24 * 7), { view: 1294, sitemap_urls: 1508 });
    expect(pickBaseline([todays, lastWeek])).toEqual({ view: 1294, sitemap_urls: 1508 });
  });

  it("looks past a whole day of re-runs", () => {
    const rows = [row(hours(1), { view: 1 }), row(hours(5), { view: 2 }), row(hours(9), { view: 3 }), row(hours(24 * 7), { view: 4 })];
    expect(pickBaseline(rows)).toEqual({ view: 4 });
  });

  it("the boundary is inclusive at the floor and exclusive one second under", () => {
    expect(pickBaseline([row(FLOOR, { view: 7 })])).toEqual({ view: 7 });
    expect(pickBaseline([row(FLOOR - 1, { view: 7 })])).toBeNull();
  });

  it("honest emptiness: no rows, and no row old enough, both read null", () => {
    expect(pickBaseline([])).toBeNull();
    expect(pickBaseline([row(hours(2), { view: 569 })])).toBeNull();
    // null is what wowLabel renders "first report" — never a fabricated 0% delta.
    expect(wowLabel(569, null)).toBe("first report");
  });

  it("skips an old-enough row whose totals do not parse, for an older good one", () => {
    // The double-stringified rows parseStoredTotals describes used to pin the
    // report to "first report" forever; ending the search on one repeats that.
    const rows = [row(hours(24 * 7), "not json"), row(hours(24 * 14), { view: 42 })];
    expect(pickBaseline(rows)).toEqual({ view: 42 });
  });

  it("accepts the double-stringified shape directly, as parseStoredTotals does", () => {
    expect(pickBaseline([row(hours(24 * 7), '{"view":7,"sitemap_urls":121}')])).toEqual({
      view: 7,
      sitemap_urls: 121,
    });
  });

  it("ignores a non-finite age rather than trusting it", () => {
    expect(pickBaseline([row(Number.NaN, { view: 1 }), row(hours(24 * 7), { view: 2 })])).toEqual({ view: 2 });
    expect(pickBaseline([row(Number.NaN, { view: 1 })])).toBeNull();
  });

  it("regression, with the production rows: the 2 Nov deltas stop reading flat", () => {
    // The real stored rows. Before the guard the 09:01 row was its own baseline
    // and the digest printed "1409 URLs (±0%)" and "views 581 (+2% WoW)".
    const nov2 = row(hours(6.3), { view: 569, ticket_click: 122, save: 1, sitemap_urls: 1409, search_impressions: 13672 });
    const oct26 = row(hours(24 * 7), { view: 1294, ticket_click: 403, save: 6, sitemap_urls: 1508, search_impressions: 20954 });
    const base = pickBaseline([nov2, oct26])!;
    expect(base.sitemap_urls).toBe(1508);
    expect(wowLabel(1409, base.sitemap_urls)).toBe("-7% WoW");
    expect(wowLabel(13672, base.search_impressions)).toBe("-35% WoW");
    expect(wowLabel(569, base.view)).toBe("-56% WoW");
  });
});

// The real stored series, newest-first, read out of ops_digest_runs on 3 Nov
// 2026. Every threshold in DECLINE was calibrated against these, so they are the
// production strings of this feature — invented numbers would prove nothing.
const REAL = {
  view: [569, 1294, 1031, 992, 2274, 918, 1769, 1410, 1536, 487, 559, 600, 142, 197, 272, 68, 7],
  ticket_click: [122, 403, 402, 196, 313, 219, 262, 240, 316, 118, 148, 99, 40, 26, 46, 15, 3],
  sitemap: [1409, 1508, 1495, 1601, 1665, 1752, 1832, 1989, 2242, 2185, 2095, 1213, 1282, 1041, 908],
  impressions: [13672, 20954, 19233, 15968, 20890, 25505, 31824, 34760, 29056, 6296, 5798, 5070],
};

describe("baselineSeries — the whole usable history, not just its head", () => {
  const row = (ageHours: number, totals: unknown) => ({ age_seconds: ageHours * 3600, totals });

  it("returns every usable row, newest-first, skipping the too-new and the unreadable", () => {
    const rows = [
      row(6, { view: 1 }), // today's own send
      row(24 * 7, { view: 2 }),
      row(24 * 14, "not json"), // unreadable: skipped, not fatal
      row(24 * 21, { view: 4 }),
    ];
    expect(baselineSeries(rows)).toEqual([{ view: 2 }, { view: 4 }]);
  });

  it("pickBaseline is exactly its first entry — one definition, two readers", () => {
    const rows = [row(6, { view: 1 }), row(24 * 7, { view: 2 }), row(24 * 14, { view: 3 })];
    expect(pickBaseline(rows)).toEqual(baselineSeries(rows)[0]);
    expect(baselineSeries([row(6, { view: 1 })])).toEqual([]);
    expect(pickBaseline([row(6, { view: 1 })])).toBeNull();
  });
});

describe("declineReason — when a falling number becomes a problem", () => {
  it("says nothing about a healthy or rising series", () => {
    expect(declineReason("views", [500, 480, 460, 470, 450])).toBeNull();
    expect(declineReason("views", [900, 500, 400, 300, 200])).toBeNull(); // rising
  });

  it("honest silence with nothing to compare: first run, empty, one number", () => {
    expect(declineReason("views", [])).toBeNull();
    expect(declineReason("views", [412])).toBeNull();
    expect(declineReason("views", [412, null, 300, 200, 100])).toBeNull();
  });

  it("the cliff fires and points at the instrument first", () => {
    const why = declineReason("views", [10, 500])!;
    expect(why).toContain("views fell 98% in one week");
    expect(why).toContain("500 → 10");
    expect(why).toContain("check the instrument before the business");
  });

  it("the cliff boundary: -80% fires, -79% does not", () => {
    expect(declineReason("views", [20, 100])).toContain("fell 80%");
    expect(declineReason("views", [21, 100])).toBeNull();
    expect(DECLINE.cliffPct).toBe(-80);
  });

  it("the slide fires at four consecutive down weeks and names the span", () => {
    expect(declineReason("the sitemap", [100, 200, 300, 400, 500])).toBe(
      "the sitemap has fallen 4 weeks running, 500 → 100 (-80%)",
    );
  });

  it("the slide boundary: three consecutive down weeks is still silence", () => {
    expect(declineReason("the sitemap", [100, 200, 300, 400])).toBeNull();
    expect(DECLINE.slideWeeks).toBe(4);
  });

  it("a flat week or a bounce breaks the streak — a streak means consecutive", () => {
    expect(declineReason("x", [100, 200, 200, 300, 400, 500])).toBeNull(); // flat
    expect(declineReason("x", [100, 200, 150, 300, 400, 500])).toBeNull(); // bounce
  });

  it("reads up to a gap, never across it", () => {
    // Declines sit either side of the hole; neither run is 4 long on its own.
    expect(declineReason("x", [100, 200, 300, undefined, 400, 500, 600])).toBeNull();
  });

  it("never divides by zero or invents a percentage from one", () => {
    expect(declineReason("x", [0, 0])).toBeNull();
    expect(declineReason("x", [5, 0])).toBeNull();
    // A series that reaches 0 is a -100% week, so the cliff claims it before the
    // slide can — which is the right answer: a number at zero is an instrument
    // to check, not a trend to read.
    expect(declineReason("x", [0, 100, 200, 300, 400])).toContain("fell 100% in one week");
  });

  it("the window rule is opt-in, because it cannot be applied to a seasonal number", () => {
    const sitemap = REAL.sitemap.slice(0, 9);
    expect(declineReason("the sitemap", sitemap)).toBeNull(); // no window: the streak is 1
    expect(declineReason("the sitemap", sitemap, { window: true })).toBe(
      "the sitemap is down 37% over 8 weeks, 2242 → 1409",
    );
  });

  it("the gather reads enough rows to actually feed the window rule", () => {
    // A limit of exactly windowWeeks starves it: today's own send is excluded as
    // too new, so the read comes back one short and the rule written for the
    // sitemap decline never fires. Headroom for a day of re-runs on top.
    expect(BASELINE_READ_ROWS).toBeGreaterThan(DECLINE.windowWeeks + 1);
  });

  it("the window rule needs a full window and says nothing without one", () => {
    expect(declineReason("x", REAL.sitemap.slice(0, 8), { window: true })).toBeNull();
    expect(DECLINE.windowWeeks).toBe(8);
    expect(DECLINE.windowPct).toBe(-25);
  });

  it("the most acute finding wins: a cliff outranks a slide", () => {
    expect(declineReason("x", [1, 100, 200, 300, 400, 500])).toContain("in one week");
  });

  // ─── the calibration itself, against the production series ───
  it("CALIBRATION: the noisy pair stays silent across the whole stored history", () => {
    // Views and ticket clicks swing ±150% with the calendar. Every window of the
    // real history must read silent under the Engagement rules, or the alarm
    // trains its one reader to ignore it.
    for (const key of ["view", "ticket_click"] as const) {
      const full = REAL[key];
      for (let i = 0; i < full.length - 1; i++) {
        expect(declineReason(key, full.slice(i)), key + " at offset " + i).toBeNull();
      }
    }
  });

  it("CALIBRATION: the same rules would have raised the sitemap on the 5 Oct send", () => {
    // 5 Oct is offset 4 in the series: the 4th consecutive decline.
    expect(declineReason("the sitemap", REAL.sitemap.slice(4))).toBe(
      "the sitemap has fallen 4 weeks running, 2242 → 1665 (-26%)",
    );
    // …and by 19 Oct the streak had run to six.
    expect(declineReason("the sitemap", REAL.sitemap.slice(2))).toContain("fallen 6 weeks running");
  });

  it("CALIBRATION: applying the window rule to views would fire today on seasonality", () => {
    // The reason `window` is opt-in rather than always-on. This is the Halloween
    // calendar emptying, not a defect, and it must never reach the operator.
    expect(declineReason("views", REAL.view, { window: true })).toContain("down 63% over 8 weeks");
    expect(declineReason("views", REAL.view)).toBeNull();
  });
});

describe("a falling number now raises a flag (3 Nov 2026)", () => {
  it("Engagement alerts and names the metric when views slide four weeks", () => {
    const sections = buildSections(
      healthy({
        engagement: { totals: { view: 100, ticket_click: 38, save: 2, calendar: 1 }, daily: [], top: [] },
        prevSeries: [{ view: 200 }, { view: 300 }, { view: 400 }, { view: 500 }],
      }),
    );
    const eng = sections.find((s) => s.title === "Engagement (7d)")!;
    expect(eng.alert).toBe(true);
    expect(eng.lines.join("\n")).toContain("views has fallen 4 weeks running, 500 → 100");
    // ticket clicks have no history in this fixture — silence, not a guess.
    expect(eng.lines.join("\n")).not.toContain("ticket clicks has fallen");
  });

  it("Index surface alerts on the real decline that went unseen for eight weeks", () => {
    const sections = buildSections(
      healthy({
        sitemapUrls: 1409,
        prevSeries: REAL.sitemap.slice(1, 9).map((n) => ({ sitemap_urls: n })),
      }),
    );
    const idx = sections.find((s) => s.title === "Index surface")!;
    expect(idx.alert).toBe(true);
    expect(idx.lines.join("\n")).toContain("the sitemap is down 37% over 8 weeks, 2242 → 1409");
  });

  it("a healthy week still raises nothing in either section", () => {
    const sections = buildSections(healthy());
    for (const title of ["Engagement (7d)", "Index surface"]) {
      const sec = sections.find((s) => s.title === title)!;
      expect(sec.alert, title).toBe(false);
      expect(sec.lines.join("\n"), title).not.toContain("has fallen");
      expect(sec.lines.join("\n"), title).not.toContain("is down");
    }
  });

  it("a failed history read costs the trend line only — every number still reports", () => {
    const sections = buildSections(
      healthy({ prevSeries: [], errors: { baseline_series: "db down" } }),
    );
    const eng = sections.find((s) => s.title === "Engagement (7d)")!;
    const idx = sections.find((s) => s.title === "Index surface")!;
    expect(eng.alert).toBe(false);
    expect(idx.alert).toBe(false);
    expect(eng.lines.join("\n")).toContain("views 412");
    expect(idx.lines.join("\n")).toContain("121 URLs in the live sitemap");
    expect(eng.lines.join("\n")).not.toContain("has fallen");
  });
});

describe("the Jobs section — a red run cannot hide behind a green row", () => {
  // Oct 5/12/19/26: "Weekly Event Research" FAILED while pipeline_runs.ok was
  // true, because the pipeline step succeeded and a later one died. The digest
  // read the row, not the run, and reported the pipeline healthy on four red
  // Mondays while the source check sat at 0 pages for three weeks.
  const failed = [
    {
      label: "weekly research",
      file: "weekly-research.yml",
      recent: [{ conclusion: "failure", at: "2026-10-26T12:06:59Z", url: "https://x/40320064353" }],
    },
  ];

  it("alerts, and the alert reaches the subject line", () => {
    const { subject, text } = composeOpsDigest(healthy({ actions: failed }), NOW);
    expect(text).toContain("weekly research — LAST RUN FAILURE");
    expect(subject).toContain("alert");
  });

  it("the section sits right after Pipeline, so a dead job is read first", () => {
    const titles = buildSections(healthy()).map((x) => x.title);
    expect(titles[0]).toBe("Pipeline");
    expect(titles[1]).toBe("Jobs");
  });

  it("green rows and a red run disagree, and the red run wins", () => {
    // The exact October shape: every database-backed section healthy.
    const sections = buildSections(healthy({ actions: failed }));
    expect(sections.find((x) => x.title === "Pipeline")!.alert).toBe(false);
    expect(sections.find((x) => x.title === "Jobs")!.alert).toBe(true);
  });

  it("no token is quiet — /admin/ops renders on Vercel and never has one", () => {
    const jobs = buildSections(healthy())!.find((x) => x.title === "Jobs")!;
    expect(jobs.alert).toBe(false);
    expect(jobs.lines.join("\n")).toContain("no GitHub token in this environment");
  });

  it("a FAILED read is unavailable and alerts — never the quiet not-configured line", () => {
    const jobs = buildSections(
      healthy({ actions: null, errors: { actions: "GitHub Actions read timed out" } }),
    ).find((x) => x.title === "Jobs")!;
    expect(jobs.alert).toBe(true);
    expect(jobs.lines.join("\n")).toContain("section unavailable: GitHub Actions read timed out");
    expect(jobs.lines.join("\n")).not.toContain("no GitHub token");
  });
});

describe("the paths the Monday email tells the operator to open", () => {
  const { readFileSync: rf, existsSync } = require("node:fs") as typeof import("node:fs");
  const { join } = require("node:path") as typeof import("node:path");
  const root = join(__dirname, "..", "..");
  const src = rf(join(root, "lib", "ops-digest.ts"), "utf8");

  it("every admin path the digest prints resolves to a real route", () => {
    // "→ /admin/events" was printed from 26 Aug to 3 Nov 2026 and that route has
    // never existed: middleware asked for the admin password first, so the
    // operator paid it and landed on the PUBLIC reader 404. The paths are plain
    // text, not anchors, so nothing about them was ever exercised — which is
    // precisely why they need a test rather than a click.
    const paths = [...src.matchAll(/→ (\/admin[A-Za-z0-9/?=_-]*)/g)].map((m) => m[1]);
    expect(paths.length, "the queue section should still print paths").toBeGreaterThan(2);
    for (const p of paths) {
      const route = p.split("?")[0].replace(/\/$/, "");
      const dir = route === "/admin" ? join(root, "app", "admin") : join(root, "app", ...route.split("/").filter(Boolean));
      expect(existsSync(join(dir, "page.tsx")), `${p} → no page at app${route}/page.tsx`).toBe(true);
    }
  });

  it("the flagged queue points at the filter that shows exactly those rows", () => {
    expect(src).toContain("the verify pass flagged, still live → /admin?status=flagged");
    expect(src).not.toContain("/admin/events");
    // …and the screen offers that filter value.
    const page = rf(join(root, "app", "admin", "page.tsx"), "utf8");
    expect(page).toContain('value="flagged"');
  });

  it("the open-flag predicate has ONE definition, and the gather uses it", () => {
    // The digest computed it inline and /admin would have needed a second copy.
    // A hand-written query over the same table on 3 Nov returned 164, then 25,
    // against the digest's 33 — the clause everyone drops is that a flag raised
    // AFTER a stamp is still open.
    const gather = rf(join(root, "lib", "ops-inputs.ts"), "utf8");
    const admin = rf(join(root, "lib", "admin.ts"), "utf8");
    const shared = rf(join(root, "lib", "verify-flags.ts"), "utf8");
    expect(gather).toContain("openVerifyFlags()");
    expect(admin).toContain("openVerifyFlagIds()");
    expect(gather).not.toContain("a.action = 'verify_flag'");
    expect(admin).not.toContain("a.action = 'verify_flag'");
    expect(shared).toContain("a.at > e.verified_at");
  });
});

describe("composeOpsDigest — the healthy week", () => {
  const { subject, html, text } = composeOpsDigest(healthy(), NOW);
  it("subject is green with the Chicago date", () => {
    expect(subject).toBe("✅ City Pulse ops — all green (Jul 20)");
  });
  it("all nine sections render in both formats", () => {
    for (const title of ["Pipeline", "Coverage", "Verification", "Engagement (7d)", "Trending", "Index surface", "Subscribers", "Feeds", "Queue", "Self-check"]) {
      expect(text).toContain(title);
      expect(html).toContain(title);
    }
  });
  it("carries the run counters WITH run-over-run diffs, WoW deltas, trending, personalized note", () => {
    expect(text).toContain("148 upserted (+12)"); // 148 vs prev 136
    expect(text).toContain("12 archived (-3)"); // 12 vs prev 15
    expect(text).toContain("Δ vs last run");
    expect(text).toContain("views 412 (+18% WoW)");
    expect(text).toContain("1. Aquatennial Fireworks");
    expect(text).toContain("17 personalized");
  });
});

describe("deltaTag (F2.6) — run-over-run delta formatting", () => {
  it("signs the delta and marks a flat run", () => {
    expect(deltaTag(148, 136)).toBe(" (+12)");
    expect(deltaTag(12, 15)).toBe(" (-3)");
    expect(deltaTag(5, 5)).toBe(" (±0)");
  });
  it("stays silent when either side is unknown (no fake baseline)", () => {
    expect(deltaTag(4, null)).toBe("");
    expect(deltaTag(null, 6)).toBe("");
    expect(deltaTag(4, undefined)).toBe("");
  });
});

describe("pipeline diffs & stampede tripwire (F2.6)", () => {
  it("labels the dedupe count 'deduped' and the multi-day fold 'collapsed', each diffed", () => {
    const { text } = composeOpsDigest(healthy(), NOW);
    expect(text).toContain("5 deduped (-3)"); // collapsed column 5 vs prev 8
    expect(text).toContain("4 collapsed (-2)"); // collapsed_runs 4 vs prev 6
  });

  it("shows NO diff on the first-ever run (prevPipeline null) — never a fake delta", () => {
    const sections = buildSections(healthy({ prevPipeline: null, recentPipeline: [] }));
    const pipe = sections.find((s) => s.title === "Pipeline")!;
    expect(pipe.lines[0]).toContain("148 upserted");
    expect(pipe.lines[0]).not.toMatch(/\([+-]?\d/); // no "(+12)" etc.
    expect(pipe.lines[1]).not.toContain("Δ vs last run");
    expect(pipe.alert).toBe(false);
  });

  it("a new column with no prior number stays quiet (collapsed_runs vs a null-column prev)", () => {
    const prev = { ...healthy().prevPipeline!, collapsed_runs: null };
    const sections = buildSections(healthy({ prevPipeline: prev }));
    const pipe = sections.find((s) => s.title === "Pipeline")!;
    expect(pipe.lines[0]).toContain("4 collapsed"); // count shown
    expect(pipe.lines[0]).not.toContain("4 collapsed ("); // but no delta tag
  });

  it("a flood of archives raises the stampede alert (the R0.2 fingerprint)", () => {
    const sections = buildSections(
      healthy({ pipeline: { ...healthy().pipeline!, archived: 140 } }),
    );
    const pipe = sections.find((s) => s.title === "Pipeline")!;
    expect(pipe.alert).toBe(true);
    expect(pipe.lines.join("\n")).toContain("stampede check");
  });

  it("a flood of dedupes also trips it", () => {
    const sections = buildSections(
      healthy({ pipeline: { ...healthy().pipeline!, collapsed: 90 } }),
    );
    expect(sections.find((s) => s.title === "Pipeline")!.alert).toBe(true);
  });

  it("normal counts do NOT trip it", () => {
    expect(buildSections(healthy()).find((s) => s.title === "Pipeline")!.alert).toBe(false);
  });

  it("organic growth no longer cries wolf — the Aug 2026 false positive is fixed", () => {
    // The real sequence: 52 -> 94 -> 115 archived as the calendar grew. Against
    // the busiest recent run (94), 115 is 1.22× — well under the ratio. (A median
    // would deflate to ~73 and wrongly flag it — the reason the baseline is max.)
    const grow = healthy({
      pipeline: { ...healthy().pipeline!, archived: 115, collapsed: 6 },
      recentPipeline: [recentRow(94, 5), recentRow(52, 4)],
    });
    expect(buildSections(grow).find((s) => s.title === "Pipeline")!.alert).toBe(false);
  });
});

describe("recentBaseline — the busiest recent week", () => {
  it("is the max, so a growth window doesn't deflate it", () => {
    expect(recentBaseline([94, 52, 40])).toBe(94); // NOT the median (52)
  });
  it("ignores a lone low-outlier week (a near-empty partial run)", () => {
    expect(recentBaseline([94, 3, 100, 96])).toBe(100);
  });
  it("empty → null (no baseline yet)", () => {
    expect(recentBaseline([])).toBeNull();
  });
});

describe("isStampede (rolling baseline) — relative spike, growth-proof", () => {
  const { archivedFloor: F, archivedCeiling: C } = PIPELINE_STAMPEDE;

  it("organic week-over-week growth is quiet (115 vs a 94 peak)", () => {
    expect(isStampede(115, 94, F, C)).toBe(false); // 1.22×
    expect(isStampede(94, 52, F, C)).toBe(false); // 1.81×, still under 2.0×
  });

  it("a real spike fires — above the floor AND ≥ 2.0× the busiest recent week", () => {
    expect(isStampede(200, 90, F, C)).toBe(true); // 2.2×
  });

  it("is growth-proof: a fixed count that used to trip the ceiling is fine once the baseline is high", () => {
    // 300 archived was a hard-ceiling alert; against a 200-archive norm it's only
    // 1.5× — normal for a calendar that big, so NO alert. No fixed number stales.
    expect(isStampede(300, 200, F, C)).toBe(false);
  });

  it("a small week can't ratio-spike below the floor (5 → 15 is not a stampede)", () => {
    expect(isStampede(15, 3, F, C)).toBe(false); // 5× but under the floor
  });

  it("no baseline (first run) → only the absolute ceiling can fire", () => {
    expect(isStampede(90, null, F, C)).toBe(false); // under the ceiling, no history
    expect(isStampede(C, null, F, C)).toBe(true); // a flood on the very first run
    expect(isStampede(90, undefined, F, C)).toBe(false);
  });
});

describe("stampedeReason — max baseline, names the offending stage(s)", () => {
  it("null when both stages are within trend of recent runs", () => {
    expect(stampedeReason(115, 40, [94, 90, 100], [43, 41, 40])).toBeNull();
  });
  it("robust: one anomalously LOW prior week doesn't fake a spike", () => {
    // Old prev-run logic: 115 vs a partial 40 = 2.9× → false alarm. Max holds (100).
    expect(stampedeReason(115, 40, [40, 94, 100, 96], [43, 41, 42, 40])).toBeNull();
  });
  it("names archived when it spikes above 2.0× the busiest recent week", () => {
    expect(stampedeReason(300, 40, [90, 94, 88], [43, 41, 40])).toContain("300 archived");
  });
  it("names both when both flood", () => {
    const r = stampedeReason(300, 250, [90, 94, 88], [40, 42, 41]);
    expect(r).toContain("300 archived");
    expect(r).toContain("250 deduped");
  });
  it("first-ever run (no recent runs) → ceiling backstop only", () => {
    expect(stampedeReason(300, 10, [], [])).toContain("300 archived"); // 300 ≥ 250 ceiling
    expect(stampedeReason(100, 10, [], [])).toBeNull(); // under both ceilings, no history
  });
});

describe("alert states", () => {
  it("failed pipeline: ⚠️ subject counts it, error text surfaces", () => {
    const { subject, text } = composeOpsDigest(
      healthy({ pipeline: { ...healthy().pipeline!, ok: false, error: "agent timeout in music band" } }),
      NOW,
    );
    expect(subject).toBe("⚠️ City Pulse ops — 1 alert (Jul 20)");
    expect(text).toContain("FAILED — agent timeout in music band");
  });

  it("killed run (finished_at null): the kill signature is named explicitly", () => {
    const { text } = composeOpsDigest(
      healthy({ pipeline: { ...healthy().pipeline!, finished_at: null } }),
      NOW,
    );
    expect(text).toContain("KILLED/INCOMPLETE");
  });

  it("coverage breach: alerts pass through verbatim and count toward the subject", () => {
    const { subject, text } = composeOpsDigest(
      healthy({
        coverageHealthy: false,
        coverageAlerts: ["[coverage] music: 3 events week of Jul 27 (floor 8) — THIN"],
      }),
      NOW,
    );
    expect(subject).toContain("1 alert");
    expect(text).toContain("floor 8");
  });

  it("multiple alerts pluralize", () => {
    const { subject } = composeOpsDigest(
      healthy({
        pipeline: { ...healthy().pipeline!, ok: false, error: "x" },
        coverageHealthy: false,
        coverageAlerts: ["breach"],
      }),
      NOW,
    );
    expect(subject).toContain("2 alerts");
  });
});

describe("the resilience contract", () => {
  it("a failed section renders 'unavailable' with its reason — and the email still composes", () => {
    const { subject, text } = composeOpsDigest(
      healthy({ errors: { engagement: "connection refused" } }),
      NOW,
    );
    expect(text).toContain("section unavailable: connection refused");
    expect(subject).toContain("alert"); // an unavailable section IS an alert
    expect(text).toContain("Trending"); // the rest of the cockpit still reports
  });

  it("every section can fail and the email still composes with all unavailable notices", () => {
    const errs = Object.fromEntries(
      ["pipeline", "coverage", "verify", "engagement", "trending", "subscribers", "index", "feeds"].map((k) => [k, "db down"]),
    );
    const { subject, text } = composeOpsDigest(healthy({ errors: errs }), NOW);
    expect(subject).toContain("8 alerts");
    expect(text.match(/section unavailable: db down/g)).toHaveLength(8);
  });
});

describe("the Index surface section (roadmap 3.1)", () => {
  it("reports live sitemap count with WoW", () => {
    const { text } = composeOpsDigest(healthy(), NOW);
    expect(text).toContain("121 URLs in the live sitemap (+3% WoW)");
  });
  it("first run: no prior sitemap number → 'first report'", () => {
    const { text } = composeOpsDigest(healthy({ prevSitemapUrls: null }), NOW);
    expect(text).toContain("121 URLs in the live sitemap (first report)");
  });
  it("unfetchable sitemap is an alert, not a crash", () => {
    const { subject, text } = composeOpsDigest(healthy({ sitemapUrls: null }), NOW);
    expect(text).toContain("sitemap not fetched");
    expect(subject).toContain("alert");
  });

  it("F2.4 not wired (search null): keeps the manual GSC glance line", () => {
    const { text } = composeOpsDigest(healthy({ search: null }), NOW);
    expect(text).toContain("demand side: check GSC Pages + Performance");
    expect(text).not.toContain("GSC impressions");
  });

  it("F2.4 wired: the demand number reads itself, with WoW, and no manual line", () => {
    const { text } = composeOpsDigest(
      healthy({ search: { impressions: 2100, clicks: 84, ctr: 0.04 }, prevSearchImpressions: 1800 }),
      NOW,
    );
    expect(text).toContain("2100 GSC impressions · 84 clicks (7d) (+17% WoW)");
    expect(text).toContain("indexed count: check GSC Pages");
    expect(text).not.toContain("demand side: check GSC Pages + Performance");
  });

  it("F2.4 wired, first impressions week: WoW is 'first report', not a fake delta", () => {
    const { text } = composeOpsDigest(
      healthy({ search: { impressions: 2100, clicks: 84, ctr: 0.04 }, prevSearchImpressions: null }),
      NOW,
    );
    expect(text).toContain("2100 GSC impressions · 84 clicks (7d) (first report)");
  });
});

describe("R2.3 — aux failures degrade; they don't kill their section", () => {
  it("a failed BASELINE read leaves Engagement fully reporting, WoW as first report, no alert", () => {
    const sections = buildSections(
      healthy({ prevTotals: null, errors: { engagement_prev: "db down" } }),
    );
    const eng = sections.find((s) => s.title === "Engagement (7d)")!;
    expect(eng.alert).toBe(false);
    expect(eng.lines.join("\n")).toContain("views 412 (first report)");
    expect(eng.lines.join("\n")).not.toContain("unavailable");
    expect(eng.lines.join("\n")).toContain("last baseline unreadable");
  });

  it("a failed digest-note read leaves Subscribers reporting, note line degraded, no alert", () => {
    const sections = buildSections(
      healthy({ lastDigestNote: null, errors: { digest_note: "db down" } }),
    );
    const subs = sections.find((s) => s.title === "Subscribers")!;
    expect(subs.alert).toBe(false);
    expect(subs.lines.join("\n")).toContain("84 subscribed");
    expect(subs.lines.join("\n")).not.toContain("last digest:");
    expect(subs.lines.join("\n")).toContain("last digest note unavailable");
  });

  it("a failed prev-sitemap read leaves Index reporting the live count, no alert", () => {
    const sections = buildSections(
      healthy({ prevSitemapUrls: null, errors: { index_prev: "db down" } }),
    );
    const idx = sections.find((s) => s.title === "Index surface")!;
    expect(idx.alert).toBe(false);
    expect(idx.lines.join("\n")).toContain("121 URLs in the live sitemap (first report)");
    expect(idx.lines.join("\n")).toContain("last count unreadable");
  });

  it("REAL engagement failure is still unavailable + alert — zeros are never reported as fact", () => {
    const sections = buildSections(
      healthy({
        engagement: { totals: { view: 0, ticket_click: 0, save: 0, calendar: 0 }, daily: [], top: [] },
        errors: { engagement: "connection refused" },
      }),
    );
    const eng = sections.find((s) => s.title === "Engagement (7d)")!;
    expect(eng.alert).toBe(true);
    expect(eng.lines.join("\n")).toContain("section unavailable");
    expect(eng.lines.join("\n")).not.toContain("views 0");
  });
});

// The gather moved out of the sender and into lib/ops-inputs.ts on 13 Sep 2026
// so /admin/ops could render the same inputs through the same formatter. These
// tripwires read source text, so they follow it — the assertions below are
// unchanged, they just point at where the gather actually lives now.
describe("R2.3 — gather-side tripwires (gatherer source)", () => {
  const src = ((): string => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const { join } = require("node:path") as typeof import("node:path");
    return readFileSync(join(__dirname, "..", "ops-inputs.ts"), "utf8");
  })();

  it("the fold examples are ordered DRIFT FIRST, not merely newest", () => {
    // Measured by a review against the real batch size: a drift fold reached
    // the printed five in under a third of the passes that made one, so the
    // section counted the judgement calls without ever naming them — the exact
    // failure it was built to end. Sort is stable, so recency still orders
    // within each group.
    expect(src).toContain("sort((a, b) => Number(b.drift) - Number(a.drift))");
    const sortAt = src.indexOf("Number(b.drift) - Number(a.drift)");
    const sliceAt = src.indexOf("slice(0, 5)", sortAt);
    expect(sortAt, "the drift sort must come before the five-row cap").toBeLessThan(sliceAt);
  });

  it("the fold example line MARKS a title-similarity match", () => {
    // Caught by mutation, 4 Nov 2026, and it is the same shape as the defect
    // this gate shipped with: the renderer's test asserts a hand-written
    // examples string, so deleting the marker HERE — where the line is
    // actually built — broke nothing. A drift fold is exactly the one whose
    // two titles are supposed to differ, so the line that puts them side by
    // side has to say which rule equated them.
    expect(src).toContain('(r.drift ? " (title similarity)" : "")');
    expect(src).toContain("drift7: rows.filter((r) => r.drift).length");
  });

  it("engagement goes through wrap with the STRICT read (failure-zeros can't pose as data)", () => {
    expect(src).toContain('wrap("engagement", emptyEngagement, () => getEngagementStrict(7))');
    expect(src).not.toContain("await getEngagement(7)");
  });

  it("a timed-out Actions read THROWS rather than posing as 'not configured'", () => {
    // null is the defined "no token" state and is deliberately quiet. A GitHub
    // outage wearing that costume is the exact blindness this section ends, so
    // the configured check runs BEFORE the deadline and a timeout throws.
    expect(src).toContain("if (!actionsConfigured()) return null;");
    expect(src).toContain('throw new Error("GitHub Actions read timed out")');
    expect(src).not.toContain("withDeadline(getActionsHealth(), ACTIONS_BUDGET_MS, null)");
  });

  it("the decline history is its own aux read, so a failure costs one line", () => {
    expect(src).toContain('wrap<Record<string, number>[]>("baseline_series", [], prevRunSeries)');
    expect(src).toContain("baselineSeries(await baselineRows())");
  });

  it("all three WoW baselines come through the ONE age-guarded read", () => {
    // Three byte-identical copies of `select totals ... limit 1` is how the
    // engagement, sitemap and GSC baselines each came to compare today against
    // this morning. One definition, three callers, each keeping its own key.
    expect(src).not.toContain("select totals from ops_digest_runs order by sent_at desc limit 1");
    expect(src).toContain("async function prevRunTotals()");
    expect(src.split("prevRunTotals()").length - 1).toBe(4); // 1 declaration + 3 callers
    expect(src).toContain("pickBaseline(await baselineRows())");
  });

  it("aux reads carry their own keys — no more collisions with real sections", () => {
    expect(src).toContain('"engagement_prev"');
    expect(src).toContain('"digest_note"');
    expect(src).toContain('"index_prev"');
  });

  // This one guards the SENDER, not the gatherer: the baseline write is the
  // last thing main() does, and it stayed behind when the gather moved.
  it("a failed engagement run never writes the WoW baseline", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const { join } = require("node:path") as typeof import("node:path");
    const sender = readFileSync(join(__dirname, "..", "..", "scripts", "send-ops-digest.ts"), "utf8");
    expect(sender.indexOf("inputs.errors.engagement")).toBeGreaterThan(-1);
    expect(sender.indexOf("inputs.errors.engagement")).toBeLessThan(
      sender.indexOf("insert into ops_digest_runs"),
    );
  });
});

describe("the gatherer and the page cannot drift apart", () => {
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  const { join } = require("node:path") as typeof import("node:path");
  const read = (...p: string[]) => readFileSync(join(__dirname, "..", "..", ...p), "utf8");

  it("both the email and the admin page call the SAME gatherer and formatter", () => {
    // The point of moving gather() into lib/ was that /admin/ops and the Monday
    // email are the same report. If either grows its own gather, this fails.
    const page = read("app", "admin", "ops", "page.tsx");
    const sender = read("scripts", "send-ops-digest.ts");
    for (const [name, srcText] of [["page", page], ["sender", sender]] as const) {
      expect(srcText, name).toContain("gatherOpsInputs");
    }
    expect(page).toContain("buildSections");
    expect(sender).toContain("composeOpsDigest");
    // …and neither may re-implement the gather locally.
    expect(page).not.toContain("select ");
    expect(sender).not.toContain("async function gather(");
  });
});

describe("R2.4 — the operator email escapes what it interpolates", () => {
  it("a markup-bearing title renders as text in HTML, untouched in plain text", () => {
    const { html, text } = composeOpsDigest(
      healthy({
        engagement: {
          ...healthy().engagement,
          top: [{ title: "Beauty & the Beast <Preview>" } as never],
        },
        trending: { count: 3, top: ['<script>alert(1)</script>', "B", "C"] },
      }),
      NOW,
    );
    expect(html).toContain("Beauty &amp; the Beast &lt;Preview&gt;");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<Preview>");
    expect(text).toContain("Beauty & the Beast <Preview>"); // plain text stays plain
  });

  it("a markup-bearing DB error string cannot inject into the inbox", () => {
    const { html } = composeOpsDigest(
      healthy({ errors: { pipeline: 'boom <img src=x onerror="steal()">' } }),
      NOW,
    );
    expect(html).toContain("&lt;img src=x onerror=&quot;steal()&quot;&gt;");
    expect(html).not.toContain("<img src=x");
  });
});

describe("Feeds section (F2.5)", () => {
  it("reports total clicks and the top feeds", () => {
    const { text } = composeOpsDigest(healthy(), NOW);
    expect(text).toContain("9 calendar-subscribe clicks (7d)");
    expect(text).toContain("venue-first-avenue: 5");
  });
  it("zero clicks reads as a quiet 'feeds are new', NOT an alert", () => {
    const sections = buildSections(healthy({ feeds: { clicks7: 0, top: [] } }));
    const feeds = sections.find((s) => s.title === "Feeds")!;
    expect(feeds.alert).toBe(false);
    expect(feeds.lines[0]).toContain("feeds are new");
  });
  it("singular click grammar", () => {
    const sections = buildSections(healthy({ feeds: { clicks7: 1, top: [{ label: "uptown", count: 1 }] } }));
    const feeds = sections.find((s) => s.title === "Feeds")!;
    expect(feeds.lines[0]).toBe("1 calendar-subscribe click (7d)");
  });
  it("a gather failure is an unavailable alert, not a crash", () => {
    const sections = buildSections(healthy({ errors: { feeds: "db down" } }));
    const feeds = sections.find((s) => s.title === "Feeds")!;
    expect(feeds.alert).toBe(true);
    expect(feeds.lines[0]).toContain("unavailable");
  });
});

describe("digest staleness — catching a MISSED weekly send", () => {
  // Aug 6 2026: GitHub's hosted runners never acquired the job; it timed out with
  // zero steps run. No digest_sends row was written, and the ops digest kept
  // printing "last digest: 2 personalized" from the PREVIOUS week — so a missed
  // send to every subscriber went unnoticed for 13 days. This is that alarm.
  const subsOf = (over: Partial<OpsInputs>) =>
    buildSections(healthy(over)).find((s) => s.title === "Subscribers")!;

  it("a normal week shows the age but does not alert (Thu send, Mon report = 4 days)", () => {
    const s = subsOf({ lastDigestDaysAgo: 4 });
    expect(s.alert).toBe(false);
    expect(s.lines.join(" ")).not.toContain("MISSED");
    // Visible even when healthy — an absent line reads like an absent check,
    // which is precisely how the Aug 6 miss hid for 13 days.
    expect(s.lines.join(" ")).toContain("last successful send: 4 days ago");
  });

  it("singular grammar at one day", () => {
    expect(subsOf({ lastDigestDaysAgo: 1 }).lines.join(" ")).toContain("1 day ago");
  });

  it("stays quiet right up to the threshold — GitHub is routinely hours late", () => {
    expect(subsOf({ lastDigestDaysAgo: DIGEST_STALE_DAYS - 1 }).alert).toBe(false);
  });

  it("a skipped Thursday (11 days by the next Monday) fires the alert", () => {
    const s = subsOf({ lastDigestDaysAgo: 11 });
    expect(s.alert).toBe(true);
    expect(s.lines.join(" ")).toContain("11 days ago");
    expect(s.lines.join(" ")).toContain("MISSED");
  });

  it("names the workflow to check, so the alert is actionable", () => {
    expect(subsOf({ lastDigestDaysAgo: 11 }).lines.join(" ")).toContain("Weekly Email Digest");
  });

  it("no send recorded yet reads honestly and does NOT cry wolf", () => {
    const s = subsOf({ lastDigestDaysAgo: null });
    expect(s.alert).toBe(false);
    expect(s.lines.join(" ")).toContain("no successful digest send recorded yet");
  });

  it("a failed age read says so — never a silent \"looks fine\"", () => {
    const s = subsOf({ lastDigestDaysAgo: null, errors: { digest_age: "db down" } });
    expect(s.lines.join(" ")).toContain("could not check for a missed send");
    // …and it must NOT render the whole Subscribers section unavailable (R2.3:
    // an aux read failing can't take out this week's good numbers).
    expect(s.lines.join(" ")).toContain("84 subscribed");
  });
});
describe("Queue — the backstop that keeps a report from sitting unseen", () => {
  const queueOf = (q: Partial<OpsInputs["queue"]>) =>
    buildSections(
      healthy({
        queue: {
          submissions: 0,
          reports: 0,
          oldestReportDays: null,
          musicReview: 0,
          verifyFlags: 0,
          verifyFlagExamples: [],
          ...q,
        },
      }),
    ).find((s) => s.title === "Queue")!;

  it("an empty queue is the NORMAL state — never an alert", () => {
    // This is the load-bearing one: if a quiet week alerted, every ordinary week
    // would say "⚠️ 1 alert" and the subject-line signal would be worthless.
    const q = queueOf({});
    expect(q.alert).toBe(false);
    expect(q.lines[0]).toContain("nothing waiting");
  });

  it("counts music listings a venue calendar disagrees with", () => {
    const q = queueOf({ musicReview: 1 });
    expect(q.lines.join(" ")).toContain("1 music listing a venue calendar disagrees with → /admin");
    expect(q.alert).toBe(false); // a queue is not an emergency
  });

  it("a review flag that no longer applies does not keep the queue looking busy", () => {
    // The flag is an append-only audit row, so "open" is computed from the
    // listing's current state. Nineteen flags were only ever one open item.
    const q = queueOf({ musicReview: 0 });
    expect(q.lines[0]).toContain("nothing waiting");
  });
  it("counts pending submissions and reports, with a link to each queue", () => {
    const q = queueOf({ submissions: 2, reports: 1 });
    expect(q.lines.join(" ")).toContain("2 submissions awaiting review → /admin/submissions");
    expect(q.lines.join(" ")).toContain("1 listing report awaiting review → /admin/reports");
  });

  it("pending items alone are not an alert — a queue is not an emergency", () => {
    expect(queueOf({ submissions: 5, reports: 1, oldestReportDays: 1 }).alert).toBe(false);
  });

  it("a report left sitting IS an alert — a cancelled event may still be live", () => {
    const q = queueOf({ reports: 1, oldestReportDays: STALE_REPORT_DAYS });
    expect(q.alert).toBe(true);
    expect(q.lines.join(" ")).toContain("may still be live");
  });

  it("a gather failure degrades to unavailable, not a fake zero", () => {
    // Reporting "nothing waiting" when the query threw would be the worst
    // possible lie here — it's the exact case the backstop exists for.
    const q = buildSections(healthy({ errors: { queue: "db down" } })).find((s) => s.title === "Queue")!;
    expect(q.alert).toBe(true);
    expect(q.lines[0]).toContain("unavailable");
  });
});

describe("quiet states that are NOT alerts", () => {
  it("dark trending is expected while stats accumulate — no alarm", () => {
    const sections = buildSections(healthy({ trending: { count: 0, top: [] } }));
    const trending = sections.find((s) => s.title === "Trending")!;
    expect(trending.alert).toBe(false);
    expect(trending.lines[0]).toContain("dark");
  });
  it("no pipeline rows yet IS an alert (the cockpit should notice silence)", () => {
    const sections = buildSections(healthy({ pipeline: null }));
    expect(sections.find((s) => s.title === "Pipeline")!.alert).toBe(true);
  });
});

describe("Self-check — where the calendar contradicts itself", () => {
  const selfOf = (c: Partial<OpsInputs["contradictions"]>) =>
    buildSections(
      healthy({
        contradictions: { conflicts: 0, duplicates: 0, placeholderVenues: 0, placeholderTitles: 0, examples: [], dupExamples: [], titleExamples: [], ...c },
      }),
    ).find((s) => s.title === "Self-check")!;

  it("a clean calendar is not an alert", () => {
    const s = selfOf({});
    expect(s.alert).toBe(false);
    expect(s.lines[0]).toContain("does not contradict itself");
  });

  it("a CLASH alerts — one of the two is false and live on the site", () => {
    const s = selfOf({ conflicts: 2, examples: ["2026-09-14 · First Avenue (both 20:00): \"A\" / \"B\""] });
    expect(s.alert).toBe(true);
    expect(s.lines[0]).toContain("2 clashes");
    expect(s.lines.join(" ")).toContain("First Avenue");
  });

  it("reports placeholder TITLES without alerting, with examples", () => {
    const s = selfOf({
      placeholderTitles: 21,
      titleExamples: ['2026-09-03 · Turf Club: "Turf Club Show (Sep 3)"'],
    });
    expect(s.alert).toBe(false);
    expect(s.lines.join(" ")).toContain("21 listings whose TITLE names no event");
    expect(s.lines.join(" ")).toContain("Turf Club Show (Sep 3)");
  });
  // REPLACES "duplicates report WITHOUT alerting — untidy, not untrue".
  // Measured 29 Oct 2026: that stance was wrong. While BOTH rows of a duplicate
  // pair are live, each blocks the other's weekly re-find — withoutLiveDuplicates
  // excludes an incoming row from comparison with itself by event_key but not
  // with its twin — so neither row can receive a cancellation or a time change.
  // Two live rows were in that state when this test was written.
  it("a duplicate ALERTS, because while both rows are live neither can update", () => {
    const s = selfOf({ duplicates: 26, dupExamples: ["Nov 1 · Minnesota Children's Museum: A vs B"] });
    expect(s.alert).toBe(true);
    expect(s.lines.join(" ")).toContain("26 probable duplicates");
    expect(s.lines.join(" ")).toContain("neither can be updated");
    // named, not just counted: this line is the only report such a pair gets
    expect(s.lines.join(" ")).toContain("Minnesota Children's Museum");
  });

  it("a placeholder venue still reports without alerting", () => {
    const s = selfOf({ placeholderVenues: 6 });
    expect(s.alert).toBe(false);
    expect(s.lines.join(" ")).toContain("6 listings whose venue names no place");
  });

  it("says one clash, one duplicate — not 1 clashes", () => {
    const s = selfOf({ conflicts: 1, duplicates: 1, placeholderVenues: 1 });
    const t = s.lines.join(" ");
    expect(t).toContain("1 clash —");
    expect(t).toContain("1 probable duplicate ");
    expect(t).toContain("1 listing whose");
  });

  it("a failed read says unavailable and alerts — never a reassuring zero", () => {
    const s = buildSections(healthy({ errors: { contradictions: "db down" } })).find(
      (x) => x.title === "Self-check",
    )!;
    expect(s.alert).toBe(true);
    expect(s.lines[0]).toContain("unavailable");
  });
});

/**
 * RUN FOLDS — the review channel for a gate whose mistakes are invisible.
 *
 * planRunFolds (lib/multiday.ts) stops a weekly re-find of a long run being
 * minted as a fresh row. It does that by DECLINING AN INSERT, so a wrong fold
 * leaves nothing on the site to notice: before this section its only traces
 * were an admin_audit row, in a table the app has no read path for, and a
 * console.log in the Actions run log. These tests hold the section to naming
 * the folds rather than counting them — a count cannot be reviewed.
 */
describe("Run folds — what the write gate suppressed", () => {
  const foldsOf = (f: Partial<OpsInputs["folds"]>) =>
    buildSections(healthy({ folds: { count7: 0, drift7: 0, examples: [], ...f } })).find(
      (s) => s.title === "Run folds",
    )!;

  it("no folds is reported plainly, and is not an alert", () => {
    // A week with no long run in the batch folds nothing. That is the normal
    // state, so alerting on it would train the reader to ignore the section.
    const s = foldsOf({});
    expect(s.alert).toBe(false);
    expect(s.lines).toEqual(["no re-finds folded in the last 7 days"]);
  });

  it("names BOTH titles, because a count cannot be reviewed", () => {
    // The suppressed row and the keeper can be worded differently — that is
    // what the alias key is for — and that is exactly when the operator needs
    // to see the two side by side rather than a uuid stub.
    const s = foldsOf({
      count7: 3,
      examples: [
        '2026-11-09 · "Monsters on Vacation – Special Exhibit" → kept "Monsters on Vacation (Special Exhibit)", span unchanged',
        '2026-11-09 · "Como Park Zoo – Daily General Admission" → kept "Como Park Zoo – Daily General Admission", run extended to 2026-12-09',
      ],
    });
    expect(s.alert).toBe(false);
    expect(s.lines[0]).toBe("3 re-finds folded onto a run already listed");
    const text = s.lines.join(" ");
    expect(text).toContain("Monsters on Vacation – Special Exhibit");
    expect(text).toContain('kept "Monsters on Vacation (Special Exhibit)"');
    expect(text).toContain("run extended to 2026-12-09");
    expect(text).toContain("span unchanged");
  });

  it("says one re-find, not 1 re-finds", () => {
    expect(foldsOf({ count7: 1, examples: ['2026-11-09 · "X" → kept "Y", span unchanged'] }).lines[0]).toBe(
      "1 re-find folded onto a run already listed",
    );
  });

  it("counts the title-similarity folds separately — they are the judgement calls", () => {
    // A key match is two spellings of one name; a drift match is the gate
    // deciding two similar names are one event, and that is the fold that can
    // equate two REAL events. Measured 4 Nov 2026: the drift rule keeps a
    // title the Minnesota Children's Museum does not publish, because the
    // keeper is whichever row was found first. The count has to survive the
    // examples being truncated to five, so it is its own line.
    const s = foldsOf({
      count7: 9,
      drift7: 2,
      examples: ['2026-11-09 · "Monsters on Vacation" → kept "Monsters on Summer Vacation" (title similarity), span unchanged'],
    });
    expect(s.lines[0]).toBe("9 re-finds folded onto a run already listed");
    expect(s.lines[1]).toBe("2 of them matched on title similarity, not an identical name");
    expect(s.lines.join(" ")).toContain("(title similarity)");
  });

  it("says nothing about similarity when every fold was an exact key match", () => {
    // The ordinary week. A line reading "0 of them matched on title
    // similarity" is noise, and noise is what trains a reader to skim.
    const s = foldsOf({ count7: 4, drift7: 0, examples: ['2026-11-09 · "X" → kept "Y", span unchanged'] });
    expect(s.lines.join(" ")).not.toContain("similarity");
    expect(s.alert).toBe(false);
  });

  it('does not call them WEEKLY re-finds — the venue import and reader submissions fold too', () => {
    // foldRunRefinds sits inside upsertEvents, which scripts/import-venues.ts
    // and lib/submission-publish.ts also call. Only one of the callers is the
    // weekly pass, and the audit row records no caller to tell them apart.
    expect(foldsOf({ count7: 2, examples: ["a", "b"] }).lines[0]).not.toContain("weekly");
  });

  it("a failed read says unavailable and alerts — never a reassuring zero", () => {
    // The dangerous failure: the read throws, the section prints "no re-finds
    // folded", and a gate that is dropping rows reads as a quiet week.
    const s = buildSections(healthy({ errors: { folds: "db down" } })).find(
      (x) => x.title === "Run folds",
    )!;
    expect(s.alert).toBe(true);
    expect(s.lines[0]).toContain("unavailable");
    expect(s.lines.join(" ")).not.toContain("no re-finds folded");
  });
});

/**
 * REPORTS SECTION (Sep 2026) — the Marley/Fillmore incident.
 *
 * The Queue section counted "1 listing report awaiting review" while a listing
 * nobody could stand behind was live on the site. A count is not actionable;
 * this section carries the reader's words, what the automated check found, and
 * the two buttons.
 */
describe("Reports section", () => {
  const report = (over: Partial<NonNullable<OpsInputs["reports"]>[number]> = {}) => ({
    title: "Damian 'Jr. Gong' Marley & Stephen Marley",
    venue: "The Fillmore Minneapolis",
    start: "2026-09-05 19:00",
    kind: "removal",
    reason: "The show is wrong. Masego tonight at Fillmore",
    verdict: "supported",
    verdictLine: "The check agrees with the reporter — the listing looks wrong.",
    actions: [
      { label: "Take it down", href: "https://x/report-action?id=1&a=delete&t=aaa", danger: true },
      { label: "Keep it", href: "https://x/report-action?id=1&a=keep&t=bbb" },
    ],
    ...over,
  });

  const sectionsFor = (reports: OpsInputs["reports"]) =>
    buildSections(healthy({ reports }));

  it("does not exist when nothing is pending", () => {
    // An empty block every week is noise; the Queue line already says so.
    expect(sectionsFor([]).find((s) => s.title === "Reports")).toBeUndefined();
    expect(sectionsFor(undefined).find((s) => s.title === "Reports")).toBeUndefined();
  });

  it("alerts when the check backs the reporter", () => {
    const s = sectionsFor([report()]).find((x) => x.title === "Reports")!;
    expect(s.alert).toBe(true);
    expect(s.lines[0]).toMatch(/1 of 1 checked report looks like a real problem/);
  });

  it("does not alert when nothing was confirmed wrong", () => {
    const s = sectionsFor([report({ verdict: "contradicted" })]).find((x) => x.title === "Reports")!;
    expect(s.alert).toBe(false);
    expect(s.lines[0]).toMatch(/none confirmed wrong/);
  });

  it("carries the reader's words, the verdict and both buttons per item", () => {
    const s = sectionsFor([report()]).find((x) => x.title === "Reports")!;
    expect(s.items).toHaveLength(1);
    expect(s.items![0].lines.join(" ")).toContain("Masego tonight at Fillmore");
    expect(s.items![0].lines.join(" ")).toContain("looks wrong");
    expect(s.items![0].actions!.map((a) => a.label)).toEqual(["Take it down", "Keep it"]);
  });

  it("renders the buttons as real links in the HTML and as URLs in the text", () => {
    const { html, text } = composeOpsDigest(healthy({ reports: [report()] }), new Date("2026-09-07T12:00:00Z"));
    expect(html).toContain('href="https://x/report-action?id=1&amp;a=delete&amp;t=aaa"');
    expect(html).toContain(">Take it down</a>");
    expect(text).toContain("Take it down: https://x/report-action?id=1&a=delete&t=aaa");
  });

  it("escapes the reader's prose — it is a stranger's input", () => {
    const { html } = composeOpsDigest(
      healthy({ reports: [report({ reason: '<img src=x onerror="alert(1)">' })] }),
      new Date("2026-09-07T12:00:00Z"),
    );
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });

  it("says so plainly when a report has not been checked yet", () => {
    const s = sectionsFor([report({ verdict: "unchecked", verdictLine: "Not checked yet — run `npm run check-reports`." })])
      .find((x) => x.title === "Reports")!;
    expect(s.alert).toBe(false);
    expect(s.items![0].lines.join(" ")).toMatch(/Not checked yet/);
  });
});

/**
 * VERIFY FLAGS IN THE QUEUE (Sep 2026).
 *
 * Every `verify_flag` row ever written was invisible — nothing read the table.
 * A pass that raises its hand into a void is not an instrument.
 */
describe("Queue — verify flags are visible", () => {
  const q = (over: Partial<OpsInputs["queue"]>) =>
    buildSections(
      healthy({
        queue: {
          submissions: 0,
          reports: 0,
          oldestReportDays: null,
          musicReview: 0,
          verifyFlags: 0,
          verifyFlagExamples: [],
          ...over,
        },
      }),
    ).find((s) => s.title === "Queue")!;

  it("a flagged listing still live is an alert", () => {
    const s = q({
      verifyFlags: 1,
      verifyFlagExamples: ['wrong_event: "Damian Marley" @ The Fillmore · Sep 05'],
    });
    expect(s.alert).toBe(true);
    expect(s.lines.join(" ")).toMatch(/1 listing the verify pass flagged, still live/);
    expect(s.lines.join(" ")).toContain("Damian Marley");
  });

  it("does not report an empty queue as empty when flags are open", () => {
    const s = q({ verifyFlags: 2 });
    expect(s.lines.join(" ")).not.toMatch(/nothing waiting/);
  });

  it("stays quiet and unalarmed when there are none", () => {
    const s = q({});
    expect(s.alert).toBe(false);
    expect(s.lines.join(" ")).toMatch(/nothing waiting/);
  });
});

describe("judgeVerification — a dying pass must not read as a quiet week", () => {
  it("raises a flag when nothing was re-verified in seven days", () => {
    const r = judgeVerification(0, 68);
    expect(r.alert).toBe(true);
    expect(r.lines[0]).toMatch(/NOTHING re-verified/);
  });

  it("stays calm when the pass is working", () => {
    const r = judgeVerification(41, 68);
    expect(r.alert).toBe(false);
    expect(r.lines[0]).toBe("41 events re-verified against sources in the last 7 days");
  });

  it("always reports the never-verified backlog, working or not", () => {
    for (const n of [0, 41]) {
      expect(judgeVerification(n, 345).lines[1]).toBe("345 upcoming events have never been verified");
    }
  });

  it("treats a nonsense count as dead rather than as success", () => {
    expect(judgeVerification(NaN, 10).alert).toBe(true);
    expect(judgeVerification(-3, 10).alert).toBe(true);
  });
});

describe("Source check section — the alarm lands where it gets read", () => {
  const find = (i: OpsInputs) => buildSections(i, NOW).find((s) => s.title === "Source check")!;

  it("exists at all, which is the entire point", () => {
    // It was a tile on /admin/ops or nothing, and the Actions tile was already
    // red for four Mondays without producing action. A verdict nobody opens is
    // not an instrument.
    expect(find(healthy())).toBeTruthy();
  });

  it("is quiet on a healthy sweep", () => {
    const s = find(healthy());
    expect(s.alert).toBe(false);
    expect(s.lines[0]).toMatch(/the latest sweep read 372 of 400 cited pages/);
  });

  it("ALERTS when nothing has been checked for four weeks", () => {
    const s = find(
      healthy({
        sourceSweep: {
          newestIso: "2026-06-22T06:10:00Z", // 28 days before NOW
          pagesSwept: 0, pagesTotal: 593, pagesExpected: 400,
          neverChecked: 502, listings: 902, runWindowHours: 24,
          unverifiedBy: [{ category: "not-an-index", listings: 348 }, { category: "blocked", listings: 59 }],
        },
      }),
    );
    expect(s.alert).toBe(true);
    // NOW is Monday 20 Jul; the stamp is 22 Jun, so 29 Jun, 6, 13 and 20 Jul
    // all came and went unstamped.
    expect(s.lines[0]).toMatch(/4 scheduled sweeps missed/);
    expect(s.lines[0]).toMatch(/it runs every 7 days/);
  });

  it("counts into the subject line, so a phone shows it without opening anything", () => {
    const dead = healthy({
      sourceSweep: {
        newestIso: "2026-06-22T06:10:00Z",
        pagesSwept: 0, pagesTotal: 593, pagesExpected: 400,
        neverChecked: 502, listings: 902, runWindowHours: 24,
        unverifiedBy: [{ category: "not-an-index", listings: 348 }],
      },
    });
    const before = composeOpsDigest(healthy(), NOW).subject;
    const after = composeOpsDigest(dead, NOW).subject;
    expect(before).toContain("all green");
    expect(after).toMatch(/⚠️ City Pulse ops — 1 alert/);
  });

  it("alerts when its own read failed, instead of reporting a quiet green", () => {
    const s = find(healthy({ errors: { source_sweep: "db down" } }));
    expect(s.alert).toBe(true);
    expect(s.lines[0]).toContain("section unavailable: db down");
  });

  it("alerts on a null measurement even with no recorded error", () => {
    // `wrap` falls back to null. A section that rendered that as nothing to see
    // would be the exact shape of the bug: silence reading as health.
    const s = find(healthy({ sourceSweep: null }));
    expect(s.alert).toBe(true);
    expect(s.lines[0]).toMatch(/unavailable/);
  });

  it("alerts on `unknown` — we could not tell is never green", () => {
    const s = find(
      healthy({
        sourceSweep: {
          newestIso: null,
          pagesSwept: 0, pagesTotal: 0, pagesExpected: 0,
          neverChecked: 0, listings: 0, runWindowHours: 24,
          unverifiedBy: [],
        },
      }),
    );
    expect(s.alert).toBe(true);
    expect(s.lines[0]).toMatch(/no source check on record/);
  });

  it("renders into the email body, not just the section list", () => {
    const { html, text } = composeOpsDigest(healthy(), NOW);
    expect(text).toContain("Source check");
    expect(html).toContain("Source check");
  });
});

describe("A7 — the PC runner fails loudly (Dec 2026 retro)", () => {
  const NOW_A7 = new Date("2026-12-07T14:00:00Z");
  const section = (i: OpsInputs) => buildSections(i, NOW_A7).find((s) => s.title === "PC runner");

  it("a healthy Monday is quiet: Thursday verify, Sunday research", () => {
    const v = judgeRunner({ verifyDays: 4.1, researchDays: 0.9 });
    expect(v.alert).toBe(false);
    expect(v.lines).toEqual(["last verify pass 4 days ago", "last research run started less than a day ago"]);
  });

  it("one skipped verify pass alerts at the boundary, not before", () => {
    expect(judgeRunner({ verifyDays: RUNNER_STALE.verifyDays - 0.01, researchDays: 1 }).alert).toBe(false);
    const v = judgeRunner({ verifyDays: RUNNER_STALE.verifyDays, researchDays: 1 });
    expect(v.alert).toBe(true);
    expect(v.lines[0]).toContain("at least one was skipped");
  });

  it("a skipped Sunday research alerts at 8 days", () => {
    expect(judgeRunner({ verifyDays: 1, researchDays: 7.9 }).alert).toBe(false);
    const v = judgeRunner({ verifyDays: 1, researchDays: 8 });
    expect(v.alert).toBe(true);
    expect(v.lines[1]).toContain("Sunday's run on the PC was skipped");
  });

  it("nothing recorded is an alert, never a quiet green", () => {
    expect(judgeRunner({ verifyDays: null, researchDays: null })).toEqual({
      alert: true,
      lines: ["⚠️ no verify pass has ever stamped a listing", "⚠️ no research run recorded"],
    });
    expect(judgeRunner({ verifyDays: NaN, researchDays: 1 }).alert).toBe(true);
  });

  it("renders its own section, unavailable on a failed read, absent when not gathered", () => {
    expect(section(healthy())).toBeUndefined();
    expect(section(healthy({ runner: { verifyDays: 7, researchDays: 1 } }))!.alert).toBe(true);
    const broken = section(healthy({ errors: { runner: "timeout" } }))!;
    expect(broken.alert).toBe(true);
    expect(broken.lines.join(" ")).toContain("timeout");
  });
});

describe("A1/A2 — the engagement line (Dec 2026 retro)", () => {
  const eng = (i: OpsInputs) => buildSections(i, new Date("2026-12-07T14:00:00Z")).find((s) => s.title === "Engagement (7d)")!;

  it("leads with ticket clicks, which crawlers don't make", () => {
    expect(eng(healthy()).lines[0]).toMatch(/^ticket clicks 38 .* · views 412 /);
  });

  it("counts arrivals from our email, including zero", () => {
    expect(eng(healthy({ emailArrivals7: 17 })).lines).toContain("17 event-page arrivals from our email");
    expect(eng(healthy({ emailArrivals7: 0 })).lines).toContain("0 event-page arrivals from our email");
  });

  it("says unreadable instead of printing a zero, and is silent when not gathered", () => {
    const broken = eng(healthy({ emailArrivals7: null, errors: { email_arrivals: "timeout" } }));
    expect(broken.lines).toContain("email arrivals: unreadable this week");
    expect(broken.lines.join(" ")).not.toContain("0 event-page arrivals");
    expect(eng(healthy()).lines.join(" ")).not.toContain("email");
  });
});

describe("A6 — Hidden by the verify pass (Dec 2026 retro)", () => {
  const sec = (i: OpsInputs) => buildSections(i, new Date("2026-12-07T14:00:00Z")).find((s) => s.title === "Hidden by the verify pass");
  const one = { id: "x", title: "David Cook", venue: "The Hook and Ladder Theater", day: "Thu Dec 10, 19:30", actions: [{ label: "Put it back", href: "https://x/event-action?id=x&t=y" }] };

  it("lists each hidden listing with its own Put it back button, without alerting", () => {
    const s = sec(healthy({ autoHidden: [one] }))!;
    expect(s.alert).toBe(false);
    expect(s.lines[0]).toMatch(/^1 listing hidden this week/);
    expect(s.items).toEqual([{ lines: ["David Cook — The Hook and Ladder Theater · Thu Dec 10, 19:30"], actions: one.actions }]);
  });

  it("absent when nothing was hidden or not gathered; alerts when the read failed", () => {
    expect(sec(healthy({ autoHidden: [] }))).toBeUndefined();
    expect(sec(healthy()))  .toBeUndefined();
    expect(sec(healthy({ errors: { auto_hidden: "timeout" } }))!.alert).toBe(true);
  });

  it("the button reaches the email HTML as a link", () => {
    expect(composeOpsDigest(healthy({ autoHidden: [one] }), new Date("2026-12-07T14:00:00Z")).html).toContain("event-action?id=x");
  });
});
