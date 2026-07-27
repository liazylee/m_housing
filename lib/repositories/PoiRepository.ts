import "server-only";

import { sqlite } from "../db";
import type { Poi } from "../types";

// Persistence for shared points of interest. SQL only.

export function getPois(): Poi[] {
  const rows = sqlite.prepare("select data from pois").all() as Array<{ data: string }>;
  return rows
    .map((row) => JSON.parse(row.data) as Poi)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function getPoi(id: string): Poi | undefined {
  const row = sqlite.prepare("select data from pois where id = ?").get(id) as { data: string } | undefined;
  return row ? JSON.parse(row.data) as Poi : undefined;
}

export function upsertPoi(poi: Poi) {
  sqlite.prepare(`
    insert into pois (id, data)
    values (@id, @data)
    on conflict(id) do update set data = excluded.data
  `).run({ id: poi.id, data: JSON.stringify(poi) });
}

export function deletePoi(id: string) {
  sqlite.prepare("delete from pois where id = ?").run(id);
}
