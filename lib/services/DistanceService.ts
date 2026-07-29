import "server-only";

import type { StreetDistancesResult, StreetPoiDistance, StreetProfile } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as DistanceRepository from "../repositories/DistanceRepository";
import * as PoiRepository from "../repositories/PoiRepository";
import { getPprForStreet } from "../repositories/PprRepository";
import { getStreetData, upsertStreet } from "../repositories/StreetRepository";
import { geocode, haversineMeters, osrmTable, walkEstimate, type GeocodeQuery, type GeoPoint } from "./GeoService";

export type ComputeOutcome =
  | { ok: true; result: StreetDistancesResult }
  | { ok: false; code: "street_not_found" | "geocode_failed" };

// Pure cache read — never calls external APIs, safe to fetch on every street
// selection in the UI.
export function getDistances(streetKey: string): StreetDistancesResult | null {
  ensureSeeded();
  const street = getStreetData(streetKey);
  if (!street) return null;
  return assemble(street);
}

// Geocodes the street on first use (Nominatim with PPR-address and
// town-centroid fallbacks, see geocodeStreet), then fills the cache with one
// OSRM table request covering every missing POI. OSRM failure degrades to
// straight-line + walk estimate rows marked "osrm_unreachable"; a hard
// geocode_failed now only happens when even the town anchor is unreachable
// (i.e. the geocoding service itself is down).
export async function computeDistances(
  streetKey: string,
  options: { force?: boolean; regeocode?: boolean } = {}
): Promise<ComputeOutcome> {
  ensureSeeded();
  let street = getStreetData(streetKey);
  if (!street) return { ok: false, code: "street_not_found" };

  if (options.regeocode || street.lat == null || street.lng == null) {
    const located = await geocodeStreet(street);
    if (!located) {
      upsertStreet({ ...street, geocodeFailedAt: new Date().toISOString() });
      return { ok: false, code: "geocode_failed" };
    }
    const coordsChanged = street.lat !== located.point.lat || street.lng !== located.point.lng;
    street = { ...street, lat: located.point.lat, lng: located.point.lng, geocodedAt: new Date().toISOString(), geocodeSource: located.source };
    delete street.geocodeFailedAt;
    upsertStreet(street);
    if (coordsChanged) DistanceRepository.deleteDistancesForStreet(streetKey);
  }

  const origin: GeoPoint = { lat: street.lat as number, lng: street.lng as number };
  const pois = PoiRepository.getPois();
  const cachedPoiIds = new Set(DistanceRepository.getDistancesForStreet(streetKey).map((row) => row.poiId));
  const targets = options.force ? pois : pois.filter((poi) => !cachedPoiIds.has(poi.id));

  if (targets.length) {
    const legs = await osrmTable(origin, targets.map((poi) => ({ lat: poi.lat, lng: poi.lng })));
    const computedAt = new Date().toISOString();
    targets.forEach((poi, index) => {
      const straightM = haversineMeters(origin, { lat: poi.lat, lng: poi.lng });
      const { walkM, walkMin } = walkEstimate(straightM);
      const leg = legs?.[index] ?? null;
      const row: StreetPoiDistance = {
        streetKey,
        poiId: poi.id,
        straightM,
        driveM: leg ? leg.distanceM : null,
        driveMin: leg ? Math.round(leg.durationS / 60) : null,
        walkM,
        walkMin,
        walkEstimated: true,
        computedAt,
        ...(leg ? {} : { error: "osrm_unreachable" as const })
      };
      DistanceRepository.upsertDistance(row);
    });
  }

  const fresh = getStreetData(streetKey);
  return { ok: true, result: assemble(fresh ?? street) };
}

function assemble(street: StreetProfile): StreetDistancesResult {
  const pois = PoiRepository.getPois();
  const cached = new Map(DistanceRepository.getDistancesForStreet(street.selectKey).map((row) => [row.poiId, row]));
  const items = pois.map((poi) => ({ poi, distance: cached.get(poi.id) ?? null }));
  return {
    streetKey: street.selectKey,
    geo: street.lat != null && street.lng != null ? { lat: street.lat, lng: street.lng } : null,
    // Coordinates can be cleared in the street form while the old source tag
    // survives on the record; never report a source without live coords.
    geocodeSource: street.lat != null && street.lng != null ? street.geocodeSource ?? null : null,
    geocodeFailedAt: street.geocodeFailedAt ?? null,
    items,
    complete: items.length > 0 && items.every((item) => item.distance !== null)
  };
}

type LocatedStreet = { point: GeoPoint; source: "nominatim" | "ppr" | "approximate" };

// Locates a street with progressively coarser fallbacks so distances can
// always be computed: street-name variants first (including a cleaned name
// when the catalog one carries non-address annotations), then addresses of
// PPR sales on the same street, finally the Athlone town centroid marked
// "approximate" so the UI can flag it and offer manual correction.
async function geocodeStreet(street: StreetProfile): Promise<LocatedStreet | null> {
  // CJK annotations in curated catalog names poison Nominatim's free-form
  // matching; also query with them stripped.
  const cleanName = street.name.replace(/[\u3000-\u9fff\uff00-\uffef]+/g, " ").replace(/\s+/g, " ").trim();
  // Prefer the county recorded by the PPR import; the region switch only
  // covers curated streets (west-bank Athlone is Co. Roscommon).
  const county = street.county
    ? `Co. ${street.county}`
    : street.region === "West Bank" || street.region === "Monksland" ? "Co. Roscommon" : "Co. Westmeath";

  // Imported profiles cover all of Westmeath/Roscommon, not just Athlone.
  // Only mention Athlone in queries, and only allow the town-centroid
  // fallback, when the street verifiably lies there (curated region, or an
  // Athlone/Monksland PPR address); a Mullingar street pinned to Athlone
  // would be confidently-wrong data.
  const pprComparables = getPprForStreet(street.selectKey, 10);
  const athloneArea = street.region !== "Other"
    || pprComparables.some((comparable) => /athlone|monksland/i.test(comparable.address));
  const base = athloneArea ? "Athlone, Ireland" : `${county}, Ireland`;

  const nameQueries: GeocodeQuery[] = [{ q: `${street.name}, ${base}` }];
  if (cleanName && cleanName !== street.name) nameQueries.push({ q: `${cleanName}, ${base}` });
  if (athloneArea) nameQueries.push({ q: `${cleanName || street.name}, Athlone, ${county}, Ireland` });

  // Plain "Athlone, Ireland" resolves to the town itself; county-qualified
  // forms can land on rural townlands kilometres away. No anchor outside the
  // Athlone area: a miss there stays an honest geocode_failed.
  const anchorQueries: GeocodeQuery[] = athloneArea ? [{ q: "Athlone, Ireland" }] : [];

  // A sold address pins the street even when Nominatim doesn't know its bare
  // name; skip addresses that only repeat queries already tried, and bare
  // town-level addresses that would re-find the town centroid yet get
  // labeled "ppr", hiding the imprecision the approximate flag exists for.
  const seen = new Set([...nameQueries, ...anchorQueries].map((query) => query.q.toLowerCase()));
  const pprQueries: GeocodeQuery[] = [];
  for (const comparable of pprComparables) {
    const address = comparable.address.trim();
    if (!address) continue;
    const detail = address.replace(/co\.?\s*(westmeath|roscommon)/gi, " ").replace(/ireland/gi, " ").replace(/[\s,]+/g, " ").trim();
    if (/^(athlone|monksland)$/i.test(detail)) continue;
    const q = /ireland|éire/i.test(address) ? address : `${address}, Ireland`;
    if (seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    pprQueries.push({ q });
    if (pprQueries.length >= 2) break;
  }

  const hit = await geocode([...nameQueries, ...pprQueries, ...anchorQueries]);
  if (!hit) return null;
  const source = hit.queryIndex < nameQueries.length
    ? "nominatim"
    : hit.queryIndex < nameQueries.length + pprQueries.length ? "ppr" : "approximate";
  return { point: { lat: hit.lat, lng: hit.lng }, source };
}
