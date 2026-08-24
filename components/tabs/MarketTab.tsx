"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useT } from "@/components/i18n";
import { StackedBarChart } from "@/components/charts/StackedBarChart";
import { TrendChart } from "@/components/charts/TrendChart";
import { Metric } from "@/components/ui/metrics";
import { Select } from "@/components/ui/fields";
import { Segmented } from "@/components/ui/Segmented";
import { apiJson } from "@/lib/api";
import { money } from "@/lib/format";
import { palette } from "@/lib/palette";
import { activeScenario, calculateBudget } from "@/lib/valuation";
import type { BuyerSetting, MarketSeriesPoint, MarketSnapshot, PprListResult, PprStatsResult } from "@/lib/types";

export function MarketTab({ setting }: { setting: BuyerSetting }) {
  const t = useT();
  const m = t.market;
  const queryClient = useQueryClient();
  const scenario = activeScenario(setting);
  const budget = calculateBudget(scenario, 0);
  // Defaults follow the buyer's own area from Settings; "-" = All Ireland.
  const [csoArea, setCsoArea] = useState(setting.csoArea || "-");
  const [csoRange, setCsoRange] = useState<MonthRange>({ kind: "all" });
  const marketQuery = useQuery({
    queryKey: ["market", csoArea],
    placeholderData: keepPreviousData,
    queryFn: () => apiJson<MarketSnapshot>(`/api/market?area=${encodeURIComponent(csoArea)}`)
  });
  const market = marketQuery.data ?? null;
  const hasCso = Boolean(market?.updatedAt);
  // PPR statistics scope: county/town selects, or the CSO panel's Eircode
  // routing-key area (shared state, so the two panels stay on the same area).
  const [scopeMode, setScopeMode] = useState<"place" | "eircode">("place");
  const [scopeCounty, setScopeCounty] = useState(setting.homeCounty || "All");
  const [scopeTown, setScopeTown] = useState(setting.homeCounty && setting.homeTown ? setting.homeTown : "All");
  const eircodeMode = scopeMode === "eircode" && hasCso && (market?.areas.length ?? 0) > 0;
  // Server-validated area code, identical to what the CSO panel displays.
  const eircodeArea = market?.area ?? "-";
  const scope = eircodeMode
    ? eircodeArea === "-" ? "national" : `eircode:${eircodeArea}`
    : scopeCounty === "All" ? "national" : scopeTown === "All" ? `county:${scopeCounty}` : `town:${scopeCounty}/${scopeTown}`;
  const statsQuery = useQuery({
    queryKey: ["ppr-stats", scope],
    placeholderData: keepPreviousData,
    queryFn: () => apiJson<PprStatsResult>(`/api/ppr/stats?scope=${encodeURIComponent(scope)}`)
  });
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [refreshInfo, setRefreshInfo] = useState("");
  async function refreshCso() {
    setRefreshing(true);
    setRefreshError("");
    setRefreshInfo("");
    try {
      const data = await apiJson<MarketSnapshot & { refreshStatus?: "refreshed" | "fresh" | "inProgress" }>(
        `/api/market?area=${encodeURIComponent(csoArea)}`,
        { method: "POST" }
      );
      if (data.refreshStatus === "fresh" && data.updatedAt) {
        setRefreshInfo(m.refreshFresh(new Date(data.updatedAt).toLocaleString()));
      } else if (data.refreshStatus === "inProgress") {
        setRefreshInfo(m.refreshInProgress);
      }
      queryClient.setQueryData(["market", csoArea], data);
      await queryClient.invalidateQueries({ queryKey: ["market"] });
    } catch {
      setRefreshError(m.refreshFailed);
    } finally {
      setRefreshing(false);
    }
  }
  const countiesQuery = useQuery({ queryKey: ["counties"], queryFn: () => apiJson<string[]>("/api/lookup/counties") });
  const counties = countiesQuery.data ?? [];
  const townsQuery = useQuery({
    queryKey: ["ppr-towns", scopeCounty],
    enabled: scopeCounty !== "All",
    queryFn: () => apiJson<string[]>(`/api/lookup/towns?county=${encodeURIComponent(scopeCounty)}&from=ppr`)
  });
  const scopeTowns = scopeCounty === "All" ? [] : townsQuery.data ?? [];
  const [refreshingPpr, setRefreshingPpr] = useState(false);
  const [pprRefreshMessage, setPprRefreshMessage] = useState("");
  const [pprRefreshError, setPprRefreshError] = useState("");
  async function refreshPpr() {
    setRefreshingPpr(true);
    setPprRefreshMessage("");
    setPprRefreshError("");
    try {
      const result = await apiJson<{
        status: "refreshed" | "fresh" | "inProgress";
        updatedAt: string | null;
        months?: string[];
        nationalRows?: number;
      }>("/api/ppr/refresh", { method: "POST" });
      if (result.status === "refreshed") {
        setPprRefreshMessage(m.pprRefreshDone(result.nationalRows ?? 0, (result.months ?? []).join(", ")));
      } else if (result.status === "fresh" && result.updatedAt) {
        setPprRefreshMessage(m.refreshFresh(new Date(result.updatedAt).toLocaleString()));
      } else if (result.status === "inProgress") {
        setPprRefreshMessage(m.refreshInProgress);
      }
      await queryClient.invalidateQueries();
    } catch {
      setPprRefreshError(m.pprRefreshFailed);
    } finally {
      setRefreshingPpr(false);
    }
  }

  const medianSeries = market?.median ?? [];
  const lastMedian = lastPointOf(medianSeries);
  const lastFtb = lastPointOf(market?.medianFtb ?? []);
  const yearAgo = lastMedian ? medianSeries.find((point) => point.month === shiftMonth(lastMedian.month, -12)) : undefined;
  const yoy = lastMedian?.value && yearAgo?.value ? lastMedian.value / yearAgo.value - 1 : null;
  const budgetGap = lastMedian?.value ? budget.absoluteLimit - lastMedian.value : null;

  // Selected time range applied to the three buyer series; series without any
  // numeric value in range (e.g. movers before the cache backfill) drop out.
  const csoMonths = medianSeries.map((point) => point.month);
  const csoBounds = resolveRange(csoMonths, csoRange);
  const csoSeries = [
    { label: m.seriesAll, color: palette.chartBlue, points: medianSeries },
    { label: m.seriesFtb, color: palette.chartOrange, points: market?.medianFtb ?? [] },
    { label: m.seriesMover, color: palette.chartViolet, points: market?.medianMover ?? [] }
  ]
    .map((line) => ({
      ...line,
      points: csoBounds ? line.points.filter((point) => point.month >= csoBounds.from && point.month <= csoBounds.to) : []
    }))
    .filter((line) => line.points.some((point) => typeof point.value === "number"));
  const csoLabels = csoSeries[0]?.points.map((point) => point.month) ?? [];
  const moverMissing = hasCso && !(market?.medianMover ?? []).some((point) => typeof point.value === "number");
  const csoGrowth = csoSeries
    .map((line) => ({ label: line.label, color: line.color, growth: seriesGrowth(line.points) }))
    .filter((line): line is { label: string; color: string; growth: SeriesGrowth } => line.growth !== null);

  const years = (statsQuery.data?.years ?? []).filter((item) => item.count > 0);
  const lastYearLabel = years.length > 0 ? years[years.length - 1].year : "";
  const yearLabels = years.map((item) => (item.year === lastYearLabel && item.year === (statsQuery.data?.latestDate ?? "").slice(0, 4) ? `${item.year}*` : item.year));

  // PPR monthly view: gap-filled server series, clipped to the selected range.
  const [pprView, setPprView] = useState<"year" | "month">("year");
  const [pprRange, setPprRange] = useState<MonthRange>({ kind: "preset", years: 3 });
  const months = statsQuery.data?.months ?? [];
  const pprMonthKeys = months.map((stat) => stat.month);
  const pprBounds = resolveRange(pprMonthKeys, pprRange);
  const monthStats = pprBounds ? months.filter((stat) => stat.month >= pprBounds.from && stat.month <= pprBounds.to) : [];
  const latestMonth = pprMonthKeys.length > 0 ? pprMonthKeys[pprMonthKeys.length - 1] : "";
  const monthLabels = monthStats.map((stat) => (stat.month === latestMonth ? `${stat.month}*` : stat.month));
  // Price-comparison metrics anchor on the latest month with a median (the
  // register keeps filing for ~44 days, hence the * partial marker).
  const monthAnchor = lastPointOf(months.map((stat) => ({ month: stat.month, value: stat.median })));
  const anchorStat = monthAnchor ? months.find((stat) => stat.month === monthAnchor.month) : undefined;
  const anchorLabel = monthAnchor ? (monthAnchor.month === latestMonth ? `${monthAnchor.month}*` : monthAnchor.month) : "";
  const prevMonth = monthAnchor ? shiftMonth(monthAnchor.month, -1) : "";
  const prevMonthMedian = monthAnchor ? months.find((stat) => stat.month === prevMonth)?.median ?? null : null;
  const yearAgoMonth = monthAnchor ? shiftMonth(monthAnchor.month, -12) : "";
  const yearAgoMonthMedian = monthAnchor ? months.find((stat) => stat.month === yearAgoMonth)?.median ?? null : null;
  const monthMom = monthAnchor && prevMonthMedian ? monthAnchor.value / prevMonthMedian - 1 : null;
  const monthYoy = monthAnchor && yearAgoMonthMedian ? monthAnchor.value / yearAgoMonthMedian - 1 : null;

  // PPR browser (paged, debounced search)
  const [browsePage, setBrowsePage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setBrowsePage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);
  const browseQuery = useQuery({
    queryKey: ["ppr-browse", browsePage, search],
    placeholderData: keepPreviousData,
    queryFn: () => apiJson<PprListResult>(`/api/ppr?page=${browsePage}&pageSize=20${search ? `&search=${encodeURIComponent(search)}` : ""}`)
  });
  const browse = browseQuery.data;
  const browsePages = browse ? Math.max(1, Math.ceil(browse.total / browse.pageSize)) : 1;

  return (
    <section className="grid gap-4">
      <div className="panel">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{m.csoTitle}</h2>
            <p className="mt-1 text-sm text-ink/70">{m.csoNote}</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {hasCso && market && (
              <Select
                label={m.csoAreaLabel}
                value={market.area}
                options={market.areas.map((option) => option.code)}
                labels={Object.fromEntries(market.areas.map((option) => [option.code, option.label]))}
                onChange={setCsoArea}
              />
            )}
            <div className="text-right">
              <button className="btn" onClick={() => void refreshCso()} disabled={refreshing}>
                <RefreshCw size={16} /> {refreshing ? m.refreshing : m.refresh}
              </button>
              {market?.updatedAt && <p className="mt-1 text-xs text-ink/50">{m.updatedAt(new Date(market.updatedAt).toLocaleString())}</p>}
              {refreshInfo && <p className="mt-1 text-xs text-ink/50">{refreshInfo}</p>}
              {refreshError && <p className="mt-1 text-sm text-clay">{refreshError}</p>}
            </div>
          </div>
        </div>
        {!hasCso && <p className="mt-4 rounded-md bg-moss/10 p-3 text-sm text-ink/70">{m.csoEmpty}</p>}
        {hasCso && market && (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label={m.latestMedian} value={lastMedian?.value ? `${money.format(lastMedian.value)} (${lastMedian.month})` : "n/a"} />
              <Metric label={m.yoy} value={yoy === null ? "n/a" : signedPct(yoy)} />
              <Metric label={m.ftbMedian} value={lastFtb?.value ? money.format(lastFtb.value) : "n/a"} />
              <Metric label={m.budgetGap} value={budgetGap === null ? "n/a" : `${budgetGap >= 0 ? "+" : ""}${money.format(budgetGap)}`} />
            </div>
            <div className="mt-4">
              <RangeControls months={csoMonths} range={csoRange} onChange={setCsoRange} />
            </div>
            <div className="mt-4">
              <TrendChart
                xLabels={csoLabels}
                series={csoSeries.map((line) => ({ label: line.label, color: line.color, values: line.points.map((point) => point.value) }))}
                refLines={[
                  { y: budget.absoluteLimit, label: m.refAbsolute },
                  { y: budget.comfortablePrice, label: m.refComfortable }
                ]}
                xTickEvery={tickEvery(csoLabels.length)}
              />
            </div>
            {moverMissing && <p className="mt-2 text-xs text-ink/50">{m.moverNeedsRefresh}</p>}
            {csoBounds && csoGrowth.length > 0 ? (
              <div className="mt-4">
                <h3 className="text-sm font-semibold text-ink/70">{m.rangeGrowth(csoBounds.from, csoBounds.to)}</h3>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  {csoGrowth.map((line) => (
                    <div key={line.label} className="rounded-md border border-ink/10 bg-white/5 p-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink/70">
                        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: line.color }} /> {line.label}
                      </div>
                      <div className="mt-1 text-lg font-bold">
                        {signedPct(line.growth.pct)}
                        {line.growth.annualized !== null && (
                          <span className="ml-2 text-xs font-semibold text-ink/50">{m.rangeAnnualized(signedPct(line.growth.annualized))}</span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-ink/50">
                        {money.format(line.growth.start)} → {money.format(line.growth.end)} · {m.rangeMonths(line.growth.months)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-ink/50">{m.rangeNoData}</p>
            )}
          </>
        )}
      </div>

      <div className="panel">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{m.pprTitle}</h2>
            {pprRefreshMessage && <p className="mt-1 text-sm text-moss">{pprRefreshMessage}</p>}
            {pprRefreshError && <p className="mt-1 text-sm text-clay">{pprRefreshError}</p>}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {hasCso && market && market.areas.length > 0 && (
              <Segmented
                options={[
                  { key: "place", label: m.scopeByPlace },
                  { key: "eircode", label: m.scopeByEircode }
                ]}
                value={eircodeMode ? "eircode" : "place"}
                onChange={(key) => setScopeMode(key as "place" | "eircode")}
              />
            )}
            {eircodeMode && market ? (
              <Select
                label={m.csoAreaLabel}
                value={eircodeArea}
                options={market.areas.map((option) => option.code)}
                labels={Object.fromEntries(market.areas.map((option) => [option.code, option.label]))}
                onChange={setCsoArea}
              />
            ) : (
              <>
                <Select label={m.scopeLabel} value={scopeCounty} options={["All", ...counties]} labels={{ All: m.scopeNational }} onChange={(county) => { setScopeCounty(county); setScopeTown("All"); }} />
                {scopeCounty !== "All" && (
                  <Select label={m.scopeTown} value={scopeTown} options={["All", ...scopeTowns]} labels={{ All: m.scopeAllTowns }} onChange={setScopeTown} />
                )}
              </>
            )}
            <div className="text-right">
              <button className="btn" onClick={() => void refreshPpr()} disabled={refreshingPpr}>
                <RefreshCw size={16} /> {refreshingPpr ? m.refreshingPpr : m.refreshPpr}
              </button>
              {statsQuery.data?.refreshedAt && (
                <p className="mt-1 text-xs text-ink/50">{m.updatedAt(new Date(statsQuery.data.refreshedAt).toLocaleString())}</p>
              )}
            </div>
          </div>
        </div>
        {years.length > 0 && (
          <>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <Segmented
                options={[
                  { key: "year", label: m.viewYearly },
                  { key: "month", label: m.viewMonthly }
                ]}
                value={pprView}
                onChange={(key) => setPprView(key as "year" | "month")}
              />
              {pprView === "month" && <RangeControls months={pprMonthKeys} range={pprRange} onChange={setPprRange} />}
            </div>
            {pprView === "month" && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Metric label={m.monthMedian} value={monthAnchor ? `${money.format(monthAnchor.value)} (${anchorLabel})` : "n/a"} />
                <Metric label={m.mom} value={monthMom === null ? "n/a" : `${signedPct(monthMom)} (${m.vsMonth(prevMonth)})`} />
                <Metric label={m.yoy} value={monthYoy === null ? "n/a" : `${signedPct(monthYoy)} (${m.vsMonth(yearAgoMonth)})`} />
                <Metric label={m.monthVolume} value={anchorStat ? `${anchorStat.count} (${anchorLabel})` : "n/a"} />
              </div>
            )}
            {pprView === "year" ? (
              <div className="mt-4 grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink/70">{m.medianChart}</h3>
                  <TrendChart
                    xLabels={yearLabels}
                    series={[{ label: m.medianChart, color: palette.chartBlue, values: years.map((item) => item.median) }]}
                    band={{ lower: years.map((item) => item.p25), upper: years.map((item) => item.p75) }}
                    xTickEvery={2}
                  />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-ink/70">{m.volumeChart}</h3>
                  <StackedBarChart
                    xLabels={yearLabels}
                    segments={[
                      { label: m.seriesSecondHand, color: palette.chartBlue, values: years.map((item) => item.secondHandCount) },
                      { label: m.seriesNew, color: palette.chartOrange, values: years.map((item) => item.newCount) }
                    ]}
                  />
                </div>
              </div>
            ) : (
              monthStats.length > 0 && (
                <div className="mt-4 grid gap-6 lg:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-semibold text-ink/70">{m.monthlyMedianChart}</h3>
                    <TrendChart
                      xLabels={monthLabels}
                      series={[{ label: m.monthMedian, color: palette.chartBlue, values: monthStats.map((stat) => stat.median) }]}
                      band={{ lower: monthStats.map((stat) => stat.p25), upper: monthStats.map((stat) => stat.p75) }}
                      xTickEvery={tickEvery(monthLabels.length)}
                    />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-ink/70">{m.monthlyVolumeChart}</h3>
                    <StackedBarChart
                      xLabels={monthLabels}
                      segments={[
                        { label: m.seriesSecondHand, color: palette.chartBlue, values: monthStats.map((stat) => stat.secondHandCount) },
                        { label: m.seriesNew, color: palette.chartOrange, values: monthStats.map((stat) => stat.newCount) }
                      ]}
                      xTickEvery={tickEvery(monthLabels.length)}
                    />
                  </div>
                </div>
              )
            )}
          </>
        )}
        <p className="mt-3 text-xs text-ink/50">
          {m.dataNote} {eircodeMode ? `${m.eircodeScopeNote} ` : ""}{pprView === "month" ? m.partialMonthMark : m.partialYearMark}
          {statsQuery.data?.latestDate ? ` · ${m.latestSale(statsQuery.data.latestDate)}` : ""}
        </p>
      </div>

      <div className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">{m.browserTitle}</h2>
          <input
            className="input max-w-xs"
            value={searchInput}
            placeholder={m.searchPlaceholder}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <div className="mt-3 grid gap-2">
          {(browse?.items ?? []).map((item) => (
            <div key={item.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-ink/10 bg-white/5 p-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-semibold">{item.address}</span>
              <span className="text-ink/70">{item.date}</span>
              <span className="font-bold">{money.format(item.price)}</span>
            </div>
          ))}
          {browse && browse.items.length === 0 && <p className="text-sm text-ink/70">{m.empty}</p>}
        </div>
        {browse && browse.total > 0 && (
          <div className="mt-3 flex items-center justify-between text-sm text-ink/70">
            <span>{m.showing((browse.page - 1) * browse.pageSize + 1, Math.min(browse.total, browse.page * browse.pageSize), browse.total)}</span>
            <div className="flex items-center gap-2">
              <button className="btn" disabled={browse.page <= 1} onClick={() => setBrowsePage((current) => Math.max(1, current - 1))}>{m.prev}</button>
              <span className="min-w-16 text-center">{browse.page} / {browsePages}</span>
              <button className="btn" disabled={browse.page >= browsePages} onClick={() => setBrowsePage((current) => current + 1)}>{m.next}</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

// A month window over a chart's x axis: preset = trailing N years off the
// latest data month, custom = user-picked bounds from the From/To selects.
type MonthRange = { kind: "all" } | { kind: "preset"; years: number } | { kind: "custom"; from: string; to: string };

const rangePresetYears = [1, 3, 5, 10];

function RangeControls({ months, range, onChange }: { months: string[]; range: MonthRange; onChange: (range: MonthRange) => void }) {
  const m = useT().market;
  const bounds = resolveRange(months, range);
  if (!bounds) return null;
  const active = range.kind === "all" ? "all" : range.kind === "preset" ? `p${range.years}` : "custom";
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Segmented
        options={[
          ...rangePresetYears.map((years) => ({ key: `p${years}`, label: m.rangePresetYears(years) })),
          { key: "all", label: m.rangeAll }
        ]}
        value={active}
        onChange={(key) => onChange(key === "all" ? { kind: "all" } : { kind: "preset", years: Number(key.slice(1)) })}
      />
      <Select label={m.rangeFrom} value={bounds.from} options={months} onChange={(from) => onChange({ kind: "custom", from, to: bounds.to })} />
      <Select label={m.rangeTo} value={bounds.to} options={months} onChange={(to) => onChange({ kind: "custom", from: bounds.from, to })} />
    </div>
  );
}

function resolveRange(months: string[], range: MonthRange): { from: string; to: string } | null {
  if (months.length === 0) return null;
  const first = months[0];
  const last = months[months.length - 1];
  if (range.kind === "custom") {
    return range.from <= range.to ? { from: range.from, to: range.to } : { from: range.to, to: range.from };
  }
  if (range.kind === "preset") {
    const from = shiftMonth(last, -range.years * 12);
    return { from: from > first ? from : first, to: last };
  }
  return { from: first, to: last };
}

type SeriesGrowth = { start: number; end: number; pct: number; months: number; annualized: number | null };

// Growth between the first and last priced month of an already range-clipped
// series; annualized only when the window spans at least a year.
function seriesGrowth(points: MarketSeriesPoint[]): SeriesGrowth | null {
  const numeric = points.filter((point): point is { month: string; value: number } => typeof point.value === "number");
  if (numeric.length < 2) return null;
  const first = numeric[0];
  const last = numeric[numeric.length - 1];
  const span = monthsBetween(first.month, last.month);
  if (span <= 0 || first.value <= 0) return null;
  return {
    start: first.value,
    end: last.value,
    pct: last.value / first.value - 1,
    months: span,
    annualized: span >= 12 ? Math.pow(last.value / first.value, 12 / span) - 1 : null
  };
}

function signedPct(value: number): string {
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
}

function tickEvery(count: number): number {
  return Math.max(1, Math.ceil(count / 9));
}

function lastPointOf(series: Array<{ month: string; value: number | null }>): { month: string; value: number } | undefined {
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const point = series[i];
    if (typeof point.value === "number") return { month: point.month, value: point.value };
  }
  return undefined;
}

// "2026-05" + (-12) months -> "2025-05"
function shiftMonth(month: string, deltaMonths: number): string {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + deltaMonths;
  const year = Math.floor(total / 12);
  return `${year}-${String(total - year * 12 + 1).padStart(2, "0")}`;
}

function monthsBetween(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}
