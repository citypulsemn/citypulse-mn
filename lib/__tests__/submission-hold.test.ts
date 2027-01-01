import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

/**
 * A submission whose address matches nothing exact is held, not published at
 * downtown Minneapolis. Real route, publisher, room pin and geocoder; only the
 * database and Mapbox are stand-ins.
 */
const h = vi.hoisted(() => {
  process.env.MAPBOX_GEOCODING_TOKEN = "test-token";
  return { sub: {} as Record<string, unknown>, upsert: vi.fn(), reviewed: vi.fn(), via: vi.fn(), asked: [] as string[] };
});
vi.mock("../db", () => ({ sql: null }));
vi.mock("../upsert", () => ({ upsertEvents: h.upsert }));
vi.mock("../submissions", async (orig) => ({
  ...(await orig<typeof import("../submissions")>()),
  getSubmissionForDecision: async () => h.sub,
  markSubmissionReviewed: h.reviewed,
  markDecidedVia: h.via,
}));

import { GET, POST } from "../../app/submission-action/route";
import { submissionActionUrl, reportActionSecret, type SubmissionAction } from "../report-token";

const GOOD = "451 Taft St NE";
const url = (a: SubmissionAction, extra = "") => submissionActionUrl("https://x.test", "s1", a, reportActionSecret()) + extra;
const post = async (a: SubmissionAction, body?: Record<string, string>, extra = "") => {
  const r = await POST(new Request(url(a, extra), { method: "POST", body: new URLSearchParams(body) }));
  return r.text();
};

beforeEach(() => {
  vi.clearAllMocks();
  h.asked.length = 0;
  h.sub = {
    id: "s1", status: "pending", title: "After <b>Hours</b>", category: "arts", venue: "Norseman Distillery",
    city: "Minneapolis", address: "", start_local: "2027-01-24T17:00", end_local: null, price: "$20",
    ticket_url: "", source_url: "https://x.test/e", description: "A show.", check_corrections: null,
  };
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const q = decodeURIComponent(u);
    h.asked.push(q);
    const exact = { center: [-93.2238, 44.9939], place_type: ["address"], address: "451", relevance: 1 };
    const guess = { center: [-94.19, 46.34], place_type: ["region"], relevance: 1 };
    return Response.json({ features: [q.includes(GOOD) ? exact : guess] });
  }));
});
afterAll(() => vi.unstubAllGlobals());

describe("a submission with no exact address", () => {
  it("is held and asks, leaving the submission pending", async () => {
    for (const address of ["", "somewhere nice"]) {
      h.sub.address = address;
      const html = await post("publish-as-sent");
      expect(html).toContain("nothing has been published");
      expect(html).toContain('name="address"');
      expect(html).not.toContain("<b>Hours</b>");
    }
    expect(h.upsert).not.toHaveBeenCalled();
    expect(h.reviewed).not.toHaveBeenCalled();
    // A bare venue name is never sent: Mapbox answers one with a guess.
    expect(h.asked.some((q) => q.includes("Norseman"))).toBe(false);
  });

  it("publishes once a good address is typed, even straight after a failure", async () => {
    await post("publish-as-sent");
    const html = await post("publish-as-sent", { address: GOOD, city: "Minneapolis" });
    expect(html).toContain("Published with 1 correction(s): address.");
    expect(h.upsert.mock.calls[0][0][0]).toMatchObject({ address: GOOD, lat: 44.9939, lng: -93.2238, status: "published" });
    expect(h.reviewed).toHaveBeenCalledWith("s1", "approved", expect.stringContaining("address confirmed by hand"));
  });

  it("the typed address beats the check's, including typing the original back", async () => {
    h.sub.address = GOOD;
    h.sub.check_corrections = { address: "999 Wrong Rd" };
    expect(await post("publish-corrected")).toContain('value="999 Wrong Rd"');
    await post("publish-corrected", { address: GOOD, city: "Minneapolis" });
    expect(h.upsert.mock.calls[0][0][0]).toMatchObject({ address: GOOD });
  });

  it("Admin's link opens the address form directly, and is recorded as admin", async () => {
    const r = await GET(new Request(url("publish-as-sent", "&from=admin&place=1")));
    expect(await r.text()).toContain("Check the address");
    await post("publish-as-sent", { address: GOOD, city: "Minneapolis" }, "&from=admin&place=1");
    expect(h.via).toHaveBeenCalledWith("s1", "admin");
  });
});

describe("everything else is as it was", () => {
  it("a good address publishes in one tap", async () => {
    h.sub.address = `${GOOD}, Suite 19`;
    expect(await post("publish-as-sent")).toContain("Published as submitted.");
    expect(h.via).toHaveBeenCalledWith("s1", "email");
  });

  it("reject needs no address, and a tampered link does nothing", async () => {
    expect(await post("reject")).toContain("Rejected");
    const bad = await POST(new Request(url("reject").replace("a=reject", "a=publish-as-sent"), { method: "POST", body: new URLSearchParams({ address: GOOD, city: "x" }) }));
    expect(bad.status).toBe(400);
    expect(h.upsert).not.toHaveBeenCalled();
  });
});
