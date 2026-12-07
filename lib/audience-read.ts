/**
 * A8 (Dec 2026 retro) — the monthly audience read, as one table row.
 *
 * The database supplies ticket clicks, email arrivals and subscribers. The
 * other two columns can only come from Vercel Analytics (US visitors) and the
 * GSC report in GitHub Actions, so they print as "?" to fill in by hand rather
 * than as a guess. The table lives in docs/RETRO-DEC-2026.md section 10.
 */
export interface AudienceDb {
  /** First and last day of the 28-day window, YYYY-MM-DD, Chicago time. */
  from: string;
  to: string;
  ticketClicks: number;
  emailArrivals: number;
  subscribers: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-07" -> "7 Dec". */
export function shortDay(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** The row for a read taken on `today` (YYYY-MM-DD). */
export function audienceRow(today: string, db: AudienceDb): string {
  const [y, m] = today.split("-").map(Number);
  return [
    `${MONTHS[m - 1]} ${y} (${shortDay(today)})`,
    "?",
    "?",
    "?",
    `${db.ticketClicks} (${shortDay(db.from)}–${shortDay(db.to)})`,
    String(db.emailArrivals),
    String(db.subscribers),
  ].reduce((row, cell) => `${row} ${cell} |`, "|");
}
