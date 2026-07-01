import "server-only";

import { sqlite } from "../db";

// Minimal lookup reads for autocomplete / filter dropdowns. SQL only.

export function getRegions(): string[] {
  const rows = sqlite.prepare("select distinct region from streets order by region").all() as Array<{ region: string }>;
  return rows.map((row) => row.region);
}
