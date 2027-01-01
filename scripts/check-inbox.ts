/**
 * THE INBOX: check what strangers sent us, then tell Taren once.
 *
 *   npm run inbox                              say what is waiting (free)
 *   npm run inbox -- --emit=DIR                write DIR/queue.json: the waiting items and
 *                                              the prompts that check them (free)
 *   npm run inbox -- --from=DIR [--dry-run]    read the answers in DIR, save them, email (free)
 *
 * NO MODEL CALL, ANYWHERE IN THIS FILE (Dec 2026). The checking itself is done by
 * the citypulse-inbox scheduled task on Taren's PC, on the Claude subscription: it
 * runs --emit, has subagents answer the prompts with web search, saves their
 * answers as DIR/reports.md and DIR/submissions.md, then runs --from. Until 4 Dec
 * 2026 this script called the API from GitHub Actions every half hour, and with
 * auto-reload on, every paid call reached Taren's card. The prompts and parsers
 * did not change; only who answers them did.
 *
 * What this costs in promptness: a report used to be checked about a minute after
 * it arrived (a GitHub dispatch from the form). Now it waits for the next local
 * run, every two hours from 8am to 10pm Central, and overnight until 8am. The
 * lag warning in the email (lib/report-check.ts inboxLagWarning) says when the
 * wait was longer than any schedule explains, which means runs were missed.
 *
 * The queue file pins WHICH items were sent out to be checked. --from only saves
 * answers for items in that file that are still unchecked, so a report that
 * arrived mid-run waits for the next run instead of being marked "no verdict".
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { sql } from "../lib/db";
import {
  getUncheckedReports,
  getOldestUncheckedReportMinutes,
  saveReportCheck,
  type UncheckedReportRow,
} from "../lib/event-reports";
import {
  getUncheckedSubmissions,
  saveSubmissionCheck,
  type UncheckedSubmissionRow,
} from "../lib/submissions";
import {
  buildReportCheckPrompt,
  parseReportChecks,
  selectReportsToCheck,
  recommendationFor,
  verdictHeadline,
  inboxLagWarning,
  type ReportCheckInput,
  type ReportCheckResult,
} from "../lib/report-check";
import { chiNow } from "../lib/clock";
import {
  hasExpired,
  buildSubmissionCheckPrompt,
  parseSubmissionChecks,
  recommendationForSubmission,
  submissionVerdictHeadline,
  type SubmissionCheckInput,
  type SubmissionCheckResult,
} from "../lib/submission-check";
import { sendInboxEmail, type ReportRow, type SubmissionRow } from "../lib/inbox-email";

const dryRun = process.argv.includes("--dry-run");
const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) || undefined;
const emitDir = arg("emit");
const fromDir = arg("from");
const LIMIT = 5;

interface InboxQueue {
  at: string;
  reportIds: string[];
  submissionIds: string[];
  reportPrompt: string | null;
  submissionPrompt: string | null;
}

function toReportInput(r: UncheckedReportRow): ReportCheckInput {
  return {
    reportId: r.id,
    eventId: r.event_id,
    title: r.event_title,
    venue: r.event_venue,
    city: r.event_city,
    start: r.event_start,
    sourceUrl: r.event_source_url,
    ticketUrl: r.event_ticket_url,
    kind: r.kind,
    reason: r.reason,
    evidenceUrl: r.evidence_url,
  };
}

function toSubmissionInput(s: UncheckedSubmissionRow): SubmissionCheckInput {
  return {
    submissionId: s.id,
    title: s.title,
    venue: s.venue,
    city: s.city,
    address: s.address,
    start_local: s.start_local,
    end_local: s.end_local,
    price: s.price,
    ticket_url: s.ticket_url,
    source_url: s.source_url,
    description: s.description,
  };
}

/** Already over? Arithmetic on the submitter's own date, settled without any check. */
function splitExpired(subs: UncheckedSubmissionRow[]) {
  const now = chiNow();
  return {
    expired: subs.filter((s) => hasExpired(s.start_local, s.end_local, now)),
    live: subs.filter((s) => !hasExpired(s.start_local, s.end_local, now)),
  };
}

async function main() {
  if (!sql) throw new Error("DATABASE_URL is required");
  if (emitDir && fromDir) throw new Error("--emit and --from do different jobs; pass one at a time.");

  const pendingSubs = await getUncheckedSubmissions(LIMIT);
  const pendingReports = await getUncheckedReports(LIMIT);
  // Read the waiting time NOW: saveReportCheck below stamps checked_at.
  const oldestWaitMinutes = await getOldestUncheckedReportMinutes();
  console.log(
    `[inbox] ${pendingSubs.length} unchecked submission(s), ${pendingReports.length} unchecked report(s)` +
      `${dryRun ? " (DRY RUN)" : ""}`,
  );

  if (emitDir) {
    const { live } = splitExpired(pendingSubs);
    const reports = selectReportsToCheck(pendingReports.map(toReportInput), LIMIT);
    const subs = live.map(toSubmissionInput);
    const queue: InboxQueue = {
      at: new Date().toISOString(),
      reportIds: reports.map((r) => r.reportId),
      // Expired ones ride along by id so --from can record them; they need no prompt.
      submissionIds: pendingSubs.map((s) => s.id),
      reportPrompt: reports.length > 0 ? buildReportCheckPrompt(reports) : null,
      submissionPrompt: subs.length > 0 ? buildSubmissionCheckPrompt(subs) : null,
    };
    mkdirSync(emitDir, { recursive: true });
    writeFileSync(join(emitDir, "queue.json"), JSON.stringify(queue, null, 2));
    console.log(
      `[inbox] wrote ${join(emitDir, "queue.json")}: ${reports.length} report(s) and ` +
        `${subs.length} submission(s) to check, ${pendingSubs.length - subs.length} expired submission(s).`,
    );
    return void (await sql.end({ timeout: 5 }));
  }

  if (!fromDir) {
    // The old default called the API. Nothing here may, so the bare command only reports.
    if (pendingSubs.length + pendingReports.length > 0) {
      console.log("[inbox] items are waiting. The citypulse-inbox scheduled task checks them (--emit, then --from).");
    }
    return void (await sql.end({ timeout: 5 }));
  }

  // ── --from: save the answers for the items that were sent out ─────────────
  const queue = JSON.parse(readFileSync(join(fromDir, "queue.json"), "utf8")) as InboxQueue;
  const readAnswer = (name: string) => {
    const p = join(fromDir, name);
    return existsSync(p) ? readFileSync(p, "utf8") : "";
  };

  const sentSubs = new Set(queue.submissionIds);
  const sentReports = new Set(queue.reportIds);
  const workSubs = pendingSubs.filter((s) => sentSubs.has(s.id));
  const workReports = pendingReports.filter((r) => sentReports.has(r.id));
  console.log(`[inbox] ${workSubs.length} submission(s) and ${workReports.length} report(s) from the queue are still unchecked.`);
  if (workSubs.length === 0 && workReports.length === 0) {
    return void (await sql.end({ timeout: 5 }));
  }

  const { expired, live } = splitExpired(workSubs);
  for (const s of expired) console.log(`[inbox] EXPIRED       ${s.title} — ${s.start_local} is past, no check run`);

  // Recorded as a verdict so they leave the unchecked queue. NOT auto-rejected:
  // a mistyped year is the one way this is wrong.
  const subResults: SubmissionCheckResult[] = expired.map((s) => ({
    submissionId: s.id,
    verdict: "expired" as const,
    note: `Starts ${s.start_local}, which is past. No source check was run.`,
  }));
  if (live.length > 0) {
    subResults.push(...parseSubmissionChecks(readAnswer("submissions.md"), new Set(live.map((s) => s.id))));
  }
  // Rule 6: a submission the check said nothing about is recorded as an error,
  // so a human sees it, rather than sitting unchecked and unmentioned.
  const subAnswered = new Set(subResults.map((r) => r.submissionId));
  for (const s of live) {
    if (!subAnswered.has(s.id)) {
      subResults.push({ submissionId: s.id, verdict: "error", note: "The check returned no verdict for this submission." });
    }
  }

  const repResults: ReportCheckResult[] =
    workReports.length > 0 ? parseReportChecks(readAnswer("reports.md"), new Set(workReports.map((r) => r.id))) : [];
  const repAnswered = new Set(repResults.map((r) => r.reportId));
  for (const r of workReports) {
    if (!repAnswered.has(r.id)) {
      repResults.push({ reportId: r.id, verdict: "error", note: "The check returned no verdict for this report." });
    }
  }

  // ── save, then say ───────────────────────────────────────────────────────
  const subById = new Map(workSubs.map((s) => [s.id, s]));
  for (const r of subResults) {
    const row = subById.get(r.submissionId);
    console.log(
      `[inbox] ${r.verdict.toUpperCase().padEnd(13)} ${row ? row.title : r.submissionId}\n` +
        `                 ${submissionVerdictHeadline(r.verdict)}${r.note ? ` ${r.note}` : ""}` +
        `${r.corrections ? `\n                 corrections: ${Object.keys(r.corrections).join(", ")}` : ""}` +
        `\n                 → ${recommendationForSubmission(r.verdict)}`,
    );
    if (!dryRun) {
      await saveSubmissionCheck(
        r.submissionId,
        r.verdict,
        r.note ?? null,
        r.evidence ?? null,
        (r.corrections ?? null) as Record<string, string> | null,
      );
    }
  }

  const repById = new Map(workReports.map((p) => [p.id, p]));
  for (const r of repResults) {
    const row = repById.get(r.reportId);
    console.log(
      `[inbox] ${r.verdict.toUpperCase().padEnd(13)} ${row ? `${row.event_title} @ ${row.event_venue}` : r.reportId}\n` +
        `                 ${verdictHeadline(r.verdict)}${r.note ? ` ${r.note}` : ""}` +
        `\n                 → ${recommendationFor(r.verdict, row?.kind)}`,
    );
    if (!dryRun) await saveReportCheck(r.reportId, r.verdict, r.note ?? null, r.evidence ?? null);
  }

  if (dryRun) {
    console.log("[inbox] dry run — nothing written, no email sent.");
    return void (await sql.end({ timeout: 5 }));
  }

  const subRows = subResults.flatMap<SubmissionRow>((result) => {
    const row = subById.get(result.submissionId);
    return row ? [{ result, row }] : [];
  });
  const repRows = repResults.flatMap<ReportRow>((result) => {
    const row = repById.get(result.reportId);
    return row ? [{ result, row }] : [];
  });

  const lagWarning = inboxLagWarning(oldestWaitMinutes);
  if (lagWarning) console.warn(`[inbox] ${lagWarning}`);
  const sent = await sendInboxEmail(subRows, repRows, lagWarning);
  if (sent) {
    console.log("[inbox] email sent");
  } else {
    // FAIL THE RUN. On 9 Sep 2026 a warning-and-exit-0 here let a reader-reported
    // wrong listing sit unmentioned. This is the ONLY email these items produce.
    // The checks are saved above, so re-running is safe.
    console.error(
      `[inbox] ⚠ email NOT sent — see the cause above. ` +
        `${subRows.length + repRows.length} checked item(s) are saved but nobody has been told.`,
    );
    process.exitCode = 1;
  }

  await sql.end({ timeout: 5 });
}

main().catch((err) => {
  console.error("[inbox] fatal:", err);
  process.exitCode = 1;
});
