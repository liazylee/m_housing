import "server-only";

import { sqlite } from "../db";
import type { StreetPoiDistance } from "../types";

// Persistence for the street->POI distance cache. SQL only.

export function getDistancesForStreet(streetKey: string): StreetPoiDistance[] {
  const rows = sqlite.prepare("select data from street_distances where street_key = ?").all(streetKey) as Array<{ data: string }>;
  return rows.map((row) => JSON.parse(row.data) as StreetPoiDistance);
}

export function upsertDistance(distance: StreetPoiDistance) {
  sqlite.prepare(`
    insert into street_distances (street_key, poi_id, computed_at, data)
    values (@streetKey, @poiId, @computedAt, @data)
    on conflict(street_key, poi_id) do update set
      computed_at = excluded.computed_at,
      data = excluded.data
  `).run({
    streetKey: distance.streetKey,
    poiId: distance.poiId,
    computedAt: distance.computedAt,
    data: JSON.stringify(distance)
  });
}

export function deleteDistancesForStreet(streetKey: string) {
  sqlite.prepare("delete from street_distances where street_key = ?").run(streetKey);
}

export function deleteDistancesForPoi(poiId: string) {
  sqlite.prepare("delete from street_distances where poi_id = ?").run(poiId);
}

export function deleteAllDistances() {
  sqlite.prepare("delete from street_distances").run();
}
