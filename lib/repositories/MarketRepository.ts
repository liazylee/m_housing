import "server-only";

import { getMeta, setMeta, sqlite } from "../db";
import type { CsoMeta, MarketSeriesPoint } from "../types";

// Persistence for the cached CSO extract: bulk series rows in cso_series
// plus a small meta record (updatedAt + area labels).

const csoMetaKey = "csoMeta";

export type CsoSeriesRow = { series: string; area: string; month: string; value: number | null };

export function getCsoMeta(): CsoMeta | null {
  return getMeta<CsoMeta>(csoMetaKey) ?? null;
}

export function replaceCsoData(meta: CsoMeta, rows: CsoSeriesRow[]) {
  const insert = sqlite.prepare(
    "insert into cso_series (series, area, month, value) values (@series, @area, @month, @value)"
  );
  sqlite.transaction(() => {
    sqlite.prepare("delete from cso_series").run();
    for (const row of rows) insert.run(row);
    setMeta(csoMetaKey, meta);
    // Remove the pre-area-support cache blob if it is still around.
    sqlite.prepare("delete from meta where key = 'marketData'").run();
  })();
}

export function hasSeries(series: string): boolean {
  return Boolean(sqlite.prepare("select 1 from cso_series where series = ? limit 1").get(series));
}

export function getSeriesPoints(series: string, area: string): MarketSeriesPoint[] {
  const rows = sqlite.prepare(
    "select month, value from cso_series where series = ? and area = ? order by month"
  ).all(series, area) as Array<{ month: string; value: number | null }>;
  return rows.map((row) => ({ month: row.month, value: row.value }));
}
