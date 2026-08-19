import "server-only";

import { sqlite } from "../db";
import type { Poi } from "../types";

// Persistence for per-user points of interest. SQL only.

function parseRow(row: { data: string; user_id: string }): Poi {
  const poi = JSON.parse(row.data) as Poi;
  poi.userId = row.user_id;
  return poi;
}

export function getPois(userId: string): Poi[] {
  const rows = sqlite.prepare("select data, user_id from pois where user_id = ?").all(userId) as Array<{ data: string; user_id: string }>;
  return rows
    .map(parseRow)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function getPoi(id: string): Poi | undefined {
  const row = sqlite.prepare("select data, user_id from pois where id = ?").get(id) as { data: string; user_id: string } | undefined;
  return row ? parseRow(row) : undefined;
}

export function upsertPoi(poi: Poi) {
  sqlite.prepare(`
    insert into pois (id, user_id, data)
    values (@id, @userId, @data)
    on conflict(id) do update set user_id = excluded.user_id, data = excluded.data
  `).run({ id: poi.id, userId: poi.userId ?? "", data: JSON.stringify(poi) });
}

export function deletePoi(id: string) {
  sqlite.prepare("delete from pois where id = ?").run(id);
}

export function getOwnerUserId(): string | undefined {
  const row = sqlite.prepare("select id from users where role = 'owner'").get() as { id: string } | undefined;
  return row?.id;
}
