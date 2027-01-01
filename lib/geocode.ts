/**
 * Server-side geocoding via the Mapbox Geocoding API.
 * Uses a server token if provided (recommended), else falls back to the
 * public map token. Never call this from the browser.
 */
import { envValue } from "./env";

const TOKEN =
  envValue("MAPBOX_GEOCODING_TOKEN", "NEXT_PUBLIC_MAPBOX_TOKEN");

// Bias results toward downtown Minneapolis.
const PROXIMITY = "-93.2650,44.9778";

export interface GeoResult {
  lat: number;
  lng: number;
}

export interface GeoFeature {
  center?: [number, number];
  place_type?: string[];
  relevance?: number;
  /** The house number, on a numbered street address. */
  address?: string;
}

/**
 * Did Mapbox find THIS address, or only somewhere near it? It does not fail on a
 * bad one: nonsense with "MN" on the end answers with the middle of Minnesota at
 * relevance 1, and a wrong house number with the middle of the street.
 */
export function isExactAddress(f: GeoFeature): boolean {
  return f.place_type?.[0] === "address" && Boolean(f.address) && (f.relevance ?? 0) >= 0.9;
}

export async function geocode(
  address: string,
  city = "",
  state = "MN",
  exact = false,
): Promise<GeoResult | null> {
  if (!TOKEN) return null;
  // A blank address must not become a query for the city. "Minneapolis, MN" gets a
  // confident answer, and roomPin stores it as that room's pin for good. The old
  // guard tested the joined query, which always holds the state, so it never fired.
  if (!address.trim()) return null;
  const query = [address, city, state].filter(Boolean).join(", ");

  const url =
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json` +
    `?access_token=${TOKEN}&country=US&limit=1&proximity=${PROXIMITY}`;

  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      features?: GeoFeature[];
    };
    const hit = data.features?.[0];
    const center = hit?.center;
    if (!center || (exact && !isExactAddress(hit))) return null;
    const [lng, lat] = center;
    return { lat, lng };
  } catch {
    return null;
  }
}
