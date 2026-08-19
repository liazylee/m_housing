"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useT } from "@/components/i18n";
import { StackedBarChart } from "@/components/charts/StackedBarChart";
import { TrendChart } from "@/components/charts/TrendChart";
import { Metric } from "@/components/ui/metrics";
import { Select } from "@/components/ui/fields";
import { apiJson } from "@/lib/api";
import { money } from "@/lib/format";
import { palette } from "@/lib/palette";
import { activeScenario, calculateBudget } from "@/lib/valuation";
import type { BuyerSetting, MarketSnapshot, PprListResult, PprStatsResult } from "@/lib/types";

export function MarketTab({ setting }: { setting: BuyerSetting }) {
  const t = useT();
  const m = t.market;
  const queryClient = useQueryClient();
  const scenario = activeScenario(setting);
  const budget = calculateBudget(scenario, 0);
  // Defaults follow the buyer's own area from Settings; "-" = All Ireland.
  const [csoArea, setCsoArea] = useState(setting.csoArea || "-");
  const marketQuery = useQuery({
    queryKey: ["market", csoArea],
    placeholderData: keepPreviousData,
    queryFn: () => apiJson<MarketSnapshot>(`/api/market?area=${encodeURIComponent(csoArea)}`)
  });
  const market = marketQuery.data ?? null;
  const hasCso = Boolean(market?.updatedAt);
  // PPR statistics scope: national | county:<Name> | town:<County>/<Town>.
  const [scopeCounty, setScopeCounty] = useState(setting.homeCounty || "All");
  const [scopeTown, setScopeTown] = useState(setting.homeCounty && setting.homeTown ? setting.homeTown : "All");
  const scope = scopeCounty === "All" ? "national" : scopeTown === "All" ? `county:${scopeCounty}` : `town:${scopeCounty}/${scopeTown}`;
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
  const yearAgo = lastMedian ? medianSeries.find((point) => point.month === shiftMonthYears(lastMedian.month, -1)) : undefined;
  const yoy = lastMedian?.value && yearAgo?.value ? lastMedian.value / yearAgo.value - 1 : null;
  const budgetGap = lastMedian?.value ? budget.absoluteLimit - lastMedian.value : null;

  const years = (statsQuery.data?.years ?? []).filter((item) => item.count > 0);
  const lastYearLabel = years.length > 0 ? years[years.length - 1].year : "";
  const yearLabels = years.map((item) => (item.year === lastYearLabel && item.year === (statsQuery.data?.latestDate ?? "").slice(0, 4) ? `${item.year}*` : item.year));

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
              <Metric label={m.yoy} value={yoy === null ? "n/a" : `${yoy >= 0 ? "+" : ""}${(yoy * 100).toFixed(1)}%`} />
              <Metric label={m.ftbMedian} value={lastFtb?.value ? money.format(lastFtb.value) : "n/a"} />
              <Metric label={m.budgetGap} value={budgetGap === null ? "n/a" : `${budgetGap >= 0 ? "+" : ""}${money.format(budgetGap)}`} />
            </div>
            <div className="mt-4">
              <TrendChart
                xLabels={medianSeries.map((point) => point.month)}
                series={[
                  { label: m.seriesAll, color: palette.chartBlue, values: medianSeries.map((point) => point.value) },
                  { label: m.seriesFtb, color: palette.chartOrange, values: (market.medianFtb ?? []).map((point) => point.value) }
                ]}
                refLines={[
                  { y: budget.absoluteLimit, label: m.refAbsolute },
                  { y: budget.comfortablePrice, label: m.refComfortable }
                ]}
                xTickEvery={24}
              />
            </div>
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
            <Select label={m.scopeLabel} value={scopeCounty} options={["All", ...counties]} labels={{ All: m.scopeNational }} onChange={(county) => { setScopeCounty(county); setScopeTown("All"); }} />
            {scopeCounty !== "All" && (
              <Select label={m.scopeTown} value={scopeTown} options={["All", ...scopeTowns]} labels={{ All: m.scopeAllTowns }} onChange={setScopeTown} />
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
        )}
        <p className="mt-3 text-xs text-ink/50">
          {m.dataNote} {m.partialYearMark}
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

function lastPointOf(series: Array<{ month: string; value: number | null }>): { month: string; value: number } | undefined {
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const point = series[i];
    if (typeof point.value === "number") return { month: point.month, value: point.value };
  }
  return undefined;
}

// "2026-05" + (-1) year -> "2025-05"
function shiftMonthYears(month: string, deltaYears: number): string {
  return `${Number(month.slice(0, 4)) + deltaYears}${month.slice(4)}`;
}
