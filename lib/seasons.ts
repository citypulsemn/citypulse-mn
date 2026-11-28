/**
 * SEASONAL GRAPHICS (docs/ROADMAP-SEASONAL.md, S1).
 *
 * A season is a date window during which the skyline logo shows a small
 * accent (components/Logo.tsx). Outside every window the site is unchanged.
 *
 * WHY THE BROWSER PICKS THE SEASON, NOT THE SERVER: ~370 pages (every Places
 * detail page, /places/discover, privacy, terms, submit…) are fully static —
 * rendered once per deploy. A season stamped into their HTML would freeze until
 * the next push. So the server only embeds ABSOLUTE date ranges for last year,
 * this year and next year, and a few-line inline script in <head> compares
 * them against today's Chicago date before first paint. A static page from an
 * old deploy stays correct for a year, then shows nothing (never a wrong one).
 *
 * Honest dates only: a window is a fixed date or a rule that is genuinely true
 * (Thanksgiving is the 4th Thursday of November). Never a guessed date.
 *
 * Order matters: the first range that contains today wins, so when S2 adds
 * overlapping seasons, list the more specific one first.
 */

export type SeasonId = "winter";

/** [id, firstDay, lastDay], both inclusive Chicago day keys "YYYY-MM-DD". */
export type SeasonRange = [SeasonId, string, string];

const pad = (n: number) => String(n).padStart(2, "0");

function dayKey(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** The nth (1-based) given weekday (0 = Sunday) of a month (1-12), as a day key. */
export function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const date = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  return dayKey(new Date(Date.UTC(year, month - 1, date)));
}

function addDays(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(Date.UTC(y, m - 1, d + days)));
}

const SEASONS: { id: SeasonId; window: (year: number) => [string, string] }[] = [
  // Day after Thanksgiving through Dec 30 (Dec 31 is left for New Year's in S2).
  { id: "winter", window: (y) => [addDays(nthWeekday(y, 11, 4, 4), 1), `${y}-12-30`] },
];

/** Every season range for the year of `todayKey` and the years either side. */
export function seasonRanges(todayKey: string): SeasonRange[] {
  const y = Number(todayKey.slice(0, 4));
  const out: SeasonRange[] = [];
  for (const year of [y - 1, y, y + 1]) {
    for (const s of SEASONS) out.push([s.id, ...s.window(year)]);
  }
  return out;
}

/** The season containing `todayKey`, or null. Same rule the inline script runs. */
export function pickSeason(todayKey: string, ranges: SeasonRange[]): SeasonId | null {
  for (const [id, from, to] of ranges) if (todayKey >= from && todayKey <= to) return id;
  return null;
}

/**
 * The inline <head> script: sets <html data-season="…"> from today's Chicago
 * date. Mirrors pickSeason; the test runs THIS string, not a copy of it. Any
 * failure (an old browser without Intl time zones) leaves no season, which is
 * the unchanged site.
 */
export function seasonScript(todayKey: string): string {
  const ranges = JSON.stringify(seasonRanges(todayKey));
  return `(function(){try{var t=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago"}).format(new Date()),r=${ranges};for(var i=0;i<r.length;i++)if(t>=r[i][1]&&t<=r[i][2]){document.documentElement.setAttribute("data-season",r[i][0]);break}}catch(e){}})();`;
}
