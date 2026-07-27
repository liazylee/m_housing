import "server-only";

// The only file that talks to external geo APIs. Nominatim usage policy:
// max 1 req/s, identifying User-Agent, no bulk geocoding — respected here by
// geocoding one street/POI at a time on explicit user action, sleeping between
// fallback attempts and caching results indefinitely.

const USER_AGENT = "AthloneHomeAssistant/1.0 (contact: software@idasoltd.com)";
const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";
const OSRM_BASE = process.env.OSRM_BASE_URL ?? "https://router.project-osrm.org";
const FETCH_TIMEOUT_MS = 8000;
const NOMINATIM_GAP_MS = 1100;

// Bias free-form searches towards Athlone (west/east bank both included).
const ATHLONE_VIEWBOX = "-8.05,53.48,-7.85,53.36";
// Accept-window around the town; rejects same-named streets elsewhere in
// Ireland (e.g. Dublin) that slip past the viewbox bias.
const ATHLONE_BOUNDS = { latMin: 53.3, latMax: 53.55, lngMin: -8.1, lngMax: -7.75 };

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GeocodeQuery {
  q: string;
  bounded?: boolean;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function inAthloneBounds(point: GeoPoint): boolean {
  return point.lat >= ATHLONE_BOUNDS.latMin && point.lat <= ATHLONE_BOUNDS.latMax
    && point.lng >= ATHLONE_BOUNDS.lngMin && point.lng <= ATHLONE_BOUNDS.lngMax;
}

// Tries each query in order (1 req/s pacing) and returns the first result
// inside the Athlone accept-window, or null when every attempt misses.
export async function geocode(queries: GeocodeQuery[]): Promise<GeoPoint | null> {
  for (let index = 0; index < queries.length; index += 1) {
    if (index > 0) await sleep(NOMINATIM_GAP_MS);
    const query = queries[index];
    const params = new URLSearchParams({
      q: query.q,
      format: "jsonv2",
      limit: "1",
      countrycodes: "ie",
      viewbox: ATHLONE_VIEWBOX,
      bounded: query.bounded ? "1" : "0"
    });
    try {
      const response = await fetch(`${NOMINATIM_BASE}/search?${params}`, {
        headers: { "User-Agent": USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      if (!response.ok) continue;
      const results = await response.json() as Array<{ lat: string; lon: string }>;
      if (!results.length) continue;
      const point = { lat: Number(results[0].lat), lng: Number(results[0].lon) };
      if (Number.isFinite(point.lat) && Number.isFinite(point.lng) && inAthloneBounds(point)) {
        return point;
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
