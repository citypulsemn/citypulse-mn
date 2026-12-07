import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { ViewToggleLinks } from "@/components/ViewToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { SubscribeBand } from "@/components/SubscribeBand";
import { SUBSCRIBE_HOOKS } from "@/lib/editorial";
import { EventDayCard } from "@/components/EventDayCard";
import { FeedSubscribe } from "@/components/FeedSubscribe";
import { getEvents } from "@/lib/events";
import { selectWeekend, weekendDays, weekendLabel } from "@/lib/weekend";
import { SITE_URL } from "@/lib/seo/site";
import { jsonLdSafe } from "@/lib/seo/event-jsonld";

export const revalidate = 1800; // 30 min — weekend membership is day-granular; admin edits bust it (lib/admin-actions).

// EVERGREEN by design: the title and URL never carry dates — this page IS
// "things to do this weekend" forever; only the content rolls with the clock.
const TITLE = "Things to Do in the Twin Cities This Weekend | City Pulse MN";
const TAGLINE =
  "What's actually worth leaving the house for in Minneapolis & St. Paul this weekend — concerts, festivals, food, and family picks, updated all week.";

export const metadata: Metadata = {
  title: TITLE,
  description: TAGLINE,
  alternates: { canonical: "/this-weekend" },
  openGraph: { title: TITLE, description: TAGLINE, url: "/this-weekend", type: "website", siteName: "City Pulse MN" },
  twitter: { card: "summary_large_image", title: TITLE, description: TAGLINE },
};

/**
 * /this-weekend (roadmap 6.3) — one permanent URL, the Instagram bio link,
 * the highest-intent search in local events. Day-grouped: "Happening all
 * weekend" (ongoing runs) on top, then Friday / Saturday / Sunday sections
 * that fall away as the weekend progresses (lib/weekend.ts is the clock).
 */
export default async function ThisWeekendPage() {
  const events = await getEvents();
  const now = new Date();
  const sections = selectWeekend(events, now);
  const days = weekendDays(now);
  const total = sections.reduce((n, s) => n + s.events.length, 0);

  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Things to do in the Twin Cities this weekend",
    // The DAY sections first, then the runs. This flattened in render order,
    // and "Happening all weekend" renders first by design — so once that
    // section reached 20 rows the slice below consumed the whole budget and
    // the structured data for "Things to do this weekend" carried NOT ONE
    // Friday, Saturday or Sunday event. Measured 9 Nov 2026: 101 rows, 23 of
    // them runs, and 0 day events in the ItemList on every weekend tested.
    //
    // Only the ADVERTISED 20 are reordered; the page still renders the runs
    // first, which is the deliberate layout. Every row here has a card on the
    // page, so this is a choice of which 20 to surface, not a claim about
    // something the reader cannot reach (the lesson from the collections
    // ItemList on 5 Nov).
    itemListElement: [
      ...sections.filter((s) => s.key !== "ongoing").flatMap((s) => s.events),
      ...sections.filter((s) => s.key === "ongoing").flatMap((s) => s.events),
    ]
      .slice(0, 20)
      .map((e, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: e.title,
        url: `${SITE_URL}/event/${e.id}`,
      })),
  };

  return (
    <>
      <TopBar actions={<ViewToggleLinks range="weekend" selfHref="/this-weekend" />} />

      <main className="wrap page">
        {total > 0 && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: jsonLdSafe(itemList) }}
          />
        )}

        <div className="dayhdr">
          <div className="dayhdr-eyebrow">Twin Cities · {weekendLabel(days)}</div>
          <h1 className="dayhdr-title">This Weekend&rsquo;s Best</h1>
          <div className="dayhdr-count">
            {total === 0
              ? TAGLINE
              : `${total} event${total > 1 ? "s" : ""} worth leaving the house for`}
          </div>
          <FeedSubscribe slug="this-weekend" source="weekend" />
        </div>

        {/* A4 — the /this-week opening. The band renders after the first
            section only when there are events, so the link does too. */}
        {total > 0 && (
          <p className="page-intro">
            {SUBSCRIBE_HOOKS.weekend.lead}{" "}
            <a className="page-intro-cta" href="#subscribe-band-title">
              {SUBSCRIBE_HOOKS.weekend.cta}
            </a>
          </p>
        )}

        {total === 0 ? (
          <div className="day-empty">
            The weekend list is refilling — the weekly sweep lands every Monday.{" "}
            <a href="/">Browse the full calendar →</a>
          </div>
        ) : (
          sections.map((s, i) => (
            <div key={s.key}>
              <section className="wknd-section">
                <h2 className="wknd-day">{s.heading}</h2>
                <div className="day-list">
                  {s.events.map((e) => (
                    <EventDayCard key={e.id} event={e} />
                  ))}
                </div>
              </section>
              {i === 0 && (
                <SubscribeBand
                  source="this-weekend"
                  heading="The weekend, sorted — every Thursday"
                  sub="One email Thursday morning with the weekend's best concerts, games, and outings, hand-picked so you're not scrambling Friday night. Free, unsubscribe anytime."
                />
              )}
            </div>
          ))
        )}

        {/* The band only renders when the weekend has events. */}
        <SiteFooter source="this-weekend" subscribe={total === 0} />
      </main>
    </>
  );
}
