import { Logo } from "@/components/Logo";
import { chiTodayKey } from "@/lib/clock";
import { SEASON_IDS, SEASON_NAMES, seasonRanges, pickSeason, type SeasonRange } from "@/lib/seasons";

// Per request, so "this year" and "on now" are always today's (no DB involved).
export const dynamic = "force-dynamic";

const fmt = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function windowFor(ranges: SeasonRange[], id: string, year: number): string {
  const r = ranges.find(([rid, from]) => rid === id && from.startsWith(String(year)));
  return r ? `${fmt(r[1])} – ${fmt(r[2])}` : "no dates";
}

export default function AdminSeasonsPage() {
  const today = chiTodayKey();
  const year = Number(today.slice(0, 4));
  const ranges = seasonRanges(today);
  const now = pickSeason(today, ranges);

  return (
    <>
      <h1 className="admin-h">Seasonal logo</h1>
      <p className="admin-intro">
        Every seasonal accent, pinned so you can see it any day of the year. On the live site each
        one shows only inside its dates (Chicago time). On now:{" "}
        <strong>{now ? SEASON_NAMES[now] : "nothing (the plain logo)"}</strong>.
      </p>
      <ul className="admin-list">
        {SEASON_IDS.map((id) => (
          <li key={id} className="admin-row">
            <div className="admin-row-head">
              <div>
                <div className="admin-row-title">{SEASON_NAMES[id]}</div>
                <div className="admin-row-meta">
                  {year}: {windowFor(ranges, id, year)} · {year + 1}: {windowFor(ranges, id, year + 1)}
                </div>
              </div>
              {id === now && <span className="admin-pill">On now</span>}
            </div>
            <div className="season-preview">
              <Logo preview={id} />
              <div className="season-preview-sm">
                <Logo preview={id} />
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="admin-note">
        Dates and colours live in <code>lib/seasons.ts</code>. The Winter Carnival moves every year, so it
        shows only after its dates are typed into <code>CARNIVAL_DATES</code> there. Large logo = desktop
        size, small = phone size.
      </p>
    </>
  );
}
