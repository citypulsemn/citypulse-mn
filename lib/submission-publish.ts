import { getSubmissionForDecision, markSubmissionReviewed, markDecidedVia, submissionToDbEvent } from "./submissions";
import { realCorrections, correctedSubmission, type SubmissionCorrections } from "./submission-check";
import { upsertEvents } from "./upsert";
import { roomPin } from "./room-pin";

/**
 * Turn a reviewed submission into a published event.
 *
 * Shared on purpose. The admin screen and the one-tap link in the inbox email
 * reach the same code, so "approve" means the same thing wherever it is
 * pressed — and `lib/submission-actions.ts` cannot be the home for it because
 * it is a "use server" module gated on assertAdmin, which a signed email link
 * has no session for.
 *
 * `applyCorrections` is the whole point of the check. The two submissions
 * handled by hand in Sep 2026 both needed edits before they were fit to
 * publish; holding those edits on the row means the operator taps once instead
 * of repeating the research.
 */
export type PublishOutcome =
  | { ok: true; title: string; corrected: string[] }
  | { ok: false; reason: "not-found" | "already-decided" | "failed" }
  /** The address matched nothing exact. Nothing was published; ask for a better one. */
  | { ok: false; reason: "no-pin"; place: Place };

export interface Place {
  address: string;
  city: string;
}

export async function publishSubmission(
  id: string,
  opts: {
    applyCorrections: boolean;
    via: string;
    /**
     * A pin to use INSTEAD of geocoding, for an operator publishing from a script
     * with coordinates they checked themselves.
     */
    geo?: { lat: number; lng: number };
    /** The address the operator typed after the first one matched nothing. */
    place?: Place;
  },
): Promise<PublishOutcome> {
  const sub = await getSubmissionForDecision(id);
  if (!sub) return { ok: false, reason: "not-found" };
  // Idempotent by design: mail clients retry, and a double tap must not
  // publish twice or flip a rejection back to approved.
  if (sub.status !== "pending") return { ok: false, reason: "already-decided" };

  const proposed = (sub.check_corrections ?? {}) as SubmissionCorrections;
  const corrections = opts.applyCorrections ? realCorrections(sub, proposed) : {};
  if (opts.place) {
    // What the operator typed wins, including typing the original back over the check's.
    delete corrections.address;
    delete corrections.city;
    Object.assign(corrections, realCorrections(sub, opts.place));
  }
  const fields = correctedSubmission(sub as unknown as Record<string, unknown>, corrections) as unknown as typeof sub;

  try {
    // Geocode whatever address we are actually publishing — the corrected one
    // when there is one, which is how the Animal Farm pin got fixed.
    // No pin, no listing. This used to fall back to downtown Minneapolis without a
    // word: 19 live events were there by 1 Jan 2027, one found by a reader.
    const geo = opts.geo ?? (await roomPin(fields.venue, fields.address, fields.city, true));
    if (!geo) return { ok: false, reason: "no-pin", place: { address: fields.address, city: fields.city } };
    const event = submissionToDbEvent(
      {
        title: fields.title,
        category: fields.category as never,
        venue: fields.venue,
        city: fields.city,
        address: fields.address,
        start_local: fields.start_local,
        end_local: fields.end_local,
        price: fields.price,
        ticket_url: fields.ticket_url,
        description: fields.description,
        source_url: fields.source_url,
      },
      geo,
    );
    await upsertEvents([event]);
  } catch {
    return { ok: false, reason: "failed" };
  }

  await markSubmissionReviewed(
    id,
    "approved",
    Object.keys(corrections).length > 0
      ? `published with ${Object.keys(corrections).length} correction(s)${opts.place ? ", address confirmed by hand" : " from the check"}`
      : "published as submitted",
  );
  await markDecidedVia(id, opts.via);
  return { ok: true, title: fields.title, corrected: Object.keys(corrections) };
}

export async function rejectSubmission(
  id: string,
  opts: { via: string; note?: string },
): Promise<PublishOutcome> {
  const sub = await getSubmissionForDecision(id);
  if (!sub) return { ok: false, reason: "not-found" };
  if (sub.status !== "pending") return { ok: false, reason: "already-decided" };
  await markSubmissionReviewed(id, "rejected", opts.note);
  await markDecidedVia(id, opts.via);
  return { ok: true, title: sub.title, corrected: [] };
}
