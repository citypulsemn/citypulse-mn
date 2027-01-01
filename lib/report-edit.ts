import { createHash } from "node:crypto";
import { esc } from "./digest";
import { geocode, type GeoResult } from "./geocode";
import { normalizeTier } from "./event-key";
import { sql } from "./db";
import { planCorrection, validateCorrection, nextValue, type Correction, type CorrectionRow } from "./corrections";

/**
 * "Fix it" — correct a reported listing instead of hiding or ignoring it.
 *
 * The emailed report had two answers, take it down or keep it, and most reports
 * that turn out to be true are neither: on 29 Dec 2026 an organizer's "the
 * neighborhood tag is wrong, keep the listing" came with a suggestion to hide it.
 *
 * The change itself goes through lib/corrections.ts, the same planner as
 * `npm run correct`, so identity, "All day", the verified stamp and the lock
 * against the weekly research all behave the same way. Only price and ticket
 * link are handled here, because corrections do not carry them.
 */

export const EDIT_FIELDS = [
  "title", "venue", "address", "city", "start", "end", "multi_day_end", "price", "ticket_url", "description",
] as const;
export type EditField = (typeof EDIT_FIELDS)[number];
export type EditValues = Record<EditField, string>;

export interface EditRow extends CorrectionRow {
  price: string;
  ticket_url: string;
}

/** Browsers send textareas with CRLF; the database holds LF. */
const clean = (v: unknown) => String(v ?? "").replace(/\r\n?/g, "\n").trim();

export function editValues(row: EditRow): EditValues {
  return {
    title: clean(row.title),
    venue: clean(row.venue),
    address: clean(row.address),
    city: clean(row.city),
    start: row.start_local,
    end: row.end_local ?? "",
    multi_day_end: row.multi_day_end ?? "",
    price: clean(row.price),
    ticket_url: clean(row.ticket_url),
    description: clean(row.description),
  };
}

export function readEditForm(form: FormData): EditValues {
  return Object.fromEntries(EDIT_FIELDS.map((f) => [f, clean(form.get(f))])) as EditValues;
}

/** Fingerprint of what the form was filled from. If the listing moved on while the
 *  form was open, saving would quietly put the old values back. */
export function editRev(row: EditRow): string {
  return createHash("sha256").update(JSON.stringify(editValues(row))).digest("hex").slice(0, 16);
}

export type ParsedEdit =
  | { ok: true; correction: Correction; placeChanged: boolean; price?: string; ticketUrl?: string; changed: EditField[] }
  | { ok: false; error: string };

const fail = (error: string): ParsedEdit => ({ ok: false, error });

/** Only the fields that differ from the listing, checked. Pure. */
export function parseEdit(row: EditRow, next: EditValues, why: string): ParsedEdit {
  const now = editValues(row);
  const changed = EDIT_FIELDS.filter((f) => next[f] !== now[f]);
  const has = (f: EditField) => changed.includes(f);

  if (has("title") && (!next.title || next.title.length > 200)) return fail("The title is required, up to 200 characters.");
  if (has("venue") && (!next.venue || next.venue.length > 160)) return fail("The venue is required, up to 160 characters.");
  if (has("city") && (!next.city || next.city.length > 80)) return fail("The city is required, up to 80 characters.");
  if (has("address") && (!next.address || next.address.length > 200)) return fail("The address is required, up to 200 characters.");
  if (has("price") && next.price.length > 40) return fail("Keep the price under 40 characters.");
  if (has("ticket_url") && next.ticket_url && !/^https?:\/\/[^\s/]+\.[^\s/]/i.test(next.ticket_url)) {
    return fail("The ticket link must be a full web address starting with https://");
  }
  if (!next.start) return fail("The start date and time are required.");
  if ((has("start") || has("end")) && next.end && next.end < next.start) return fail("The end is before the start.");
  if ((has("start") || has("multi_day_end")) && next.multi_day_end && next.multi_day_end < next.start.slice(0, 10)) {
    return fail("The last day is before the start day.");
  }

  const correction: Correction = { id: row.id, why };
  if (has("title")) correction.title = next.title;
  if (has("address")) correction.address = next.address;
  if (has("city")) correction.city = next.city;
  if (has("start")) correction.start = next.start;
  if (has("end")) correction.end = next.end || null;
  if (has("multi_day_end")) correction.multi_day_end = next.multi_day_end || null;
  if (has("description")) correction.description = next.description;
  if (has("venue")) {
    correction.venue = next.venue;
    // The pin follows the ADDRESS. A new name at the same address stays put.
    if (row.lat !== null && row.lng !== null) Object.assign(correction, { lat: row.lat, lng: row.lng });
  }
  return {
    ok: true,
    correction,
    placeChanged: has("address") || has("city"),
    price: has("price") ? next.price || "See listing" : undefined,
    ticketUrl: has("ticket_url") ? next.ticket_url : undefined,
    changed,
  };
}

// ── Database ────────────────────────────────────────────────────────────────

export interface ReportForEdit {
  status: string;
  reason: string;
  check_note: string | null;
  evidence_url: string;
  event: EditRow;
}

export async function getReportForEdit(reportId: string): Promise<ReportForEdit | null> {
  if (!sql) return null;
  const [r] = await sql<(Omit<ReportForEdit, "event" | "status"> & { report_status: string } & EditRow)[]>`
    select r.status as report_status, r.reason, r.check_note, r.evidence_url,
           e.id::text as id, e.event_key, e.title, e.venue, e.city, e.address, e.source_url, e.description,
           to_char(e.start_at at time zone 'America/Chicago', 'YYYY-MM-DD"T"HH24:MI') as start_local,
           e.all_day,
           to_char(e.end_at at time zone 'America/Chicago', 'YYYY-MM-DD"T"HH24:MI') as end_local,
           to_char(e.multi_day_end at time zone 'America/Chicago', 'YYYY-MM-DD') as multi_day_end,
           e.lat::float as lat, e.lng::float as lng, e.status, e.price, coalesce(e.ticket_url, '') as ticket_url
    from event_reports r join events e on e.id = r.event_id
    where r.id::text = ${reportId}
  `;
  if (!r) return null;
  const { report_status, reason, check_note, evidence_url, ...event } = r;
  return { status: report_status, reason, check_note, evidence_url, event };
}

export type EditOutcome =
  | { kind: "saved"; eventId: string; title: string; changed: EditField[]; pinMoved: boolean }
  | { kind: "invalid"; error: string }
  | { kind: "stale" }
  | { kind: "unchanged" }
  | { kind: "already" }
  | { kind: "unknown" };

/** Save the edit and close the report as "edited", together or not at all. */
export async function applyReportEdit(
  reportId: string,
  next: EditValues,
  rev: string,
  via: "email" | "admin",
  lookup: (address: string, city: string) => Promise<GeoResult | null> = (a, c) => geocode(a, c, "MN", true),
): Promise<EditOutcome> {
  if (!sql) return { kind: "unknown" };
  const report = await getReportForEdit(reportId);
  if (!report) return { kind: "unknown" };
  if (report.status !== "pending") return { kind: "already" };
  const row = report.event;
  if (rev !== editRev(row)) return { kind: "stale" };

  const parsed = parseEdit(row, next, `Reader report: ${report.reason.slice(0, 200)}`);
  if (!parsed.ok) return { kind: "invalid", error: parsed.error };
  if (parsed.changed.length === 0) return { kind: "unchanged" };
  const c = parsed.correction;

  if (parsed.placeChanged) {
    const pin = await lookup(next.address, next.city);
    if (!pin) {
      return { kind: "invalid", error: "We couldn't match that address on the map, so nothing was saved. Use a house number and street, and check the city." };
    }
    c.lat = pin.lat;
    c.lng = pin.lng;
  }

  // Price and ticket link alone leave the planner nothing to do, which is not an error.
  const planned = Object.keys(c).some((k) => k !== "id" && k !== "why");
  const problem = planned ? validateCorrection(c) : null;
  if (problem) return { kind: "invalid", error: problem };
  const plan = planCorrection(row, c);
  const edit = plan.kind === "edit" ? plan : null;
  const f = edit?.fields ?? {};
  const val = (k: keyof CorrectionRow) => nextValue(f, row, k);
  const endLocal = val("end_local") as string | null;
  const spanDay = val("multi_day_end") as string | null;

  return await sql.begin(async (tx): Promise<EditOutcome> => {
    // Claim the report first: a double tap finds it closed and writes nothing.
    const claimed = await tx`
      update event_reports
      set status = 'actioned', outcome = 'edited', reviewed_at = now(), decided_via = ${via},
          review_note = ${`Listing corrected: ${parsed.changed.join(", ")}.`}
      where id::text = ${reportId} and status = 'pending'
      returning id
    `;
    if (claimed.length === 0) return { kind: "already" };

    if (edit?.newKey) {
      const [clash] = await tx<{ title: string }[]>`
        select title from events where event_key = ${edit.newKey} and id::text <> ${row.id} limit 1
      `;
      if (clash) throw new ClashError(clash.title);
    }
    await tx`
      update events set
        event_key     = ${edit?.newKey ?? row.event_key},
        title         = ${val("title")},
        venue         = ${val("venue")},
        city          = ${val("city")},
        address       = ${val("address")},
        description   = ${val("description")},
        lat           = ${val("lat")},
        lng           = ${val("lng")},
        start_at      = (${val("start_local") as string}::text::timestamp at time zone 'America/Chicago'),
        all_day       = ${val("all_day") as boolean},
        end_at        = (${endLocal}::text::timestamp at time zone 'America/Chicago'),
        multi_day_end = (${spanDay === null ? null : `${spanDay}T23:59`}::text::timestamp at time zone 'America/Chicago'),
        price         = ${parsed.price ?? row.price},
        price_tier    = ${parsed.price === undefined ? tx`price_tier` : normalizeTier(parsed.price)},
        ticket_url    = ${parsed.ticketUrl ?? row.ticket_url},
        verified_at   = ${edit?.affectsVerification ? null : tx`verified_at`},
        corrected_at  = now(),
        updated_at    = now()
      where id::text = ${row.id}
    `;
    await tx`
      insert into admin_audit (action, event_id, patch)
      values ('report_edit', ${row.id}::uuid, ${tx.json({
        report_id: reportId,
        via,
        before: Object.fromEntries(parsed.changed.map((k) => [k, editValues(row)[k]])),
        after: Object.fromEntries(parsed.changed.map((k) => [k, next[k]])),
      } as never)})
    `;
    return { kind: "saved", eventId: row.id, title: String(val("title")), changed: parsed.changed, pinMoved: parsed.placeChanged };
  }).catch((err: unknown): EditOutcome => {
    if (err instanceof ClashError) {
      return { kind: "invalid", error: `Another listing already has that title, venue and day: “${err.message}”. Nothing was saved.` };
    }
    throw err;
  });
}

/** Thrown inside the transaction so the claimed report rolls back with it. */
class ClashError extends Error {}

// ── The form ────────────────────────────────────────────────────────────────

const INPUT =
  "display:block;width:100%;box-sizing:border-box;margin:6px 0 16px;padding:11px 12px;border-radius:8px;border:1px solid #3a4763;background:#131d33;color:#f2ecdd;font:16px/1.45 Georgia,serif;";
const LABELS: Record<EditField, [label: string, type: string, hint?: string]> = {
  title: ["Title", "text"],
  venue: ["Venue", "text"],
  address: ["Address", "text", "The map pin follows the address. If the event moved, change this too."],
  city: ["City", "text"],
  start: ["Starts", "datetime-local"],
  end: ["Ends (optional)", "datetime-local"],
  multi_day_end: ["Last day, for runs of several days (optional)", "date"],
  price: ["Price", "text"],
  ticket_url: ["Ticket link (optional)", "url"],
  description: ["Description", "textarea"],
};

/** Everything here is public input or listing text, so all of it is escaped. */
export function renderEditForm(
  report: ReportForEdit,
  values: EditValues,
  rev: string,
  action: string,
  button: string,
  error?: string,
): string {
  const fields = EDIT_FIELDS.map((f) => {
    const [label, type, hint] = LABELS[f];
    const control =
      type === "textarea"
        ? `<textarea name="${f}" rows="9" style="${INPUT}">\n${esc(values[f])}</textarea>`
        : `<input name="${f}" type="${type}" value="${esc(values[f])}" style="${INPUT}">`;
    return `<label style="display:block;font-size:13.5px;color:#cdd5e4;">${label}${hint ? `<span style="display:block;font-size:12.5px;color:#9aa3b5;">${hint}</span>` : ""}${control}</label>`;
  }).join("");
  return `${error ? `<p role="alert" style="padding:11px 13px;border-left:3px solid #e0a458;background:#1a2235;color:#e0b070;">${esc(error)}</p>` : ""}
<div style="margin:0 0 20px;padding:12px 14px;border:1px solid #2a3550;border-radius:10px;background:#131d33;font-size:14px;line-height:1.5;color:#cdd5e4;">
<div><span style="color:#9aa3b5;">Reader said:</span> ${esc(report.reason)}</div>
${report.check_note ? `<div style="margin-top:8px;"><span style="color:#9aa3b5;">Our check:</span> ${esc(report.check_note)}</div>` : ""}
</div>
<form method="post" action="${esc(action)}">
<input type="hidden" name="rev" value="${esc(rev)}">
${fields}
<button type="submit" style="${button}">Save and close the report</button>
</form>
<p style="font-size:12.5px;color:#9aa3b5;margin-top:18px;">Nothing changes until you save.</p>`;
}
