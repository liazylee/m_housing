"use client";

import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calculator,
  Home,
  LogOut,
  MapPinned,
  Settings,
  TrendingUp
} from "lucide-react";
import { signOut } from "next-auth/react";
import { I18nContext } from "@/components/i18n";
import { DashboardTab } from "@/components/tabs/DashboardTab";
import { MarketTab } from "@/components/tabs/MarketTab";
import { SettingsTab, type SettingsView } from "@/components/tabs/SettingsTab";
import { StreetsTab } from "@/components/tabs/StreetsTab";
import { ViewingTab, type ViewingView } from "@/components/tabs/ViewingTab";
import { ScenarioSwitch } from "@/components/ui/ScenarioSwitch";
import { apiJson, updateSetting } from "@/lib/api";
import { messages, type Lang } from "@/lib/i18n";
import { emptyListing } from "@/lib/seed";
import { cleanupLegacyServiceWorker } from "@/lib/sw-cleanup";
import type {
  BuyerSetting,
  EvaluatedListing,
  GeneralParams,
  Listing,
  MarketSnapshot,
  PprComparable,
  StreetProfile
} from "@/lib/types";
import { activeScenario, calculateBudget, evaluateListing } from "@/lib/valuation";

type Tab = "dashboard" | "listing" | "streets" | "market" | "settings";

const tabs: Array<{ key: Tab; icon: React.ReactNode }> = [
  { key: "dashboard", icon: <Home size={18} /> },
  { key: "listing", icon: <Calculator size={18} /> },
  { key: "streets", icon: <MapPinned size={18} /> },
  { key: "market", icon: <TrendingUp size={18} /> },
  { key: "settings", icon: <Settings size={18} /> }
];

export default function Page() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [viewingView, setViewingView] = useState<ViewingView>("record");
  const [settingsView, setSettingsView] = useState<SettingsView>("rules");
  const [lang, setLang] = useState<Lang>("en");
  const [draft, setDraft] = useState<Listing | null>(null);
  const [streetFilter, setStreetFilter] = useState({ region: "All", grade: "C", beds: "3", maxBudget: "320000" });
  const t = messages[lang];
  const queryClient = useQueryClient();

  // Lazy per-module loading. Each collection is its own cache entry so tabs can
  // refetch independently; replaces the removed aggregate /api/state call.
  const settingQuery = useQuery({ queryKey: ["settings"], queryFn: () => apiJson<BuyerSetting>("/api/settings") });
  const paramsQuery = useQuery({ queryKey: ["params"], queryFn: () => apiJson<GeneralParams>("/api/params") });
  const listingsQuery = useQuery({ queryKey: ["listings"], queryFn: () => apiJson<Listing[]>("/api/listings") });
  const lastBackupQuery = useQuery({ queryKey: ["lastBackup"], queryFn: () => apiJson<{ lastBackupAt: string }>("/api/last-backup") });
  // Auth.js built-in session endpoint; display-only, so no SessionProvider.
  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: () => apiJson<{ user?: { name?: string | null; email?: string | null } } | null>("/api/auth/session")
  });
  const userLabel = sessionQuery.data?.user?.name || sessionQuery.data?.user?.email || "";

  const setting = settingQuery.data ?? null;
  const params = paramsQuery.data ?? null;
  const listings = useMemo(() => listingsQuery.data ?? [], [listingsQuery.data]);

  // Streets and PPR are only fetched for the street keys actually in use
  // (saved listings + current draft); the tables hold thousands of imported
  // rows and must never be shipped to the browser wholesale.
  const neededStreetKeys = useMemo(() => {
    const keys = new Set(listings.map((item) => item.streetKey));
    if (draft?.streetKey) keys.add(draft.streetKey);
    keys.delete("");
    return Array.from(keys).sort();
  }, [listings, draft?.streetKey]);
  // Repeated query params so keys containing commas survive the round trip.
  const streetKeysParam = neededStreetKeys.join(",");
  const streetsQuery = useQuery({
    queryKey: ["streets", streetKeysParam],
    enabled: neededStreetKeys.length > 0,
    placeholderData: keepPreviousData,
    queryFn: () => apiJson<StreetProfile[]>(`/api/streets?${neededStreetKeys.map((key) => `keys=${encodeURIComponent(key)}`).join("&")}`)
  });
  const pprQuery = useQuery({
    queryKey: ["ppr", streetKeysParam],
    enabled: neededStreetKeys.length > 0,
    placeholderData: keepPreviousData,
    queryFn: () => apiJson<PprComparable[]>(`/api/ppr?${neededStreetKeys.map((key) => `streetKeys=${encodeURIComponent(key)}`).join("&")}`)
  });
  const streets = streetsQuery.data ?? [];
  const ppr = pprQuery.data ?? [];
  // Only a SUCCESSFUL, non-placeholder streets response that lacks a key
  // proves the street profile is really gone; anything earlier is loading.
  const streetsReady = neededStreetKeys.length === 0 || (streetsQuery.isSuccess && !streetsQuery.isPlaceholderData);
  // Cached CSO extract; the RPPI series indexes old PPR comparables to today.
  const marketQuery = useQuery({ queryKey: ["market"], queryFn: () => apiJson<MarketSnapshot>("/api/market") });
  const priceIndex = marketQuery.data?.rppiMidlandHouses ?? null;
  const lastBackupAt = lastBackupQuery.data?.lastBackupAt ?? "";
  const setSetting = (next: BuyerSetting) => queryClient.setQueryData(["settings"], next);
  const setParams = (next: GeneralParams) => queryClient.setQueryData(["params"], next);
  const loadError = [settingQuery, paramsQuery, streetsQuery, pprQuery, listingsQuery, lastBackupQuery].some((query) => query.isError)
    ? t.loadFailed
    : "";

  useEffect(() => {
    void cleanupLegacyServiceWorker();
    setDraft((current) => current ?? emptyListing());
  }, []);

  useEffect(() => {
    const stored = window.localStorage.getItem("lang");
    if (stored === "en" || stored === "zh") setLang(stored);
  }, []);

  function changeLang(next: Lang) {
    setLang(next);
    window.localStorage.setItem("lang", next);
  }

  // Invalidate every cached collection; mirrors the old full reload after a write.
  function refresh() {
    return queryClient.invalidateQueries();
  }

  // Single entry point for cross-tab jumps into the viewing editor, so both
  // the tab and its sub-view land deterministically.
  function openListingRecord(next?: Listing) {
    if (next) setDraft(next);
    setViewingView("record");
    setTab("listing");
  }

  async function persistListing(listing: Listing) {
    const updated = { ...listing, updatedAt: new Date().toISOString() };
    await apiJson<Listing>("/api/listings", {
      method: "PUT",
      body: JSON.stringify(updated)
    });
    setDraft(updated);
    await refresh();
  }

  async function removeListing(id: string) {
    await apiJson(`/api/listings/${encodeURIComponent(id)}`, { method: "DELETE" });
    setDraft(emptyListing());
    await refresh();
  }

  async function persistStreet(street: StreetProfile) {
    await apiJson<StreetProfile>("/api/streets", {
      method: "PUT",
      body: JSON.stringify(street)
    });
    await refresh();
  }

  async function removeStreet(selectKey: string) {
    await apiJson(`/api/streets/${encodeURIComponent(selectKey)}`, { method: "DELETE" });
    await refresh();
  }

  async function persistPpr(item: PprComparable) {
    await apiJson<PprComparable>("/api/ppr", {
      method: "PUT",
      body: JSON.stringify(item)
    });
    await refresh();
  }

  async function removePpr(id: string) {
    await apiJson(`/api/ppr/${encodeURIComponent(id)}`, { method: "DELETE" });
    await refresh();
  }

  if (!setting || !params || !draft) {
    return (
      <main className="mx-auto grid max-w-6xl gap-3 p-4 text-sm">
        <div>{t.loading}</div>
        {loadError && (
          <div className="rounded-md bg-clay/15 p-3 text-clay">
            {loadError}
            <button className="btn ml-3" onClick={() => void refresh()}>{t.retry}</button>
          </div>
        )}
      </main>
    );
  }

  const scenario = activeScenario(setting);
  const dashboardBudget = calculateBudget(scenario, scenario.aipLoan);
  // No fallback street: a listing whose street profile is missing is surfaced
  // as "not evaluable" instead of being silently valued against another street.
  const evaluations: EvaluatedListing[] = listings.map((item) => {
    const street = streets.find((candidate) => candidate.selectKey === item.streetKey);
    return { listing: item, street, evaluation: street ? evaluateListing(item, street, setting, params, ppr, lang, priceIndex) : null };
  });
  const draftStreet = streets.find((item) => item.selectKey === draft.streetKey);
  const draftEvaluation = draftStreet ? evaluateListing(draft, draftStreet, setting, params, ppr, lang, priceIndex) : null;

  return (
    <I18nContext.Provider value={t}>
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-4 p-3 pb-24 sm:p-5">
      <header className="flex flex-col gap-3 rounded-lg bg-paper p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-moss">{t.header.brand}</p>
          <h1 className="text-xl font-bold tracking-normal sm:text-2xl">{t.header.title}</h1>
          <p className="mt-1 hidden max-w-2xl text-sm text-ink/70 sm:block">
            {t.header.subtitle}
          </p>
        </div>
        <div className="flex items-end gap-2">
          {userLabel && <span className="hidden pb-3 text-xs text-ink/60 sm:block">{userLabel}</span>}
          <ScenarioSwitch setting={setting} onChange={async (next) => updateSetting(next, setSetting)} />
          <button className="btn" onClick={() => changeLang(lang === "en" ? "zh" : "en")}>{t.langName}</button>
          <button
            className="btn"
            title={userLabel ? `${t.auth.loggedInAs} ${userLabel}` : t.auth.logout}
            onClick={() => void signOut({ callbackUrl: "/login" })}
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 gap-1 border-t border-ink/10 bg-paper p-1 pb-[env(safe-area-inset-bottom)] shadow-sm sm:static sm:gap-2 sm:rounded-lg sm:border sm:p-2">
        {tabs.map((item) => (
          <button
            key={item.key}
            className={`btn min-h-12 flex-col gap-1 px-2 text-xs ${tab === item.key ? "btn-primary" : ""}`}
            onClick={() => setTab(item.key)}
            title={t.tabs[item.key]}
          >
            {item.icon}
            {t.tabs[item.key]}
          </button>
        ))}
      </nav>

      {loadError && (
        <div className="rounded-md bg-clay/15 p-3 text-sm text-clay">
          {loadError}
          <button className="btn ml-3" onClick={() => void refresh()}>{t.retry}</button>
        </div>
      )}

      {tab === "dashboard" && (
        <DashboardTab
          setting={setting}
          budget={dashboardBudget}
          listings={evaluations}
          lastBackupAt={lastBackupAt}
          onNew={() => openListingRecord(emptyListing())}
          onOpenShortlist={() => {
            setViewingView("shortlist");
            setTab("listing");
          }}
          onOpenFlags={() => {
            setViewingView("flags");
            setTab("listing");
          }}
        />
      )}
      {tab === "listing" && (
        <ViewingTab
          view={viewingView}
          onViewChange={setViewingView}
          draft={draft}
          setDraft={setDraft}
          draftStreet={draftStreet}
          streetsReady={streetsReady}
          ppr={ppr}
          draftEvaluation={draftEvaluation}
          evaluations={evaluations}
          onSaveListing={persistListing}
          onDeleteListing={removeListing}
          onFresh={() => setDraft(emptyListing())}
        />
      )}
      {tab === "streets" && (
        <StreetsTab
          filter={streetFilter}
          setFilter={setStreetFilter}
          onSaveStreet={persistStreet}
          onPick={(streetKey) => openListingRecord({ ...draft, streetKey })}
        />
      )}
      {tab === "market" && <MarketTab setting={setting} />}
      {tab === "settings" && (
        <SettingsTab
          view={settingsView}
          onViewChange={setSettingsView}
          setting={setting}
          params={params}
          onSaveSetting={(next) => void updateSetting(next, setSetting)}
          onSaveParams={(next) => {
            void apiJson<GeneralParams>("/api/params", {
              method: "PUT",
              body: JSON.stringify(next)
            }).then(() => setParams(next));
          }}
          listings={listings}
          lastBackupAt={lastBackupAt}
          onRefresh={refresh}
          onSaveStreet={persistStreet}
          onDeleteStreet={removeStreet}
          onSavePpr={persistPpr}
          onDeletePpr={removePpr}
        />
      )}
    </main>
    </I18nContext.Provider>
  );
}
