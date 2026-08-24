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
export function getDistances(streetKey: string, userId: string): StreetDistancesResult | null {
  ensureSeeded();
  const street = getStreetData(streetKey);
  if (!street) return null;
  return assemble(street, userId);
}

// Geocodes the street on first use (Nominatim with PPR-address and
// town-centroid fallbacks, see geocodeStreet), then fills the cache with one
// OSRM table request covering every missing POI. OSRM failure degrades to
// straight-line + walk estimate rows marked "osrm_unreachable"; a hard
// geocode_failed now only happens when even the town anchor is unreachable
// (i.e. the geocoding service itself is down).
// The street geocode is shared; the POI legs are the calling user's own POIs
// (cache rows are keyed by poi id, so users never see each other's places).
export async function computeDistances(
  streetKey: string,
  userId: string,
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
    // Bump updatedAt too: an editor holding the pre-geocode copy must get a
    // stale (409) on save instead of silently wiping the new coordinates.
    const now = new Date().toISOString();
    street = { ...street, lat: located.point.lat, lng: located.point.lng, geocodedAt: now, geocodeSource: located.source, updatedAt: now };
    delete street.geocodeFailedAt;
    upsertStreet(street);
    if (coordsChanged) DistanceRepository.deleteDistancesForStreet(streetKey);
  }

  const origin: GeoPoint = { lat: street.lat as number, lng: street.lng as number };
  const pois = PoiRepository.getPois(userId);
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
  return { ok: true, result: assemble(fresh ?? street, userId) };
}

function assemble(street: StreetProfile, userId: string): StreetDistancesResult {
  const pois = PoiRepository.getPois(userId);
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
// usually be computed: street-name variants qualified by town and county
// first (including a cleaned name when the catalog one carries non-address
// annotations), then addresses of PPR sales on the same street, finally the
// street's own town centroid marked "approximate" so the UI can flag it and
// offer manual correction. A street with no known town has no anchor: a miss
// there stays an honest geocode_failed rather than a confidently-wrong pin.
async function geocodeStreet(street: StreetProfile): Promise<LocatedStreet | null> {
  // CJK annotations in curated catalog names poison Nominatim's free-form
  // matching; also query with them stripped.
  const cleanName = street.name.replace(/[\u3000-\u9fff\uff00-\uffef]+/g, " ").replace(/\s+/g, " ").trim();
  const county = street.county ? `Co. ${street.county}` : "";
  const town = (street.town ?? "").trim();
  const area = (street.area ?? "").trim();
  const place = [town, county, "Ireland"].filter(Boolean).join(", ");

  // At most three name variants (each query costs ~1.1s of Nominatim
  // rate-limit wait): plain, CJK-cleaned, then either the estate/sub-area
  // qualified form ("The Green, Lakepoint Park, Mullingar") or, without an
  // area, the county-only form for streets OSM files under a townland.
  const nameCandidates: GeocodeQuery[] = [{ q: `${street.name}, ${place}` }];
  if (cleanName && cleanName !== street.name) nameCandidates.push({ q: `${cleanName}, ${place}` });
  if (area && area !== town) nameCandidates.push({ q: `${cleanName || street.name}, ${area}, ${place}` });
  else if (county && town) nameCandidates.push({ q: `${cleanName || street.name}, ${county}, Ireland` });
  const nameQueries = nameCandidates.slice(0, 3);

  // Anchor fallbacks (settlement-filtered, see GeoService.isSettlement): the
  // estate/sub-area first (closest to the street when OSM knows it), then the
  // county-qualified town, then the bare town — a town straddling two
  // counties only resolves without the qualifier ("Athlone, Co. Roscommon"
  // has no settlement result; "Athlone, Ireland" is the town). No anchor
  // without a town: a bare county would land kilometres away.
  const anchorQueries: GeocodeQuery[] = [];
  if (town) {
    if (area && area !== town) anchorQueries.push({ q: `${area}, ${town}, Ireland`, settlement: true });
    anchorQueries.push({ q: place, settlement: true });
    if (county) anchorQueries.push({ q: `${town}, Ireland`, settlement: true });
  }

  // A sold address pins the street even when Nominatim doesn't know its bare
  // name; skip addresses that only repeat queries already tried, and bare
  // town-level addresses that would re-find the town centroid yet get
  // labeled "ppr", hiding the imprecision the approximate flag exists for.
  const pprComparables = getPprForStreet(street.selectKey, 10);
  const seen = new Set([...nameQueries, ...anchorQueries].map((query) => query.q.toLowerCase()));
  const pprQueries: GeocodeQuery[] = [];
  const townPattern = town ? new RegExp(`^${town.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") : null;
  for (const comparable of pprComparables) {
    const address = comparable.address.trim();
    if (!address) continue;
    const detail = address
      .replace(/\b(co\.?|county)\s+[a-z]+/gi, " ")
      .replace(street.county ? new RegExp(`\\b${street.county}\\b`, "gi") : /(?!)/, " ")
      .replace(/ireland/gi, " ")
      .replace(/[\s,]+/g, " ")
      .trim();
    if (townPattern && townPattern.test(detail)) continue;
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
