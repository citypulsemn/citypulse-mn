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

export type SeasonId =
  | "newyear"
  | "carnival"
  | "valentine"
  | "stpatrick"
  | "pride"
  | "july4"
  | "fair"
  | "halloween"
  | "winter";

/**
 * Accent colours per season, used by components/Logo.tsx. Every one must reach
 * 3:1 against the navy header (WCAG 1.4.11, graphics); the test enforces it.
 */
export const ACCENTS: Record<SeasonId, string[]> = {
  newyear: ["#c9a961", "#f1ece0"],
  carnival: ["#a8dcf0"],
  valentine: ["#f07894"],
  stpatrick: ["#5cc274"],
  pride: ["#ff5a5a", "#ffa24c", "#ffe066", "#5fd068", "#5aa9ff", "#b77dff"],
  july4: ["#ff5a5a", "#f1ece0", "#5aa9ff"],
  fair: ["#f1ece0"],
  halloween: ["#f08a3c"],
  winter: ["#f1ece0"],
};

/** Plain names for the admin preview. */
export const SEASON_NAMES: Record<SeasonId, string> = {
  newyear: "New Year's",
  carnival: "St. Paul Winter Carnival",
  valentine: "Valentine's Day",
  stpatrick: "St. Patrick's Day",
  pride: "Pride Month",
  july4: "Fourth of July",
  fair: "State Fair",
  halloween: "Halloween",
  winter: "Winter holidays",
};

/**
 * WINTER CARNIVAL DATES — typed in by hand each year, because they move and no
 * rule predicts them. Never guess: a year with no entry shows no carnival.
 * Add a line like  2027: ["2027-01-28", "2027-02-07"],  from the official dates.
 */
const CARNIVAL_DATES: Record<number, [string, string]> = {};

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

/** Labor Day: the 1st Monday of September. */
const laborDay = (y: number) => nthWeekday(y, 9, 1, 1);

// First match wins. None of the rule/fixed windows overlap today; a typed-in
// carnival window is listed early so it wins if it ever brushes Valentine's.
const SEASONS: { id: SeasonId; window: (year: number) => [string, string] | undefined }[] = [
  { id: "newyear", window: (y) => [`${y}-12-31`, `${y + 1}-01-01`] },
  { id: "carnival", window: (y) => CARNIVAL_DATES[y] },
  { id: "valentine", window: (y) => [`${y}-02-10`, `${y}-02-14`] },
  { id: "stpatrick", window: (y) => [`${y}-03-14`, `${y}-03-17`] },
  // All of June. Twin Cities Pride's festival weekend moves and isn't rule-
  // predictable, so the month is the honest window.
  { id: "pride", window: (y) => [`${y}-06-01`, `${y}-06-30`] },
  { id: "july4", window: (y) => [`${y}-07-01`, `${y}-07-04`] },
  // The Minnesota State Fair is the 12 days ending Labor Day (Thursday → Monday).
  { id: "fair", window: (y) => [addDays(laborDay(y), -11), laborDay(y)] },
  { id: "halloween", window: (y) => [`${y}-10-24`, `${y}-10-31`] },
  // Day after Thanksgiving through Dec 30 (Dec 31 belongs to New Year's).
  { id: "winter", window: (y) => [addDays(nthWeekday(y, 11, 4, 4), 1), `${y}-12-30`] },
];

export const SEASON_IDS: SeasonId[] = SEASONS.map((s) => s.id);

/** Every season range for the year of `todayKey` and the years either side. */
export function seasonRanges(todayKey: string): SeasonRange[] {
  const y = Number(todayKey.slice(0, 4));
  const out: SeasonRange[] = [];
  for (const year of [y - 1, y, y + 1]) {
    for (const s of SEASONS) {
      const w = s.window(year);
      if (w) out.push([s.id, ...w]);
    }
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
