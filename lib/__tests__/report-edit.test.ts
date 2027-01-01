import { describe, it, expect } from "vitest";
import { parseEdit, editValues, editRev, readEditForm, renderEditForm, type EditRow, type EditValues } from "../report-edit";
import { planCorrection, validateCorrection } from "../corrections";
import { computeEventKey } from "../event-key";
import { makeReportToken, verifyReportToken } from "../report-token";
import { recommendationFor } from "../report-check";
import { isExactAddress } from "../geocode";

const ROW: EditRow = {
  id: "e1",
  event_key: computeEventKey("Night Market", "Rockwoods", "2027-02-11T17:00"),
  title: "Night Market", venue: "Rockwoods", city: "Otsego", address: "9100 Quaday Ave NE",
  source_url: "https://example.com/x", description: "Line one.\nVendor applications: open",
  start_local: "2027-02-11T17:00", all_day: false, end_local: "2027-02-11T21:00", multi_day_end: null,
  lat: 45.28, lng: -93.56, status: "published", price: "See listing", ticket_url: "https://example.com/t",
};
const edit = (patch: Partial<EditValues>, row = ROW) => parseEdit(row, { ...editValues(row), ...patch }, "why");
const ok = (patch: Partial<EditValues>, row = ROW) => {
  const r = edit(patch, row);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("parseEdit", () => {
  it("an untouched form changes nothing, even with a browser's CRLF line breaks", () => {
    const form = new FormData();
    for (const [k, v] of Object.entries(editValues(ROW))) form.set(k, v.replace(/\n/g, "\r\n"));
    const r = parseEdit(ROW, readEditForm(form), "why");
    expect(r.ok && r.changed).toEqual([]);
  });

  it("carries only the field that changed, and keeps the verified stamp for prose", () => {
    const r = ok({ description: "Line one.\nVendor waitlist only" });
    expect(r.correction).toEqual({ id: "e1", why: "why", description: "Line one.\nVendor waitlist only" });
    const plan = planCorrection(ROW, r.correction);
    expect(plan.kind === "edit" && [plan.affectsVerification, plan.newKey]).toEqual([false, null]);
  });

  it("a new day rewrites the identity and clears the stamp", () => {
    const plan = planCorrection(ROW, ok({ start: "2027-02-12T17:00", end: "2027-02-12T21:00" }).correction);
    expect(plan.kind === "edit" && plan.affectsVerification).toBe(true);
    expect(plan.kind === "edit" && plan.newKey).toBe(computeEventKey("Night Market", "Rockwoods", "2027-02-12T17:00"));
  });

  it("moves the pin for an address or city, not for a venue's name", () => {
    expect(ok({ address: "1 Main St" }).placeChanged).toBe(true);
    expect(ok({ city: "Rogers" }).placeChanged).toBe(true);
    const renamed = ok({ venue: "Rockwoods Event Center" });
    expect(renamed.placeChanged).toBe(false);
    expect(renamed.correction).toMatchObject({ lat: 45.28, lng: -93.56 });
    expect(validateCorrection(renamed.correction)).toBeNull();
  });

  it("clears an end time, and turns a blank price into See listing", () => {
    expect(ok({ end: "" }).correction.end).toBeNull();
    const priced = { ...ROW, price: "$5" };
    expect(ok({ price: "" }, priced).price).toBe("See listing");
    expect(ok({ price: "Free" }).price).toBe("Free");
  });

  it("refuses what would break the listing", () => {
    const bad: Partial<EditValues>[] = [
      { title: "" }, { venue: "" }, { address: "" }, { city: "" }, { start: "" },
      { end: "2027-02-11T16:00" }, { start: "2027-02-11T22:00" }, { multi_day_end: "2027-02-10" },
      { ticket_url: "javascript:alert(1)" }, { price: "x".repeat(41) },
    ];
    for (const b of bad) expect(edit(b).ok, JSON.stringify(b)).toBe(false);
  });

  it("does not block an edit over an old value nobody touched", () => {
    const odd = { ...ROW, address: "", ticket_url: "not a link" };
    expect(edit({ description: "New words" }, odd).ok).toBe(true);
  });
});

describe("isExactAddress (Mapbox answers read 1 Jan 2027)", () => {
  it("takes a numbered street address and nothing vaguer", () => {
    expect(isExactAddress({ place_type: ["address"], address: "9100", relevance: 1 })).toBe(true);
    // Nonsense: the middle of Minnesota, at full relevance.
    expect(isExactAddress({ place_type: ["region"], relevance: 1 })).toBe(false);
    // A house number that isn't there: the middle of the street.
    expect(isExactAddress({ place_type: ["address"], relevance: 0.911 })).toBe(false);
    // The right street in the wrong city.
    expect(isExactAddress({ place_type: ["address"], address: "9100", relevance: 0.87 })).toBe(false);
  });
});

describe("the edit form", () => {
  const report = { status: "pending", reason: "<script>x</script>", check_note: "it's \"full\"", evidence_url: "", event: ROW };

  it("escapes the reader's words and the listing's", () => {
    const html = renderEditForm(report, { ...editValues(ROW), title: '"><img src=x>' }, "rev", "/report-action?id=1&a=edit&t=z", "");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain('action="/report-action?id=1&amp;a=edit&amp;t=z"');
  });

  it("notices when the listing changed underneath it", () => {
    expect(editRev(ROW)).toBe(editRev({ ...ROW, verified: true } as EditRow));
    expect(editRev(ROW)).not.toBe(editRev({ ...ROW, price: "Free" }));
  });
});

describe("Fix it, as an option", () => {
  it("is signed separately, so a Keep link can never open the editor", () => {
    expect(verifyReportToken("r1", "edit", makeReportToken("r1", "edit", "s"), "s")).toBe(true);
    expect(verifyReportToken("r1", "edit", makeReportToken("r1", "keep", "s"), "s")).toBe(false);
  });

  it("is what a true wrong-details report suggests; other kinds are unchanged", () => {
    expect(recommendationFor("supported", "wrong_details")).toBe("fix-it");
    expect(recommendationFor("supported", "cancelled")).toBe("take-it-down");
    expect(recommendationFor("contradicted", "wrong_details")).toBe("keep-it");
    expect(recommendationFor("unclear", "wrong_details")).toBe("needs-a-human");
  });
});
