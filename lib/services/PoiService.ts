import "server-only";

import { randomUUID } from "node:crypto";
import type { Poi } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import * as PoiRepository from "../repositories/PoiRepository";
import { deleteDistancesForPoi } from "../repositories/DistanceRepository";
import { geocode, type GeocodeQuery } from "./GeoService";

export type PoiResult =
  | { ok: true; poi: Poi }
  | { ok: false; code: "invalid" | "geocode_failed" | "not_found" };

export function getPois(userId: string): Poi[] {
  ensureSeeded();
  return PoiRepository.getPois(userId);
}

// With explicit coordinates the POI is stored as-is (source "manual");
// otherwise the address is geocoded server-side at creation time.
export async function createPoi(input: { label?: unknown; address?: unknown; lat?: unknown; lng?: unknown }, userId: string): Promise<PoiResult> {
  ensureSeeded();
  const label = typeof input.label === "string" ? input.label.trim() : "";
  const address = typeof input.address === "string" ? input.address.trim() : "";
  const lat = typeof input.lat === "number" && Number.isFinite(input.lat) ? input.lat : null;
  const lng = typeof input.lng === "number" && Number.isFinite(input.lng) ? input.lng : null;
  if (!label || (!address && lat == null)) return { ok: false, code: "invalid" };

  let point: { lat: number; lng: number };
  let source: Poi["source"];
  if (lat != null && lng != null) {
    point = { lat, lng };
    source = "manual";
  } else {
    const queries: GeocodeQuery[] = [{ q: address }];
    if (!/ireland|éire/i.test(address)) queries.push({ q: `${address}, Ireland` });
    const resolved = await geocode(queries);
    if (!resolved) return { ok: false, code: "geocode_failed" };
    point = resolved;
    source = "geocoded";
  }

  const poi: Poi = {
    id: `poi-${randomUUID().slice(0, 8)}`,
    userId,
    label,
    address,
    lat: point.lat,
    lng: point.lng,
    source,
    createdAt: new Date().toISOString()
  };
  PoiRepository.upsertPoi(poi);
  return { ok: true, poi };
}

export function updatePoi(id: string, input: { label?: unknown; address?: unknown; lat?: unknown; lng?: unknown }, userId: string): PoiResult {
  ensureSeeded();
  const existing = PoiRepository.getPoi(id);
  if (!existing || existing.userId !== userId) return { ok: false, code: "not_found" };
  const next: Poi = {
    ...existing,
    label: typeof input.label === "string" && input.label.trim() ? input.label.trim() : existing.label,
    address: typeof input.address === "string" ? input.address.trim() : existing.address
  };
  const lat = typeof input.lat === "number" && Number.isFinite(input.lat) ? input.lat : null;
  const lng = typeof input.lng === "number" && Number.isFinite(input.lng) ? input.lng : null;
  if (lat != null && lng != null && (lat !== existing.lat || lng !== existing.lng)) {
    next.lat = lat;
    next.lng = lng;
    next.source = "manual";
    // Cached distances were measured against the old coordinates.
    deleteDistancesForPoi(id);
  }
  PoiRepository.upsertPoi(next);
  return { ok: true, poi: next };
}

export function deletePoi(id: string, userId: string): boolean {
  ensureSeeded();
  const existing = PoiRepository.getPoi(id);
  if (!existing || existing.userId !== userId) return false;
  PoiRepository.deletePoi(id);
  deleteDistancesForPoi(id);
  return true;
}
