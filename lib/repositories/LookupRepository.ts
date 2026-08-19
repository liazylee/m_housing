import "server-only";

import { sqlite } from "../db";

// Minimal lookup reads for autocomplete / filter dropdowns. SQL only.

export function getStreetNames(county?: string): Array<{ selectKey: string; name: string; town: string }> {
  const rows = (county
    ? sqlite.prepare("select select_key, json_extract(data, '$.name') as name, town from streets where county = ?").all(county)
    : sqlite.prepare("select select_key, json_extract(data, '$.name') as name, town from streets").all()
  ) as Array<{ select_key: string; name: string | null; town: string }>;
  return rows.map((row) => ({ selectKey: row.select_key, name: row.name ?? "", town: row.town }));
}
