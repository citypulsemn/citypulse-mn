import { revalidatePath, revalidateTag } from "next/cache";
import { esc } from "@/lib/digest";
import { EMAIL_HEAD } from "@/lib/email-head";
import { EVENTS_TAG } from "@/lib/events";
import { verifyPutBackToken, reportActionSecret } from "@/lib/report-token";
import { putBackAutoHidden, type PutBackOutcome } from "@/lib/verify-hide";

/**
 * A6 — "Put it back" for a listing the verify pass hid (lib/verify-hide.ts).
 *
 * Same split as app/report-action: GET only shows a confirmation and changes
 * nothing, because mail scanners fetch every link before a person sees it.
 * POST applies it. The token signs the listing id.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parse(req: Request): { id: string; token: string } {
  const url = new URL(req.url);
  return { id: (url.searchParams.get("id") ?? "").trim(), token: (url.searchParams.get("t") ?? "").trim() };
}

const invalid = () => page(400, "Link expired", "<p>That link isn't valid any more. Use Admin → Events instead.</p>");

export async function GET(req: Request): Promise<Response> {
  const { id, token } = parse(req);
  if (!id || !verifyPutBackToken(id, token, reportActionSecret())) return invalid();
  return page(
    200,
    "Put this listing back",
    `<p>The verify pass hid it because the venue's calendar seemed to show something else that night. Putting it back publishes it again and marks it checked by you, so the next pass leaves it alone.</p>
     <form method="post" action="/event-action?id=${encodeURIComponent(id)}&t=${encodeURIComponent(token)}">
       <button type="submit" style="${BTN}">Put it back</button>
     </form>
     <p style="font-size:12.5px;color:#9aa3b5;margin-top:18px;">Tapped this by mistake? Just close the page — nothing has happened yet.</p>`,
  );
}

export async function POST(req: Request): Promise<Response> {
  const { id, token } = parse(req);
  if (!id || !verifyPutBackToken(id, token, reportActionSecret())) return invalid();
  let outcome: PutBackOutcome;
  try {
    outcome = await putBackAutoHidden(id);
  } catch (err) {
    console.error("[event-action] failed:", err);
    return page(500, "Something went wrong", "<p>Nothing was changed. Please use Admin → Events.</p>");
  }
  if (outcome.kind === "unknown") return page(404, "Not found", "<p>That listing wasn't hidden by the verify pass.</p>");
  if (outcome.kind === "already") {
    return page(200, "Already decided", `<p>“${esc(outcome.title)}” is ${esc(outcome.status)} now. Nothing changed.</p>`);
  }
  // Rule 1: the decision is committed. A cache that will not clear must not
  // turn it into an error page.
  try {
    revalidateTag(EVENTS_TAG);
    revalidatePath("/", "layout");
    revalidatePath(`/event/${id}`);
  } catch (err) {
    console.warn("[event-action] revalidation failed; caches will expire on their own:", err);
  }
  return page(200, "Back on the site", `<p>“${esc(outcome.title)}” is live again.</p>`);
}

const BTN =
  "display:inline-block;padding:14px 22px;border-radius:10px;border:1px solid #c9a961;background:#c9a961;color:#0d1526;font-size:15px;cursor:pointer;";

function page(status: number, title: string, bodyHtml: string): Response {
  return new Response(
    `<!doctype html><html><head>${EMAIL_HEAD}<title>${esc(title)} — City Pulse MN</title></head>
<body style="margin:0;padding:32px 20px;background:#0d1526;font-family:Georgia,serif;color:#f2ecdd;">
<div style="max-width:520px;margin:0 auto;">
<h1 style="font-size:20px;color:#c9a961;margin:0 0 12px;">${esc(title)}</h1>
${bodyHtml}
<p style="margin-top:26px;font-size:12.5px;"><a href="/admin?status=hidden-soon" style="color:#c9a961;">Open Admin → hidden, starting soon</a></p>
</div></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}
