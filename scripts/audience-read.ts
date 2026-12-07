/**
 * A8 — the monthly audience read. Read-only (SELECTs only).
 *
 *   npm run audience
 *
 * Prints one row for the table in docs/RETRO-DEC-2026.md section 10. The "?"
 * cells come from Vercel and Search Console; the steps print underneath.
 */
import { sql } from "../lib/db";
import { audienceRow } from "../lib/audience-read";

async function main() {
  if (!sql) throw new Error("DATABASE_URL is required");
  // The 28 days ending YESTERDAY, so a read taken mid-morning is not a partial day.
  const [w] = await sql<{ today: string; from: string; to: string }[]>`
    select to_char(d, 'YYYY-MM-DD') as today,
           to_char(d - 28, 'YYYY-MM-DD') as from,
           to_char(d - 1, 'YYYY-MM-DD') as to
    from (select (now() at time zone 'America/Chicago')::date as d) x`;
  const [t] = await sql<{ n: number }[]>`
    select coalesce(sum(count), 0)::int as n from event_stats
    where action = 'ticket_click' and day between ${w.from}::date and ${w.to}::date`;
  const [e] = await sql<{ n: number }[]>`
    select coalesce(sum(count), 0)::int as n from referrer_stats
    where host = 'email' and day between ${w.from}::date and ${w.to}::date`;
  const [s] = await sql<{ n: number }[]>`
    select count(*)::int as n from subscribers where status = 'subscribed'`;
  const bySource = await sql<{ source: string; n: number }[]>`
    select coalesce(source, 'unknown') as source, count(*)::int as n from subscribers
    where status = 'subscribed' and created_at >= ${w.from}::date
    group by 1 order by 2 desc`;

  console.log(audienceRow(w.today, { from: w.from, to: w.to, ticketClicks: t.n, emailArrivals: e.n, subscribers: s.n }));
  console.log(`\nNew subscribers since ${w.from}, by page: ${bySource.map((r) => `${r.source} ${r.n}`).join(", ") || "none"}`);
  console.log(`
Fill the three "?" cells:
  1. US visitors (30d): vercel.com/citypulsemn/citypulse-mn/analytics?period=30d,
     click "United States" under Countries, read Visitors.
  2. GSC clicks (28d) and day pages: GitHub -> Actions -> GSC Report -> Run workflow;
     in the log, "IMPRESSIONS BY SECTION": the total clicks, and the clicks on the day row.
Then add the row under the last one in docs/RETRO-DEC-2026.md, "Monthly audience read".`);
  await sql.end({ timeout: 5 });
}

main().catch(async (err) => {
  console.error(err);
  process.exitCode = 1;
  await sql?.end({ timeout: 5 });
});
