import { visibleCollections } from "@/lib/collections";
import { chiDayKey } from "@/lib/clock";

/** A discoverable strip of curated collections for the homepage. Seasonal ones
 *  appear only in season, first in line. The homepage revalidates every 30
 *  minutes, so a season turns on within half an hour of midnight. */
export function CollectionsStrip() {
  const collections = visibleCollections(chiDayKey(new Date()));
  return (
    <section className="collstrip">
      <div className="collstrip-head">
        <span className="collstrip-title">Browse by collection</span>
        <a className="collstrip-all" href="/collections">
          See all →
        </a>
      </div>
      <div className="collstrip-row">
        {collections.map((c) => (
          <a key={c.slug} className="collstrip-pill" href={`/collections/${c.slug}`}>
            {c.title}
          </a>
        ))}
      </div>
    </section>
  );
}
