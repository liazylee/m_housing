import "server-only";

import type { CsoAreaOption, MarketSnapshot } from "../types";
import { ensureSeeded } from "../repositories/bootstrap";
import { getCsoMeta, getSeriesPoints, hasSeries, replaceCsoData, type CsoSeriesRow } from "../repositories/MarketRepository";
import { tryRunExclusive } from "../refreshLock";
import { RPPI_HOUSE_REGIONS } from "../rppi";

// CSO publishes monthly; one external fetch per day serves every user.
const CSO_REFRESH_TTL_MS = 24 * 3600_000;

// CSO PxStat integration: fetch two official tables, cache EVERY Eircode
// area's median series plus every RPPI region, all in SQLite. Refresh is
// user-triggered only — the app stays fully usable offline with the cache.

const csoBase = "https://ws.cso.ie/public/api.restful/PxStat.Data.Cube_API.ReadDataset";
// HPM09: Residential Property Price Index by region (deflator source).
const hpm09Url = `${csoBase}/HPM09/JSON-stat/2.0/en`;
// HPM08: rolling 12-month mean/median sale price by Eircode routing key.
const hpm08Url = `${csoBase}/HPM08/JSON-stat/2.0/en`;

// "-" = the HPM08 all-Ireland aggregate; users pick their own routing-key
// area in Settings (BuyerSetting.csoArea).
export const defaultCsoArea = "-";

// HPM08 dimension codes: dwelling status x buyer type combos per series.
// Buyer types: 02 = first-time buyer occupier, 03 = former owner-occupier (mover).
const medianSeriesSpecs = [
  { series: "median_all", dwellingStatus: "-", buyerType: "-" },
  { series: "median_ftb", dwellingStatus: "-", buyerType: "02" },
  { series: "median_mover", dwellingStatus: "-", buyerType: "03" },
  { series: "median_new", dwellingStatus: "01", buyerType: "-" },
  { series: "median_existing", dwellingStatus: "02", buyerType: "-" }
] as const;

type JsonStat = {
  id: string[];
  size: number[];
  dimension: Record<string, { category: { index: string[] | Record<string, number>; label: Record<string, string> } }>;
  value: Array<number | null>;
};

function categoryCodes(dataset: JsonStat, dimension: string): string[] {
  const index = dataset.dimension[dimension].category.index;
  return Array.isArray(index)
    ? index
    : Object.entries(index).sort((a, b) => a[1] - b[1]).map(([code]) => code);
}

function categoryPosition(dataset: JsonStat, dimension: string, code: string): number {
  const position = categoryCodes(dataset, dimension).indexOf(code);
  if (position < 0) throw new Error(`CSO dataset is missing code ${code} in dimension ${dimension}`);
  return position;
}

function valueAt(dataset: JsonStat, coordinates: Record<string, number>): number | null {
  let flatIndex = 0;
  dataset.id.forEach((dimension, n) => {
    flatIndex = flatIndex * dataset.size[n] + coordinates[dimension];
  });
  return dataset.value[flatIndex] ?? null;
}

// "202605" -> "2026-05"
function formatMonth(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 6)}`;
}

async function fetchJsonStat(url: string): Promise<JsonStat> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`CSO request failed: ${response.status}`);
  return response.json() as Promise<JsonStat>;
}

export function getMarketSnapshot(area?: string): MarketSnapshot {
  ensureSeeded();
  const meta = getCsoMeta();
  const selected = area || defaultCsoArea;
  if (!meta) {
    return {
      updatedAt: null,
      area: selected,
      areas: [],
      median: [],
      medianFtb: [],
      medianMover: [],
      medianNew: [],
      medianExisting: [],
      rppiHouses: {}
    };
  }
  const valid = meta.areas.some((option) => option.code === selected) ? selected : defaultCsoArea;
  return {
    updatedAt: meta.updatedAt,
    area: valid,
    areas: meta.areas,
    median: getSeriesPoints("median_all", valid),
    medianFtb: getSeriesPoints("median_ftb", valid),
    medianMover: getSeriesPoints("median_mover", valid),
    medianNew: getSeriesPoints("median_new", valid),
    medianExisting: getSeriesPoints("median_existing", valid),
    rppiHouses: Object.fromEntries(Object.keys(RPPI_HOUSE_REGIONS).map((code) => [code, getSeriesPoints("rppi", code)]))
  };
}

export type CsoRefreshResult = {
  status: "refreshed" | "fresh" | "inProgress";
  snapshot: MarketSnapshot;
};

// TTL + lock wrapper: N users clicking refresh cost at most one CSO fetch per
// TTL window; a second concurrent click gets "inProgress" instead of racing
// the wholesale cso_series rewrite. `force` bypasses the TTL, never the lock.
export async function refreshMarketDataThrottled(area?: string, force = false): Promise<CsoRefreshResult> {
  ensureSeeded();
  if (!force) {
    const meta = getCsoMeta();
    // A cache written before the mover series existed is treated as stale so
    // the next user-triggered refresh backfills it despite the TTL.
    if (meta && Date.now() - Date.parse(meta.updatedAt) < CSO_REFRESH_TTL_MS && hasSeries("median_mover")) {
      return { status: "fresh", snapshot: getMarketSnapshot(area) };
    }
  }
  const running = tryRunExclusive("cso", () => refreshMarketData(area));
  if (!running) return { status: "inProgress", snapshot: getMarketSnapshot(area) };
  return { status: "refreshed", snapshot: await running };
}

export async function refreshMarketData(area?: string): Promise<MarketSnapshot> {
  ensureSeeded();
  const [hpm09, hpm08] = await Promise.all([fetchJsonStat(hpm09Url), fetchJsonStat(hpm08Url)]);
  const rows: CsoSeriesRow[] = [];

  // Every RPPI region series (HPM09, index statistic).
  const rppiStatistic = categoryPosition(hpm09, "STATISTIC", "HPM09C01");
  const rppiMonths = categoryCodes(hpm09, "TLIST(M1)");
  for (const [regionPosition, region] of categoryCodes(hpm09, "C02803V03373").entries()) {
    rppiMonths.forEach((monthCode, monthPosition) => {
      rows.push({
        series: "rppi",
        area: region,
        month: formatMonth(monthCode),
        value: valueAt(hpm09, { STATISTIC: rppiStatistic, "TLIST(M1)": monthPosition, C02803V03373: regionPosition })
      });
    });
  }

  // Every Eircode area x the four median series (HPM08, executions).
  const medianStatistic = categoryPosition(hpm08, "STATISTIC", "HPM08C02");
  const executions = categoryPosition(hpm08, "C03341V04028", "02");
  const months = categoryCodes(hpm08, "TLIST(M1)");
  const areaCodes = categoryCodes(hpm08, "C03349V04063");
  const areaLabels = hpm08.dimension["C03349V04063"].category.label;
  for (const spec of medianSeriesSpecs) {
    const dwellingStatus = categoryPosition(hpm08, "C03346V04033", spec.dwellingStatus);
    const buyerType = categoryPosition(hpm08, "C03344V04031", spec.buyerType);
    for (const [areaPosition, areaCode] of areaCodes.entries()) {
      months.forEach((monthCode, monthPosition) => {
        rows.push({
          series: spec.series,
          area: areaCode,
          month: formatMonth(monthCode),
          value: valueAt(hpm08, {
            STATISTIC: medianStatistic,
            "TLIST(M1)": monthPosition,
            C03346V04033: dwellingStatus,
            C03349V04063: areaPosition,
            C03341V04028: executions,
            C03344V04031: buyerType
          })
        });
      });
    }
  }

  const areas: CsoAreaOption[] = areaCodes.map((code) => ({
    code,
    label: code === "-" ? "All Ireland" : areaLabels[code] ?? code
  }));
  replaceCsoData({ updatedAt: new Date().toISOString(), areas }, rows);
  return getMarketSnapshot(area);
}
