/**
 * Re-verify near-term events against their sources (roadmap 4.5).
 *
 *   npm run verify -- --emit-queue=verify-queue.json     write the batches to check (one SELECT)
 *   ... subagents research, the answers are joined into verdicts.md ...
 *   npm run verify -- --from=verdicts.md --dry-run       report, change nothing
 *   npm run verify -- --from=verdicts.md                 apply
 *
 * Policy (enforced in lib/verify.ts, unit-tested):
 *   - cancel ONLY on explicit evidence; a missing page never cancels an event
 *   - time changes are flagged for the admin, never auto-applied
 *
 * NO API CALL (4 Dec 2026). The research half is done by the citypulse-monday-verify
 * and citypulse-thursday-verify scheduled tasks on the Claude subscription. Until
 * then a paid pass lived here too, and GitHub ran it whenever the local pass came in
 * under 80; with auto-reload on, each one reached Taren's card. Both free halves
 * route through the same `routeVerdicts`, so a hand-made file cannot skip the
 * evidence rule, the unknown-venue gate or the weak-source flag. See
 * docs/MANUAL-VERIFY.md and docs/deploy-history/DEPLOY-NO-PAID-API-STEP3.md.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { sql } from "../lib/db";
import { flagProblem } from "../lib/cli-flags";
import { revalidateAndReport } from "../lib/revalidate-client";
import {
  selectForVerification,
  routeVerdicts,
  unprovenAlarm,
  parseVerdictFile,
  buildVerifyQueue,
  DEFAULT_CAP,
  VERDICTS,
  VERIFY_HORIZON_DAYS,
  type RoutableEvent,
} from "../lib/verify";
import {
  markVerified,
  cancelVerified,
  flagVerification,
  recordVerifyPass,
} from "../lib/upsert";
import type { EventStatus } from "../lib/types";
import { recordRunSpend } from "../lib/model-spend";
import { hideContradictedListings, AUTO_HIDE_DAYS } from "../lib/verify-hide";

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);

/** Print the year gate's alarm and fail the run when it is the loud one. */
function reportUnproven(alarm: ReturnType<typeof unprovenAlarm>): void {
  if (!alarm) return;
  if (alarm.level === "error") {
    console.error(alarm.message);
    process.exitCode = 1;
    return;
  }
  console.warn(alarm.message);
}

async function main() {
  const problem = flagProblem(
    process.argv,
    process.env,
    "verify",
    ["from", "emit-queue", "cap", "days", "source"],
    ["dry-run"],
  );
  if (problem) {
    console.error(
      `[verify] ✗ ${problem}\n` +
        `         Refusing to run, because the flags were not read as typed.`,
    );
    process.exit(2);
  }

  const dryRun = process.argv.includes("--dry-run");
  const capArg = process.argv.find((a) => a.startsWith("--cap="));
  const cap = capArg ? Math.max(1, Number(capArg.slice(6)) || DEFAULT_CAP) : DEFAULT_CAP;
  // How far ahead to look. The horizon used to be hardcoded at 7 days in TWO
  // places — here and in selectForVerification — so 88% of unverified events
  // were invisible to this pass until the week they happened. Both now follow
  // this one value.
  const daysArg = process.argv.find((a) => a.startsWith("--days="));
  const days = daysArg ? Math.max(1, Number(daysArg.slice(7)) || VERIFY_HORIZON_DAYS) : VERIFY_HORIZON_DAYS;
  // Target one source. Chasing a suspect index page is a recurring job — this
  // is the third time — and without it the only way to reach those rows is to
  // raise the cap until the risk ordering happens to include them.
  const sourceArg = process.argv.find((a) => a.startsWith("--source="));
  const source = sourceArg ? sourceArg.slice(9) : null;

  const emitQueue = arg("emit-queue") ?? null;
  const fromFile = arg("from") ?? null;

  if (emitQueue && fromFile) {
    console.error("[verify] ✗ --emit-queue and --from do different jobs; pass one at a time.");
    process.exit(2);
  }
  if (!emitQueue && !fromFile) {
    console.error(
      "[verify] ✗ pass --emit-queue=FILE or --from=FILE. Verify no longer calls the API (4 Dec 2026): " +
        "the Monday and Thursday scheduled tasks run it, with subagents doing the research.",
    );
    process.exit(2);
  }
  if (!sql) throw new Error("DATABASE_URL is required");

  const rows = await sql<
    { id: string; title: string; venue: string; city: string; start: string; sourceUrl: string; ticketUrl: string; status: EventStatus; verifiedAt: string | null }[]
  >`
    select id::text as id, title, venue, city,
           to_char(start_at at time zone 'America/Chicago', 'YYYY-MM-DD"T"HH24:MI') as start,
           source_url as "sourceUrl", ticket_url as "ticketUrl", status,
           verified_at::text as "verifiedAt"
    from events
    where status = 'published' and start_at >= now()
      and start_at <= now() + (${days} * interval '1 day')
      and (${source}::text is null or source_url like '%' || ${source} || '%')
  `;

  const candidates = selectForVerification(rows, new Date(), { cap, days });
  const freshLooks = candidates.filter((c) => !rows.find((r) => r.id === c.id)?.verifiedAt).length;
  const unverifiedInWindow = rows.filter(
    (r) => !r.verifiedAt && (r.sourceUrl || r.ticketUrl).trim().length > 0,
  ).length;

  // ── stage 1, free: hand the queue to a supervised session ────────────────
  if (emitQueue) {
    const payload = {
      generatedAt: new Date().toISOString(),
      horizonDays: days,
      cap,
      // Carried in the file so the session need not remember them, and so a
      // verdict outside this set is a file error rather than a guess.
      allowedVerdicts: VERDICTS,
      batches: buildVerifyQueue(candidates),
    };
    writeFileSync(emitQueue, JSON.stringify(payload, null, 2));
    console.log(
      `[verify] wrote ${candidates.length} event(s) to ${emitQueue} ` +
        `(${freshLooks} never verified, window ${rows.length} over ${days}d). No model call, nothing written to the database.`,
    );
    if (unverifiedInWindow > freshLooks) {
      console.warn(
        `[verify] ⚠ ${unverifiedInWindow - freshLooks} never-verified event(s) in this window are past the cap of ${cap}`,
      );
    }
    return void (await sql.end({ timeout: 5 }));
  }

  // ── stage 2, free: apply verdicts researched elsewhere ───────────────────
  if (fromFile) {
    // Validated against the whole WINDOW, not against `candidates`. The cap is
    // a budget for model calls, not a filter on answers already in hand — a
    // verdict for a still-published event that happens to fall outside today's
    // top 200 is perfectly good and must not be thrown away.
    const validIds = new Set(rows.map((r) => r.id));
    let text: string;
    try {
      text = readFileSync(fromFile, "utf8");
    } catch (err) {
      console.error(`[verify] ✗ cannot read ${fromFile}:`, err);
      process.exitCode = 1;
      return void (await sql.end({ timeout: 5 }));
    }

    const { verdicts, rejected } = parseVerdictFile(text, validIds);
    // Rule 6. A file that half-applied while printing a success line is the
    // failure this whole path has to avoid, so every rejection is named.
    for (const r of rejected) console.warn(`[verify] ⚠ dropped ${r.entry} — ${r.why}`);
    console.log(
      `[verify] ${fromFile}: ${verdicts.length} usable verdict(s), ${rejected.length} dropped` +
        ` · window ${rows.length} over ${days}d${dryRun ? " (DRY RUN)" : ""}`,
    );
    if (verdicts.length === 0) {
      console.error("[verify] ✗ nothing usable in that file — nothing applied.");
      process.exitCode = 1;
      return void (await sql.end({ timeout: 5 }));
    }

    const routed = routeVerdicts(verdicts, rows as RoutableEvent[]);
    for (const line of routed.lines) console.log(line);

    // DISTINCT EVENTS, not the sum of the three buckets. A weak-source row gets
    // BOTH a stamp and a flag, so adding the buckets double-counts it — the
    // first real run reported 163 for 153 events. `checked` is the field a
    // coverage floor would be read off, so it has to be a count of rows.
    const touched = new Set([
      ...routed.confirms,
      ...routed.cancels.map((c) => c.id),
      ...routed.flags.map((f) => f.id),
    ]);
    let cancelled = 0;
    if (!dryRun) {
      await markVerified(routed.confirms);
      cancelled = await cancelVerified(routed.cancels);
      for (const f of routed.flags) await flagVerification(f.id, f.verdict, f.note);
      if (touched.size > 0) {
        await recordVerifyPass("file", {
          checked: touched.size,
          confirmed: routed.confirms.length,
          cancelled,
          flagged: routed.flags.length,
          // What the file offered — NOT candidates.length, which on this path is
          // whatever today's selector happens to pick and has nothing to do with
          // what was researched, possibly days ago under a different --cap.
          ofFile: verdicts.length,
          dropped: rejected.length,
        });
      }
    }
    console.log(
      `\n[verify] confirmed ${routed.confirms.length}, cancelled ${routed.cancels.length}, ` +
        `flagged ${routed.flags.length}${dryRun ? " — dry run, nothing written." : " — applied and recorded."}`,
    );
    reportUnproven(unprovenAlarm(routed.confirms.length, routed.flags));

    // A6 (Taren's Q2a, 7 Dec 2026): a listing the venue's own calendar
    // contradicts, starting within AUTO_HIDE_DAYS, comes down now rather than
    // waiting in the queue. Reads the OPEN flags, so it also catches ones raised
    // by earlier passes. The Monday ops email carries a "Put it back" button.
    const hidden = await hideContradictedListings(dryRun);
    for (const h of hidden) {
      console.log(`[verify]   ⤓ ${dryRun ? "WOULD HIDE" : "HIDDEN"} "${h.title}" @ ${h.venue} · ${h.day} — venue lists something else`);
    }
    if (hidden.length > 0) {
      console.log(`[verify] ${hidden.length} contradicted listing(s) within ${AUTO_HIDE_DAYS} days ${dryRun ? "would be" : "were"} hidden.`);
    }

    if (!dryRun && (routed.cancels.length > 0 || routed.confirms.length > 0 || hidden.length > 0)) {
      await revalidateAndReport(
        "verify",
        `verify pass (from file) — ${routed.cancels.length} cancelled, ${routed.confirms.length} confirmed, ${hidden.length} hidden`,
        [...routed.cancels.map((c) => c.id), ...hidden.map((h) => h.id)],
      );
    }
    return void (await sql.end({ timeout: 5 }));
  }

  // Both paths above return; the paid pass that followed was removed 4 Dec 2026.
}

main()
  .catch((err) => {
    console.error("[verify] fatal:", err);
    process.exitCode = 1;
  })
  // Recorded whether the run finished or died: the calls were already paid for.
  // A free path (--emit-queue / --from / a standing-down gate) makes no call,
  // and recordRunSpend writes no row for a zero-call run.
  .finally(() => recordRunSpend("verify"));
