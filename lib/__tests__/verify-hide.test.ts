import { describe, it, expect } from "vitest";
import { planWrongEventHides, addDaysKey, AUTO_HIDE_DAYS } from "../verify-hide";
import { isProblemVerdict, type OpenVerifyFlag } from "../verify-flags";
import { makePutBackToken, verifyPutBackToken, putBackUrl, makeReportToken } from "../report-token";

const flag = (id: string, verdict: string, start: string): OpenVerifyFlag => ({
  id, verdict, title: id, venue: "The Hook and Ladder Theater", start, day: start.slice(5, 10),
});
const TODAY = "2026-12-07";

describe("A6 — planWrongEventHides (Taren's Q2a)", () => {
  it("hides wrong_event from today through day 14, inclusive", () => {
    const plan = planWrongEventHides(
      [
        flag("today", "wrong_event", "2026-12-07T19:30"),
        flag("day14", "wrong_event", "2026-12-21T23:59"),
        flag("day15", "wrong_event", "2026-12-22T00:00"),
      ],
      TODAY,
    );
    expect(plan.map((f) => f.id)).toEqual(["today", "day14"]);
    expect(AUTO_HIDE_DAYS).toBe(14);
  });

  it("never hides another verdict, however close", () => {
    const others = ["not_found", "unproven", "moved", "cancelled", "weak_source", "sold_out"].map((v) =>
      flag(v, v, "2026-12-08T19:30"),
    );
    expect(planWrongEventHides(others, TODAY)).toEqual([]);
  });

  it("leaves a run that already opened to a person", () => {
    expect(planWrongEventHides([flag("run", "wrong_event", "2026-11-26T10:00")], TODAY)).toEqual([]);
  });

  it("leaves sports to a person (7 Dec: a real Gophers game read at the wrong time)", () => {
    const game = { ...flag("game", "wrong_event", "2026-12-10T12:00"), category: "sports" };
    const show = { ...flag("show", "wrong_event", "2026-12-10T19:00"), venue: "Icehouse", category: "music" };
    expect(planWrongEventHides([game, show], TODAY).map((f) => f.id)).toEqual(["show"]);
  });

  it("two contradicted listings in one room on one day go to a person, not the rule", () => {
    const plan = planWrongEventHides(
      [
        flag("a", "wrong_event", "2026-12-11T19:00"),
        { ...flag("b", "wrong_event", "2026-12-11T21:00"), venue: " the hook and ladder theater " },
        flag("next-night", "wrong_event", "2026-12-12T19:00"),
        { ...flag("other-room", "wrong_event", "2026-12-11T19:00"), venue: "Icehouse" },
        // A different verdict in the same room does not make the pair.
        flag("moved", "moved", "2026-12-12T21:00"),
      ],
      TODAY,
    );
    expect(plan.map((f) => f.id)).toEqual(["next-night", "other-room"]);
  });

  it("nothing open, nothing hidden", () => {
    expect(planWrongEventHides([], TODAY)).toEqual([]);
  });

  it("addDaysKey crosses month and year", () => {
    expect(addDaysKey("2026-12-21", 14)).toBe("2027-01-04");
    expect(addDaysKey("2027-02-20", 14)).toBe("2027-03-06");
  });
});

describe("A6 — sold out is information, not a problem", () => {
  it("only sold_out leaves the queue", () => {
    expect(isProblemVerdict("sold_out")).toBe(false);
    for (const v of ["wrong_event", "cancelled", "not_found", "unproven", "moved", "weak_source", "flag"]) {
      expect(isProblemVerdict(v)).toBe(true);
    }
  });
});

describe("A6 — the put-back token", () => {
  const S = "test-secret";
  it("round-trips, and rejects another id, a wrong secret or junk", () => {
    const t = makePutBackToken("abc", S);
    expect(verifyPutBackToken("abc", t, S)).toBe(true);
    expect(verifyPutBackToken("abd", t, S)).toBe(false);
    expect(verifyPutBackToken("abc", t, "other")).toBe(false);
    expect(verifyPutBackToken("abc", "", S)).toBe(false);
    expect(verifyPutBackToken("abc", t + "x", S)).toBe(false);
  });

  it("cannot be swapped with a report token for the same id", () => {
    expect(verifyPutBackToken("abc", makeReportToken("abc", "keep", S), S)).toBe(false);
  });

  it("builds a link to the confirm page", () => {
    expect(putBackUrl("https://citypulsemn.com/", "abc", S)).toBe(
      `https://citypulsemn.com/event-action?id=abc&t=${makePutBackToken("abc", S)}`,
    );
  });
});
