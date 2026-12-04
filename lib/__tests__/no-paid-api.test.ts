import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { inboxLagWarning, INBOX_LAG_WARN_MINUTES } from "../report-check";

/**
 * NOTHING SCHEDULED MAY CALL THE ANTHROPIC API (4 Dec 2026).
 *
 * The Console showed auto-reload on and the card charged about $10 on each of
 * Nov 19, Nov 26, Dec 1 and Dec 4 — the days GitHub ran a paid verify because the
 * local pass came in under its floor. Taren's call: every check runs as a
 * scheduled task on the Claude subscription, and a short week stays short rather
 * than being paid for. These pin it from the files, so a "fallback" added back to
 * a workflow fails the suite instead of reaching the card.
 */
const ROOT = join(__dirname, "..", "..");
const WF_DIR = join(ROOT, ".github", "workflows");
const workflows = readdirSync(WF_DIR)
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => ({ f, text: readFileSync(join(WF_DIR, f), "utf8") }));

describe("no GitHub workflow can bill the API", () => {
  it("finds the workflows it is guarding", () => {
    expect(workflows.map((w) => w.f)).toContain("weekly-research.yml");
    expect(workflows.map((w) => w.f)).toContain("weekly-digest.yml");
  });

  it("no workflow is handed the API key", () => {
    for (const { f, text } of workflows) expect(text, f).not.toContain("secrets.ANTHROPIC_API_KEY");
  });

  it("no workflow runs a script whose default path calls the model", () => {
    // research, verify, the inbox (old default), reels and the hand-run tools.
    const paid = /npm run (pipeline|verify|inbox|reels(?!:publish)|research-places|resweep-verified|restore-drafted)\b/;
    for (const { f, text } of workflows) expect(text, f).not.toMatch(paid);
  });
});

describe("the inbox makes no model call", () => {
  const script = readFileSync(join(ROOT, "scripts", "check-inbox.ts"), "utf8");
  const agent = readFileSync(join(ROOT, "lib", "agents", "research-agent.ts"), "utf8");

  it("check-inbox imports nothing that can reach the API", () => {
    expect(script).not.toMatch(/research-agent|@anthropic-ai\/sdk|ANTHROPIC_API_KEY/);
  });

  it("the paid inbox checks are gone from the agent module", () => {
    expect(agent).not.toMatch(/checkReportedListings|checkSubmissions/);
  });

  it("the forms no longer dispatch a GitHub run", () => {
    for (const f of ["report-actions.ts", "submit-actions.ts"]) {
      expect(readFileSync(join(ROOT, "lib", f), "utf8"), f).not.toMatch(/dispatchReportCheck|check-dispatch/);
    }
  });

  it("--from only saves answers for items the queue sent out", () => {
    // A report that arrives mid-run must wait for the next run, not be marked
    // "no verdict" against answers that never saw it.
    expect(script).toMatch(/pendingReports\.filter\(\(r\) => sentReports\.has\(r\.id\)\)/);
    expect(script).toMatch(/pendingSubs\.filter\(\(s\) => sentSubs\.has\(s\.id\)\)/);
  });
});

describe("inboxLagWarning — missed local runs, not a slow schedule", () => {
  it("is silent with nothing to judge", () => {
    expect(inboxLagWarning(undefined)).toBeUndefined();
    expect(inboxLagWarning(NaN)).toBeUndefined();
    expect(inboxLagWarning(Infinity)).toBeUndefined();
  });

  it("is silent for an overnight wait, the longest the schedule allows", () => {
    // Filed 22:01, just after the last run; checked at 08:00. About ten hours.
    expect(inboxLagWarning(10 * 60)).toBeUndefined();
    expect(inboxLagWarning(INBOX_LAG_WARN_MINUTES)).toBeUndefined();
  });

  it("speaks one minute past the threshold, in hours, naming the causes", () => {
    const w = inboxLagWarning(INBOX_LAG_WARN_MINUTES + 1)!;
    expect(w).toContain("12 hours");
    expect(w).toContain("citypulse-inbox");
    expect(inboxLagWarning(26 * 60 + 30)).toContain("26 hours");
  });

  it("takes a threshold", () => {
    expect(inboxLagWarning(90, 120)).toBeUndefined();
    expect(inboxLagWarning(150, 120)).toBeDefined();
  });
});

describe("reels make no model call (step 2, Dec 2026)", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(join(dir, d.name)) : /\.ts$/.test(d.name) ? [join(dir, d.name)] : [],
    );
  const files = [...walk(join(ROOT, "lib", "reels")), ...walk(join(ROOT, "scripts", "reels"))];

  it("finds the reels code it is guarding", () => {
    expect(files.some((f) => f.endsWith("copywriter.ts"))).toBe(true);
    expect(files.some((f) => f.endsWith("run.ts"))).toBe(true);
  });

  it("nothing under lib/reels or scripts/reels imports the SDK or reads the key", () => {
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/@anthropic-ai\/sdk|ANTHROPIC_API_KEY/);
  });

  it("a real reels run needs the answer folder", () => {
    const run = readFileSync(join(ROOT, "scripts", "reels", "run.ts"), "utf8");
    expect(run).toMatch(/if \(!smoke && !answersDir\)/);
  });
});

describe("nothing anywhere can call the API (step 3, Dec 2026)", () => {
  const skip = new Set(["node_modules", ".next", ".git", ".claude", "__tests__", "docs"]);
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      if (skip.has(d.name)) return [];
      const p = join(dir, d.name);
      return d.isDirectory() ? walk(p) : /\.(ts|tsx|mjs|cjs|js)$/.test(d.name) ? [p] : [];
    });
  const code = ["app", "components", "lib", "scripts"].flatMap((d) => walk(join(ROOT, d)));

  it("walks the real source tree", () => {
    expect(code.length).toBeGreaterThan(100);
    expect(code.some((f) => f.endsWith("run-pipeline.ts"))).toBe(true);
  });

  it("no source file imports the SDK or reads the key", () => {
    for (const f of code) expect(readFileSync(f, "utf8"), f).not.toMatch(/@anthropic-ai\/sdk|ANTHROPIC_API_KEY/);
  });

  it("the SDK is not even installed", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty("@anthropic-ai/sdk");
  });

  it("verify and research refuse to run without the free flags", () => {
    expect(readFileSync(join(ROOT, "scripts", "verify-events.ts"), "utf8")).toMatch(/if \(!emitQueue && !fromFile\)/);
    expect(readFileSync(join(ROOT, "scripts", "run-pipeline.ts"), "utf8")).toMatch(/if \(!emitQueue && !fromDir\)/);
  });
});
