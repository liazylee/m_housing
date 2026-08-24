"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Calculator,
  Home,
  LogOut,
  Map,
  Settings,
  TrendingUp
} from "lucide-react";
import { signOut } from "next-auth/react";
import { I18nContext } from "@/components/i18n";
import { DashboardTab } from "@/components/tabs/DashboardTab";
import { MarketTab } from "@/components/tabs/MarketTab";
import { SettingsTab, type SettingsView } from "@/components/tabs/SettingsTab";
import { StreetsTab, type StreetFilter } from "@/components/tabs/StreetsTab";
import { RPPI_NATIONAL_HOUSES, rppiRegionForCounty } from "@/lib/rppi";
import { ViewingTab, type ViewingFilter, type ViewingView } from "@/components/tabs/ViewingTab";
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

// "market" and "streets" are URL-addressable secondary pages, not bottom-nav tabs:
// market opens from the dashboard overview card, streets from the listing editor.
type Tab = "dashboard" | "listing" | "streets" | "market" | "settings";

const tabs: Array<{ key: Tab; icon: React.ReactNode }> = [
  { key: "dashboard", icon: <Home size={18} /> },
  { key: "listing", icon: <Calculator size={18} /> },
  { key: "settings", icon: <Settings size={18} /> }
];

// useSearchParams needs a Suspense boundary in the app router.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <HomePage />
    </Suspense>
  );
}

function HomePage() {
  // Navigation state lives in the URL so refresh/back/share keep the position.
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: Tab =
    tabParam === "listing" || tabParam === "settings" || tabParam === "market" || tabParam === "streets"
      ? tabParam
      : "dashboard";
  const viewingView: ViewingView = searchParams.get("view") === "editor" ? "editor" : "list";
  const viewingFilter: ViewingFilter = searchParams.get("filter") === "flagged" ? "flagged" : "all";
  const sviewParam = searchParams.get("sview");
  const settingsView: SettingsView = sviewParam === "scenarios" || sviewParam === "places" ? sviewParam : "rules";
  const urlListingId = searchParams.get("id");

  function navigate(patch: Record<string, string | null>, replace = false) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value == null) params.delete(key);
      else params.set(key, value);
    }
    const query = params.toString();
    const url = query ? `/?${query}` : "/";
    if (replace) router.replace(url);
    else router.push(url);
  }

  const [lang, setLang] = useState<Lang>("en");
  const [draft, setDraft] = useState<Listing | null>(null);
  // Snapshot of the draft as last loaded/saved; diverging from it means unsaved edits.
  const [draftBaseline, setDraftBaseline] = useState("");
  const [streetFilter, setStreetFilter] = useState<StreetFilter>({ county: "All", town: "All", grade: "Watch", beds: "3", maxBudget: "", q: "" });
  // Streets page opens on the buyer's own county/town (from Settings) until
  // they change the filter themselves.
  const streetFilterSeeded = useRef(false);
  const t = messages[lang];
  const queryClient = useQueryClient();

  // Lazy per-module loading. Each collection is its own cache entry so tabs can
  // refetch independently; replaces the removed aggregate /api/state call.
  const settingQuery = useQuery({ queryKey: ["settings"], queryFn: () => apiJson<BuyerSetting>("/api/settings") });
  const paramsQuery = useQuery({ queryKey: ["params"], queryFn: () => apiJson<GeneralParams>("/api/params") });
  const listingsQuery = useQuery({ queryKey: ["listings"], queryFn: () => apiJson<Listing[]>("/api/listings") });
  // Auth.js built-in session endpoint; display-only, so no SessionProvider.
  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: () => apiJson<{ user?: { name?: string | null; email?: string | null; role?: string } } | null>("/api/auth/session")
  });
  const userLabel = sessionQuery.data?.user?.name || sessionQuery.data?.user?.email || "";
  const isOwner = sessionQuery.data?.user?.role === "owner";

  const setting = settingQuery.data ?? null;
  const params = paramsQuery.data ?? null;
  useEffect(() => {
    if (!setting || streetFilterSeeded.current) return;
    streetFilterSeeded.current = true;
    if (setting.homeCounty) {
      setStreetFilter((current) => ({ ...current, county: setting.homeCounty as string, town: setting.homeTown || "All" }));
    }
  }, [setting]);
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
  // Cached CSO extract for the buyer's own area (dashboard card); the RPPI
  // series index old PPR comparables to today per street county.
  const csoArea = settingQuery.data?.csoArea || "-";
  const marketQuery = useQuery({
    queryKey: ["market", csoArea],
    queryFn: () => apiJson<MarketSnapshot>(`/api/market?area=${encodeURIComponent(csoArea)}`)
  });
  const priceIndexFor = (street: StreetProfile) => {
    const houses = marketQuery.data?.rppiHouses;
    if (!houses) return null;
    return houses[rppiRegionForCounty(street.county)] ?? houses[RPPI_NATIONAL_HOUSES] ?? null;
  };
  const setSetting = (next: BuyerSetting) => queryClient.setQueryData(["settings"], next);
  const setParams = (next: GeneralParams) => queryClient.setQueryData(["params"], next);
  const loadError = [settingQuery, paramsQuery, streetsQuery, pprQuery, listingsQuery].some((query) => query.isError)
    ? t.loadFailed
    : "";

  useEffect(() => {
    void cleanupLegacyServiceWorker();
  }, []);

  useEffect(() => {
    const stored = window.localStorage.getItem("lang");
    if (stored === "en" || stored === "zh") setLang(stored);
  }, []);

  function changeLang(next: Lang) {
    setLang(next);
    window.localStorage.setItem("lang", next);
  }

  // Full invalidation is only for the load-error retry button; writes below
  // invalidate just the collections they touch so the rest of the UI stays put.
  function refresh() {
    return queryClient.invalidateQueries();
  }

  function invalidate(...keys: string[]) {
    return Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  }

  // Replace the draft only after adopting it as the new saved baseline.
  function adoptDraft(next: Listing) {
    setDraft(next);
    setDraftBaseline(JSON.stringify(next));
  }

  const draftDirty = draft !== null && JSON.stringify(draft) !== draftBaseline;

  function confirmDiscardDraft() {
    return !draftDirty || window.confirm(t.confirmDiscardDraft);
  }

  // Restore the listing referenced by the URL after a refresh; otherwise start blank.
  const listingsReady = listingsQuery.isSuccess;
  useEffect(() => {
    if (draft) return;
    if (viewingView === "editor" && urlListingId) {
      if (!listingsReady) return;
      const found = listings.find((item) => item.id === urlListingId);
      adoptDraft(found ?? emptyListing());
      return;
    }
    adoptDraft(emptyListing());
  }, [draft, viewingView, urlListingId, listingsReady, listings]);

  // Single entry point for cross-tab jumps into the viewing editor, so both
  // the tab and its sub-view land deterministically.
  function openListingRecord(next?: Listing) {
    if (next) {
      if (!confirmDiscardDraft()) return;
      adoptDraft(next);
    }
    navigate({ tab: "listing", view: "editor", id: next ? next.id : urlListingId });
  }

  async function persistListing(listing: Listing) {
    const updated = { ...listing, updatedAt: new Date().toISOString() };
    await apiJson<Listing>("/api/listings", {
      method: "PUT",
      body: JSON.stringify(updated)
    });
    adoptDraft(updated);
    // Keep the URL pointing at the saved record so a refresh restores it.
    if (viewingView === "editor" && urlListingId !== updated.id) navigate({ id: updated.id }, true);
    await invalidate("listings");
  }

  async function removeListing(id: string) {
    await apiJson(`/api/listings/${encodeURIComponent(id)}`, { method: "DELETE" });
    adoptDraft(emptyListing());
    navigate({ view: null, id: null }, true);
    await invalidate("listings");
  }

  // New streets (no key yet) are POSTed and the server assigns the key.
  async function persistStreet(street: StreetProfile): Promise<StreetProfile> {
    const saved = await apiJson<StreetProfile>("/api/streets", {
      method: street.selectKey ? "PUT" : "POST",
      body: JSON.stringify(street)
    });
    await invalidate("streets", "streets-total");
    return saved;
  }

  async function removeStreet(selectKey: string) {
    await apiJson(`/api/streets/${encodeURIComponent(selectKey)}`, { method: "DELETE" });
    await invalidate("streets", "streets-total");
  }

  // Sample writes also move the street's PPR default band, so streets reload too.
  async function persistPpr(item: PprComparable) {
    await apiJson<PprComparable>("/api/ppr", {
      method: "PUT",
      body: JSON.stringify(item)
    });
    await invalidate("ppr", "ppr-total", "streets", "streets-total");
  }

  async function removePpr(id: string) {
    await apiJson(`/api/ppr/${encodeURIComponent(id)}`, { method: "DELETE" });
    await invalidate("ppr", "ppr-total", "streets", "streets-total");
  }

  if (!setting || !params || !draft) {
    return (
      <main className="mx-auto grid max-w-6xl gap-3 p-4 text-sm">
        <div>{t.loading}</div>
        {loadError && (
          <div className="rounded-md border border-clay/30 bg-clay/15 p-3 text-clay">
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
    return { listing: item, street, evaluation: street ? evaluateListing(item, street, setting, params, ppr, lang, priceIndexFor(street)) : null };
  });
  const draftStreet = streets.find((item) => item.selectKey === draft.streetKey);
  const draftEvaluation = draftStreet ? evaluateListing(draft, draftStreet, setting, params, ppr, lang, priceIndexFor(draftStreet)) : null;

  const sideItem = (active: boolean) =>
    `flex items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-semibold transition ${
      active ? "bg-moss/15 text-moss shadow-glow-sm" : "text-ink/70 hover:bg-white/5 hover:text-ink"
    }`;

  return (
    <I18nContext.Provider value={t}>
    <div className="lg:pl-60">
      {/* Desktop-only sidebar; below lg the original header + bottom tab bar take over. */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-ink/10 bg-paper/60 p-4 backdrop-blur-lg lg:flex">
        <div className="px-3">
          <p className="text-sm font-bold text-moss">{t.header.brand}</p>
          <p className="mt-0.5 text-xs text-ink/50">{t.header.title}</p>
        </div>
        <nav className="mt-6 grid gap-1">
          {tabs.map((item) => (
            <button
              key={item.key}
              className={sideItem(tab === item.key)}
              onClick={() => navigate({ tab: item.key === "dashboard" ? null : item.key })}
            >
              {item.icon}
              {t.tabs[item.key]}
            </button>
          ))}
        </nav>
        <div className="mt-6 grid gap-1 border-t border-ink/10 pt-4">
          <button className={sideItem(tab === "market")} onClick={() => navigate({ tab: "market" })}>
            <TrendingUp size={18} />
            {t.tabs.market}
          </button>
          <button className={sideItem(tab === "streets")} onClick={() => navigate({ tab: "streets" })}>
            <Map size={18} />
            {t.tabs.streets}
          </button>
        </div>
        <div className="mt-auto grid gap-2 pt-6">
          {userLabel && <p className="truncate px-1 text-xs text-ink/50" title={userLabel}>{userLabel}</p>}
          <div className="flex gap-2">
            <button className="btn min-h-9 flex-1 py-1.5" onClick={() => changeLang(lang === "en" ? "zh" : "en")}>{t.langName}</button>
            <button
              className="btn min-h-9 py-1.5"
              title={userLabel ? `${t.auth.loggedInAs} ${userLabel}` : t.auth.logout}
              onClick={() => void signOut({ callbackUrl: "/login" })}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-4 p-3 pb-24 sm:p-5 lg:pb-6">
      <header className="panel flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between lg:items-center">
        <div>
          <p className="text-sm font-semibold text-moss lg:hidden">{t.header.brand}</p>
          <h1 className="bg-gradient-to-r from-ink to-moss bg-clip-text text-xl font-bold tracking-normal text-transparent sm:text-2xl">{t.header.title}</h1>
          <p className="mt-1 hidden max-w-2xl text-sm text-ink/70 sm:block">
            {t.header.subtitle}
          </p>
        </div>
        <div className="flex items-end gap-2">
          {userLabel && <span className="hidden pb-3 text-xs text-ink/60 sm:block lg:hidden">{userLabel}</span>}
          <ScenarioSwitch setting={setting} onChange={async (next) => updateSetting(next, setSetting)} />
          <button className="btn lg:hidden" onClick={() => changeLang(lang === "en" ? "zh" : "en")}>{t.langName}</button>
          <button
            className="btn lg:hidden"
            title={userLabel ? `${t.auth.loggedInAs} ${userLabel}` : t.auth.logout}
            onClick={() => void signOut({ callbackUrl: "/login" })}
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 gap-1 border-t border-ink/10 bg-paper/85 p-1 pb-[env(safe-area-inset-bottom)] shadow-panel backdrop-blur-lg sm:static sm:gap-2 sm:rounded-xl sm:border sm:p-2 lg:hidden">
        {tabs.map((item) => (
          <button
            key={item.key}
            className={`btn min-h-12 flex-col gap-1 px-2 text-xs ${tab === item.key ? "btn-primary" : ""}`}
            onClick={() => navigate({ tab: item.key === "dashboard" ? null : item.key })}
            title={t.tabs[item.key]}
          >
            {item.icon}
            {t.tabs[item.key]}
          </button>
        ))}
      </nav>

      {loadError && (
        <div className="rounded-md border border-clay/30 bg-clay/15 p-3 text-sm text-clay">
          {loadError}
          <button className="btn ml-3" onClick={() => void refresh()}>{t.retry}</button>
        </div>
      )}

      {tab === "dashboard" && (
        <DashboardTab
          setting={setting}
          budget={dashboardBudget}
          listings={evaluations}
          market={marketQuery.data ?? null}
          onNew={() => openListingRecord(emptyListing())}
          onOpenShortlist={() => navigate({ tab: "listing", view: null, id: null, filter: null })}
          onOpenFlags={() => navigate({ tab: "listing", view: null, id: null, filter: "flagged" })}
          onOpenMarket={() => navigate({ tab: "market" })}
        />
      )}
      {tab === "listing" && (
        <ViewingTab
          view={viewingView}
          onViewChange={(view) => navigate(view === "editor" ? { view: "editor" } : { view: null, id: null })}
          filter={viewingFilter}
          onFilterChange={(filter) => navigate({ filter: filter === "flagged" ? "flagged" : null }, true)}
          draft={draft}
          setDraft={setDraft}
          draftStreet={draftStreet}
          streetsReady={streetsReady}
          ppr={ppr}
          draftEvaluation={draftEvaluation}
          evaluations={evaluations}
          onSaveListing={persistListing}
          onDeleteListing={removeListing}
          onOpenListing={(listing) => openListingRecord(listing)}
          onNew={() => openListingRecord(emptyListing())}
          onBrowseStreets={() => navigate({ tab: "streets" })}
        />
      )}
      {tab === "streets" && (
        <>
          <div>
            <button className="btn" onClick={() => navigate({ tab: "listing" })}>
              <ArrowLeft size={16} /> {t.back}
            </button>
          </div>
          <StreetsTab
            filter={streetFilter}
            setFilter={setStreetFilter}
            onSaveStreet={persistStreet}
            onDeleteStreet={removeStreet}
            onSavePpr={persistPpr}
            onDeletePpr={removePpr}
            isOwner={isOwner}
            onPick={(streetKey) => {
              // Writing into the current draft, not replacing it: only confirm
              // when a different street would be overwritten.
              if (draft.streetKey && draft.streetKey !== streetKey && !window.confirm(t.confirmReplaceStreet)) return;
              setDraft({ ...draft, streetKey });
              navigate({ tab: "listing", view: "editor", id: urlListingId ?? draft.id });
            }}
          />
        </>
      )}
      {tab === "market" && (
        <>
          <div>
            <button className="btn" onClick={() => navigate({ tab: null })}>
              <ArrowLeft size={16} /> {t.back}
            </button>
          </div>
          <MarketTab setting={setting} />
        </>
      )}
      {tab === "settings" && (
        <SettingsTab
          view={settingsView}
          onViewChange={(view) => navigate({ sview: view === "rules" ? null : view })}
          setting={setting}
          params={params}
          onSaveSetting={(next) => void updateSetting(next, setSetting)}
          onSaveParams={(next) => {
            void apiJson<GeneralParams>("/api/params", {
              method: "PUT",
              body: JSON.stringify(next)
            }).then(() => setParams(next));
          }}
        />
      )}
    </main>
    </div>
    </I18nContext.Provider>
  );
}
