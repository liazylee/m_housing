import "server-only";

// The only file that talks to external geo APIs. Nominatim usage policy:
// max 1 req/s, identifying User-Agent, no bulk geocoding — respected here by
// geocoding one street/POI at a time on explicit user action, sleeping between
// fallback attempts and caching results indefinitely.

const USER_AGENT = "HomeCompass/1.0 (contact: software@idasoltd.com)";
const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";
const OSRM_BASE = process.env.OSRM_BASE_URL ?? "https://router.project-osrm.org";
const FETCH_TIMEOUT_MS = 8000;
const NOMINATIM_GAP_MS = 1100;

// Bias free-form searches towards Ireland while still allowing nationwide POIs.
const IRELAND_VIEWBOX = "-10.7,55.5,-5.3,51.2";
// Accept-window for Ireland. countrycodes=ie does most of the filtering; this
// guards against malformed or unexpected coordinates from the provider.
const IRELAND_BOUNDS = { latMin: 51.2, latMax: 55.5, lngMin: -10.7, lngMax: -5.3 };

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GeocodeQuery {
  q: string;
  bounded?: boolean;
  // Place-level lookup (town/area anchor fallbacks): accept only settlement
  // results. Without this, Nominatim can rank an administrative relic first —
  // "Athlone, Co. Roscommon" returns "Athlone Poor Law Union 1885", whose
  // centroid sits ~8 km from the town.
  settlement?: boolean;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function inIrelandBounds(point: GeoPoint): boolean {
  return point.lat >= IRELAND_BOUNDS.latMin && point.lat <= IRELAND_BOUNDS.latMax
    && point.lng >= IRELAND_BOUNDS.lngMin && point.lng <= IRELAND_BOUNDS.lngMax;
}

// A usable settlement anchor: any place-class point (town, village, suburb,
// hamlet, locality…) or a small administrative boundary — Irish electoral
// divisions are place_rank >= 19 and roughly area-sized. Larger units
// (municipal districts, counties; their addresstype can even be "city") and
// historic relics (poor law unions) have centroids kilometres from the town,
// as do road features like motorway junctions.
function isSettlement(result: { category?: string; type?: string; place_rank?: number }): boolean {
  if (result.category === "place") return true;
  return result.category === "boundary" && result.type === "administrative" && (result.place_rank ?? 0) >= 19;
}

// The matched point plus which query in the fallback chain produced it, so
// callers can attribute a source (exact name vs. coarser fallback) to the hit.
export interface GeocodeHit extends GeoPoint {
  queryIndex: number;
}

// Tries each query in order (1 req/s pacing) and returns the first result
// inside the Ireland accept-window, or null when every attempt misses.
export async function geocode(queries: GeocodeQuery[]): Promise<GeocodeHit | null> {
  for (let index = 0; index < queries.length; index += 1) {
    if (index > 0) await sleep(NOMINATIM_GAP_MS);
    const query = queries[index];
    const params = new URLSearchParams({
      q: query.q,
      // A few candidates per query: the right match may rank below an
      // out-of-bounds namesake that limit=1 would have locked us onto.
      // Settlement lookups get a little more room — the place node can rank
      // below several administrative boundaries the filter rejects.
      format: "jsonv2",
      limit: query.settlement ? "5" : "3",
      countrycodes: "ie",
      viewbox: IRELAND_VIEWBOX,
      bounded: query.bounded ? "1" : "0"
    });
    try {
      const response = await fetch(`${NOMINATIM_BASE}/search?${params}`, {
        headers: { "User-Agent": USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      if (!response.ok) continue;
      const results = await response.json() as Array<{ lat: string; lon: string; category?: string; type?: string; place_rank?: number }>;
      for (const result of results) {
        if (query.settlement && !isSettlement(result)) continue;
        const point = { lat: Number(result.lat), lng: Number(result.lon) };
        if (Number.isFinite(point.lat) && Number.isFinite(point.lng) && inIrelandBounds(point)) {
          return { ...point, queryIndex: index };
        }
      }
    } catch {
      // Timeout/network failure on one attempt: fall through to the next.
    }
  }
  return null;
}

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusM = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * earthRadiusM * Math.asin(Math.sqrt(h)));
}

// Walking estimate: straight-line x1.3 detour factor at 5 km/h. The public
// OSRM demo only hosts the driving profile, so walking is never routed.
export function walkEstimate(straightM: number): { walkM: number; walkMin: number } {
  const walkM = Math.round(straightM * 1.3);
  return { walkM, walkMin: Math.round(walkM / 83.3) };
}

export type OsrmLeg = { distanceM: number; durationS: number } | null;

// One table request covers the street -> every POI. Returns null when the
// routing service is unreachable (callers degrade to straight-line only).
export async function osrmTable(source: GeoPoint, destinations: GeoPoint[]): Promise<OsrmLeg[] | null> {
  if (!destinations.length) return [];
  const coords = [source, ...destinations].map((p) => `${p.lng},${p.lat}`).join(";");
  try {
    const response = await fetch(
      `${OSRM_BASE}/table/v1/driving/${coords}?sources=0&annotations=duration,distance`,
      { headers: { "User-Agent": USER_AGENT }, cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
    );
    if (!response.ok) return null;
    const body = await response.json() as {
      code?: string;
      durations?: Array<Array<number | null>>;
      distances?: Array<Array<number | null>>;
    };
    if (body.code !== "Ok" || !body.durations?.[0] || !body.distances?.[0]) return null;
    return destinations.map((_, index) => {
      const durationS = body.durations?.[0]?.[index + 1];
      const distanceM = body.distances?.[0]?.[index + 1];
      if (durationS == null || distanceM == null) return null;
      return { distanceM: Math.round(distanceM), durationS: Math.round(durationS) };
    });
  } catch {
    return null;
  }
}
