import { esc } from "@/lib/digest";
import { EMAIL_HEAD } from "@/lib/email-head";
import { verifyReportToken, reportActionSecret, isReportAction } from "@/lib/report-token";
import { applyEmailedDecision, type DecisionOutcome } from "@/lib/event-reports";
import { revalidateReportDecision } from "@/lib/report-revalidate";
import {
  getReportForEdit, editValues, editRev, readEditForm, applyReportEdit, renderEditForm,
  type EditOutcome,
} from "@/lib/report-edit";

/**
 * One-tap report decisions from the ops email.
 *
 * GET  → a confirmation page, or the edit form for "Fix it". IT CHANGES NOTHING.
 * POST → applies the decision.
 *
 * That split is the whole security design. Outlook Safe Links and Gmail's
 * scanners fetch every URL in a message before a human sees it, so a GET that
 * hid a listing would fire on delivery and take events off the site by itself.
 * The token is checked on both, and it signs the ACTION as well as the report
 * id, so a "keep" link cannot be edited into a "take it down".
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parse(req: Request): { id: string; action: string; token: string } {
  const url = new URL(req.url);
  return {
    id: (url.searchParams.get("id") ?? "").trim(),
    action: (url.searchParams.get("a") ?? "").trim(),
    token: (url.searchParams.get("t") ?? "").trim(),
  };
}

export async function GET(req: Request): Promise<Response> {
  const { id, action, token } = parse(req);
  if (!isReportAction(action) || !verifyReportToken(id, action, token, reportActionSecret())) {
    return page(400, "Link expired", "<p>That link isn't valid any more. Open the report in Admin instead.</p>");
  }

  if (action === "edit") return editPage(req, id);

  const isDelete = action === "delete";
  const verb = isDelete ? "Take this listing down" : "Keep this listing";
  const detail = isDelete
    ? "It will be hidden from the site straight away. Nothing is deleted — it stays in the database as a draft and one click in Admin puts it back."
    : "The report will be closed as reviewed with no change. The listing stays live.";

  // The action lives in the form, not in a link, so nothing here fires by being
  // fetched. Values are re-signed the same way and re-checked on POST.
  return page(
    200,
    verb,
    `<p>${esc(detail)}</p>
     <form method="post" action="/report-action?id=${encodeURIComponent(id)}&a=${esc(action)}&t=${encodeURIComponent(token)}">
       <button type="submit" style="${isDelete ? BTN_DANGER : BTN_OK}">${esc(verb)}</button>
     </form>
     <p style="font-size:12.5px;color:#9aa3b5;margin-top:18px;">Tapped this by mistake? Just close the page — nothing has happened yet.</p>`,
  );
}

export async function POST(req: Request): Promise<Response> {
  const { id, action, token } = parse(req);
  if (!isReportAction(action) || !verifyReportToken(id, action, token, reportActionSecret())) {
    return page(400, "Link expired", "<p>That link isn't valid any more. Open the report in Admin instead.</p>");
  }

  if (action === "edit") return saveEdit(req, id);

  let outcome: DecisionOutcome;
  try {
    outcome = await applyEmailedDecision(id, action);
  } catch (err) {
    console.error("[report-action] failed:", err);
    return page(500, "Something went wrong", "<p>The decision was not saved. Please use Admin → Reports.</p>");
  }

  if (outcome.kind === "unknown") {
    return page(404, "Report not found", "<p>That report no longer exists.</p>");
  }
  if (outcome.kind === "already") {
    return page(
      200,
      "Already decided",
      `<p>“${esc(outcome.title)}” was already reviewed (${esc(outcome.status)}). Nothing changed.</p>`,
    );
  }

  // Rule 1: the decision is committed above. A cache that will not clear must
  // never turn a saved decision into an error page.
  await revalidateReportDecision(outcome.eventId, action);

  const done =
    action === "delete"
      ? `“${esc(outcome.title)}” is hidden. It's a draft now, not a deletion — Admin → Events puts it back.`
      : `“${esc(outcome.title)}” stays live and the report is closed.`;
  return page(200, action === "delete" ? "Taken down" : "Kept", `<p>${done}</p>`);
}

const via = (req: Request) => (new URL(req.url).searchParams.get("from") === "admin" ? "admin" : "email");
const ALREADY = "<p>That report was already reviewed. Nothing changed.</p>";

/** The form posts back to its own signed address, so POST re-checks the token. */
async function editPage(req: Request, id: string, kept?: FormData, error?: string): Promise<Response> {
  const report = await getReportForEdit(id);
  if (!report) return page(404, "Report not found", "<p>That report no longer exists.</p>");
  if (report.status !== "pending") return page(200, "Already decided", ALREADY);
  const url = new URL(req.url);
  return page(
    error ? 400 : 200,
    "Fix this listing",
    renderEditForm(
      report,
      // After a mistake, what was typed comes back rather than the old listing.
      kept ? readEditForm(kept) : editValues(report.event),
      kept ? String(kept.get("rev") ?? "") : editRev(report.event),
      url.pathname + url.search,
      BTN_OK,
      error,
    ),
  );
}

async function saveEdit(req: Request, id: string): Promise<Response> {
  let form: FormData;
  let out: EditOutcome;
  try {
    form = await req.formData();
    out = await applyReportEdit(id, readEditForm(form), String(form.get("rev") ?? ""), via(req));
  } catch (err) {
    console.error("[report-action] edit failed:", err);
    return page(500, "Something went wrong", "<p>Nothing was saved. Go back and try again.</p>");
  }
  switch (out.kind) {
    case "invalid":
      return editPage(req, id, form, out.error);
    case "unchanged":
      return editPage(req, id, form, "Nothing is different yet. Change something, or use “Keep it” in the email to close the report.");
    case "stale":
      return editPage(req, id, undefined, "This listing changed while the form was open, so nothing was saved. These are its details now.");
    case "already":
      return page(200, "Already decided", ALREADY);
    case "unknown":
      return page(404, "Report not found", "<p>That report no longer exists.</p>");
  }
  await revalidateReportDecision(out.eventId, "edit");
  return page(
    200,
    "Listing updated",
    `<p>“${esc(out.title)}” is updated and the report is closed.</p>
     <p>Changed: ${esc(out.changed.map((f) => f.replace(/_/g, " ")).join(", "))}.${out.pinMoved ? " The map pin moved with the address, so check it on the listing." : ""}</p>
     <p><a href="/event/${esc(out.eventId)}" style="color:#c9a961;">See the listing</a></p>`,
  );
}

const BTN_DANGER =
  "display:inline-block;padding:14px 22px;border-radius:10px;border:1px solid #a05c3b;background:#a05c3b;color:#fff;font-size:15px;cursor:pointer;";
const BTN_OK =
  "display:inline-block;padding:14px 22px;border-radius:10px;border:1px solid #c9a961;background:#c9a961;color:#0d1526;font-size:15px;cursor:pointer;";

function page(status: number, title: string, bodyHtml: string): Response {
  return new Response(
    `<!doctype html><html><head>${EMAIL_HEAD}<title>${esc(title)} — City Pulse MN</title></head>
<body style="margin:0;padding:32px 20px;background:#0d1526;font-family:Georgia,serif;color:#f2ecdd;">
<div style="max-width:520px;margin:0 auto;">
<h1 style="font-size:20px;color:#c9a961;margin:0 0 12px;">${esc(title)}</h1>
${bodyHtml}
<p style="margin-top:26px;font-size:12.5px;"><a href="/admin/reports" style="color:#c9a961;">Open Admin → Reports</a></p>
</div></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}
