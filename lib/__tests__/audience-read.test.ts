import { describe, it, expect } from "vitest";
import { audienceRow, shortDay } from "../audience-read";

describe("A8 — audienceRow", () => {
  it("matches the shape of the Dec 2026 row, leaving Vercel and GSC as '?'", () => {
    expect(
      audienceRow("2027-01-04", { from: "2026-12-07", to: "2027-01-03", ticketClicks: 412, emailArrivals: 0, subscribers: 61 }),
    ).toBe("| Jan 2027 (4 Jan) | ? | ? | ? | 412 (7 Dec–3 Jan) | 0 | 61 |");
  });

  it("names days without a leading zero, across the year boundary", () => {
    expect(shortDay("2026-12-07")).toBe("7 Dec");
    expect(shortDay("2027-01-31")).toBe("31 Jan");
  });
});
