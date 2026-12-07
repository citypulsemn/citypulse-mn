/**
 * A6 (Dec 2026 retro, Taren's Q2a) — the verify pass hides what the venue
 * contradicts, close to the date, with one tap to put it back.
 *
 * `wrong_event` means the venue's own calendar shows something else in that
 * room that night: the strongest negative the pass produces. Until 7 Dec 2026
 * it only raised a flag, because one instrument can mistake a support act or a
 * renamed billing for "a different act" (lib/verify.ts actionFor). Those flags
 * piled up faster than one person on a phone could clear them: 33 open on
 * 3 Nov, 61 on 7 Dec, all ten wrong_event ones within two weeks of the date.
 * Taren chose the trade: within 14 days a wrong listing sends someone to a room
 * that is busy with something else, so it comes down, and the Monday ops email
 * carries a "Put it back" button for each one (app/event-action).
 *
 * Hidden means status 'draft', never deleted: archived keeps the event page
 * rendering, draft takes it down (report-checks, Sep 2026).
 */
import { sql } from "./db";
import { chiTodayKey } from "./clock";
import { openVerifyFlags, type OpenVerifyFlag } from "./verify-flags";

/** How close to its date a contradicted listing is hidden rather than flagged. */
export const AUTO_HIDE_DAYS = 14;

/** The audit actions this rule writes, read back by the ops email and the undo. */
export const AUTO_HIDE_ACTION = "hide:verify-wrong-event";
export const PUT_BACK_ACTION = "restore:verify-wrong-event";

/** "YYYY-MM-DD" plus n days. */
export function addDaysKey(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Which open flags the rule hides: `wrong_event`, starting today or within the
 * next AUTO_HIDE_DAYS days (Chicago). Left to a person instead:
 * - a run that has already opened (hiding it takes down days that may be fine);
 * - sports. import-sports reads the team's own schedule, and on 7 Dec the one
 *   sports flag was a real Gophers game the pass read at the wrong time;
 * - two contradicted listings in one room on one day. The venue's calendar
 *   cannot show "something else" instead of both unless it shows a third thing,
 *   and on 7 Dec the Hook's 11 Dec pair was one show on the wrong night and one
 *   private booking. That needs a person, not a rule.
 */
export function planWrongEventHides(flags: OpenVerifyFlag[], todayKey: string): OpenVerifyFlag[] {
  const last = addDaysKey(todayKey, AUTO_HIDE_DAYS);
  const room = (f: OpenVerifyFlag) => `${f.venue.trim().toLowerCase()}|${f.start.slice(0, 10)}`;
  const near = flags.filter((f) => {
    const day = f.start.slice(0, 10);
    return f.verdict === "wrong_event" && f.category !== "sports" && day >= todayKey && day <= last;
  });
  const perRoom = new Map<string, number>();
  for (const f of near) perRoom.set(room(f), (perRoom.get(room(f)) ?? 0) + 1);
  return near.filter((f) => perRoom.get(room(f)) === 1);
}

/** Apply the rule. Returns what it hid (or would hide, on a dry run). */
export async function hideContradictedListings(dryRun: boolean): Promise<OpenVerifyFlag[]> {
  const plan = planWrongEventHides(await openVerifyFlags(), chiTodayKey());
  if (dryRun || !sql) return plan;
  const hidden: OpenVerifyFlag[] = [];
  for (const f of plan) {
    const res = await sql`update events set status = 'draft' where id = ${f.id}::uuid and status = 'published'`;
    if (res.count === 0) continue;
    await sql`
      insert into admin_audit (action, event_id, patch)
      values (${AUTO_HIDE_ACTION}, ${f.id}::uuid, ${sql.json({ verdict: f.verdict, day: f.day })})`;
    hidden.push(f);
  }
  return hidden;
}

export type PutBackOutcome =
  | { kind: "unknown" }
  | { kind: "already"; title: string; status: string }
  | { kind: "done"; title: string };

/**
 * The undo. Republishes a listing THIS rule hid, and stamps it verified: a
 * person looked and said it is real, which closes the open flag, so the next
 * pass does not hide it again. A later pass that disagrees afresh raises a new
 * flag, and the rule may act on that one.
 *
 * Only listings whose latest hide came from this rule: the button must not
 * become a way to publish a draft held back for some other reason.
 */
export async function putBackAutoHidden(id: string): Promise<PutBackOutcome> {
  if (!sql) throw new Error("no database connection");
  const [row] = await sql<{ title: string; status: string; ours: boolean }[]>`
    select e.title, e.status,
           exists (select 1 from admin_audit a where a.event_id = e.id and a.action = ${AUTO_HIDE_ACTION}) as ours
    from events e where e.id::text = ${id}`;
  if (!row || !row.ours) return { kind: "unknown" };
  if (row.status !== "draft") return { kind: "already", title: row.title, status: row.status };
  await sql`update events set status = 'published', verified_at = now() where id::text = ${id} and status = 'draft'`;
  await sql`insert into admin_audit (action, event_id, patch) values (${PUT_BACK_ACTION}, ${id}::uuid, ${sql.json({ via: "ops email" })})`;
  return { kind: "done", title: row.title };
}
