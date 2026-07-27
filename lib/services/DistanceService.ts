import "server-only";

import type { StreetDistancesResult, StreetPoiDistance, StreetProfile } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as DistanceRepository from "../repositories/DistanceRepository";
import * as PoiRepository from "../repositories/PoiRepository";
import { getStreetData, upsertStreet } from "../repositories/StreetRepository";
import { geocode, haversineMeters, osrmTable, walkEstimate, type GeoPoint } from "./GeoService";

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

// Geocodes the street on first use (Nominatim), then fills the cache with one
// OSRM table request covering every missing POI. OSRM failure degrades to
// straight-line + walk estimate rows marked "osrm_unreachable"; only a
// geocoding miss is a hard error.
export async function computeDistances(
  streetKey: string,
  options: { force?: boolean; regeocode?: boolean } = {}
): Promise<ComputeOutcome> {
  ensureSeeded();
  let street = getStreetData(streetKey);
  if (!street) return { ok: false, code: "street_not_found" };

  if (options.regeocode || street.lat == null || street.lng == null) {
    const point = await geocodeStreet(street);
    if (!point) {
      upsertStreet({ ...street, geocodeFailedAt: new Date().toISOString() });
      return { ok: false, code: "geocode_failed" };
    }
    const coordsChanged = street.lat !== point.lat || street.lng !== point.lng;
    street = { ...street, lat: point.lat, lng: point.lng, geocodedAt: new Date().toISOString(), geocodeSource: "nominatim" };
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
    geocodeFailedAt: street.geocodeFailedAt ?? null,
    items,
    complete: items.length > 0 && items.every((item) => item.distance !== null)
  };
}

function geocodeStreet(street: StreetProfile) {
  // Never hardcode a single county: west-bank Athlone (Monksland) is
  // Co. Roscommon, the east bank is Co. Westmeath.
  const county = street.region === "West Bank" || street.region === "Monksland" ? "Co. Roscommon" : "Co. Westmeath";
  return geocode([
    { q: `${street.name}, Athlone, Ireland` },
    { q: `${street.name}, Athlone, Ireland`, bounded: true },
    { q: `${street.name}, Athlone, ${county}, Ireland` }
  ]);
}
