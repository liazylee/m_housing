import "server-only";

import { sqlite } from "../db";

// Minimal lookup reads for autocomplete / filter dropdowns. SQL only.

export function getRegions(): string[] {
  const rows = sqlite.prepare("select distinct region from streets order by region").all() as Array<{ region: string }>;
  return rows.map((row) => row.region);
}

export function getStreetNames(): Array<{ selectKey: string; name: string }> {
  const rows = sqlite.prepare(
    "select select_key, json_extract(data, '$.name') as name from streets"
  ).all() as Array<{ select_key: string; name: string | null }>;
  return rows.map((row) => ({ selectKey: row.select_key, name: row.name ?? "" }));
}
