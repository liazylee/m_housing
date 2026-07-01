"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  Calculator,
  Download,
  Home,
  MapPinned,
  Plus,
  Save,
  Settings,
  Star,
  Trash2,
  Upload
} from "lucide-react";
import { downloadJson, exportBackup, importBackup } from "@/lib/backup";
import { emptyListing } from "@/lib/seed";
import { messages, type Lang, type Messages } from "@/lib/i18n";
import type {
  BudgetScenarioKey,
  BuyerSetting,
  GeneralParams,
  Listing,
  PprComparable,
  RedFlag,
  StreetProfile
} from "@/lib/types";
import { activeScenario, calculateBudget, evaluateListing, normalizedWeights } from "@/lib/valuation";

type Tab = "dashboard" | "streets" | "listing" | "flags" | "watchlist" | "settings" | "data";
type StreetListResult = {
  items: StreetProfile[];
  total: number;
  page: number;
  pageSize: number;
};

const I18nContext = createContext<Messages>(messages.en);
function useT(): Messages {
  return useContext(I18nContext);
}

const money = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat("en-IE", { style: "percent", maximumFractionDigits: 0 });
const tabs: Array<{ key: Tab; icon: React.ReactNode }> = [
  { key: "dashboard", icon: <Home size={18} /> },
  { key: "streets", icon: <MapPinned size={18} /> },
  { key: "listing", icon: <Calculator size={18} /> },
  { key: "flags", icon: <AlertTriangle size={18} /> },
  { key: "watchlist", icon: <Star size={18} /> },
  { key: "settings", icon: <Settings size={18} /> },
  { key: "data", icon: <Archive size={18} /> }
];

const optionSets = {
  bedrooms: ["unknown", "2", "3", "4", "5"],
  propertyType: ["unknown", "detached", "semi_detached", "terraced", "end_terrace", "duplex", "apartment", "bungalow"],
  ber: ["Unknown", "A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3", "D1", "D2", "E1", "E2", "F", "G"],
  heating: ["unknown", "gas", "oil", "electric", "heat_pump", "solid_fuel", "mixed"],
  renovation: ["unknown", "move_in_ready", "minor_refresh", "moderate_renovation", "major_renovation", "structural_concern"],
  garden: ["unknown", "none", "very_small", "small", "medium", "large", "very_large"],
  orientation: ["Unknown", "North", "East", "South", "West", "Mixed"],
  parking: ["unknown", "street_only", "one_driveway", "two_plus_driveway", "garage", "allocated"],
  impression: ["unknown", "excellent", "good", "average", "poor"],
  noise: ["unknown", "very_quiet", "quiet", "average", "busy", "very_busy"],
  planning: ["Unknown", "None Known", "Possible Nearby", "In Construction Nearby", "Directly Adjacent"],
  heat: ["unknown", "no_visible_interest", "some_interest", "busy_viewing", "multiple_offers_claimed"],
  status: [
    "Watching",
    "Viewing Booked",
    "Viewed",
    "Revisit Needed",
    "Offer Planned",
    "Offer Submitted",
    "Countered",
    "Rejected",
    "Sale Agreed",
    "Lost",
    "Purchased",
    "Withdrawn",
    "Not pursuing"
  ],
  rejectedReasons: [
    "overpriced",
    "garden_small",
    "low_ber",
    "renovation_risk",
    "planning_risk",
    "location_commute",
    "layout_unsuitable",
    "too_competitive",
    "insufficient_info",
    "other"
  ]
};

export default function Page() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [lang, setLang] = useState<Lang>("en");
  const [draft, setDraft] = useState<Listing | null>(null);
  const [streetFilter, setStreetFilter] = useState({ region: "All", grade: "C", beds: "3", maxBudget: "320000" });
  const t = messages[lang];
  const queryClient = useQueryClient();

  // Lazy per-module loading. Each collection is its own cache entry so tabs can
  // refetch independently; replaces the removed aggregate /api/state call.
  const settingQuery = useQuery({ queryKey: ["settings"], queryFn: () => apiJson<BuyerSetting>("/api/settings") });
  const paramsQuery = useQuery({ queryKey: ["params"], queryFn: () => apiJson<GeneralParams>("/api/params") });
  const streetsQuery = useQuery({ queryKey: ["streets"], queryFn: () => apiJson<StreetProfile[]>("/api/streets") });
  const pprQuery = useQuery({ queryKey: ["ppr"], queryFn: () => apiJson<PprComparable[]>("/api/ppr") });
  const listingsQuery = useQuery({ queryKey: ["listings"], queryFn: () => apiJson<Listing[]>("/api/listings") });
  const lastBackupQuery = useQuery({ queryKey: ["lastBackup"], queryFn: () => apiJson<{ lastBackupAt: string }>("/api/last-backup") });

  const setting = settingQuery.data ?? null;
  const params = paramsQuery.data ?? null;
  const streets = streetsQuery.data ?? [];
  const ppr = pprQuery.data ?? [];
  const listings = listingsQuery.data ?? [];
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
  const evaluations = listings
    .map((item) => {
      const street = streets.find((candidate) => candidate.selectKey === item.streetKey) ?? streets[0];
      return { listing: item, street, evaluation: evaluateListing(item, street, setting, params, ppr, lang) };
    })
    .filter((item) => item.street);
  const draftStreet = streets.find((item) => item.selectKey === draft.streetKey) ?? streets[0];
  const draftEvaluation = draftStreet ? evaluateListing(draft, draftStreet, setting, params, ppr, lang) : null;

  return (
    <I18nContext.Provider value={t}>
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-4 p-3 sm:p-5">
      <header className="flex flex-col gap-3 rounded-lg bg-paper/95 p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-moss">{t.header.brand}</p>
          <h1 className="text-2xl font-bold tracking-normal sm:text-3xl">{t.header.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink/70">
            {t.header.subtitle}
          </p>
        </div>
        <div className="flex items-end gap-2">
          <ScenarioSwitch setting={setting} onChange={async (next) => updateSetting(next, setSetting)} />
          <button className="btn" onClick={() => changeLang(lang === "en" ? "zh" : "en")}>{t.langName}</button>
        </div>
      </header>

      <nav className="grid grid-cols-4 gap-2 rounded-lg bg-paper/95 p-2 shadow-sm sm:grid-cols-7">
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

      {tab === "dashboard" && (
        <Dashboard
          setting={setting}
          budget={dashboardBudget}
          listings={evaluations}
          lastBackupAt={lastBackupAt}
          onNew={() => {
            setDraft(emptyListing());
            setTab("listing");
          }}
        />
      )}
      {tab === "streets" && (
        <Streets
          filter={streetFilter}
          setFilter={setStreetFilter}
          onSaveStreet={persistStreet}
          onPick={(streetKey) => {
            setDraft({ ...draft, streetKey });
            setTab("listing");
          }}
        />
      )}
      {tab === "listing" && draftEvaluation && (
        <ListingEditor
          draft={draft}
          setDraft={setDraft}
          streets={streets}
          ppr={ppr}
          evaluation={draftEvaluation}
          onSave={persistListing}
          onDelete={removeListing}
          onFresh={() => setDraft(emptyListing())}
        />
      )}
      {tab === "flags" && <Flags evaluations={evaluations} onStatusChange={persistListing} />}
      {tab === "watchlist" && <Watchlist evaluations={evaluations} onEdit={(listing) => { setDraft(listing); setTab("listing"); }} />}
      {tab === "settings" && (
        <SettingsPanel
          setting={setting}
          params={params}
          onSaveSetting={async (next) => updateSetting(next, setSetting)}
          onSaveParams={async (next) => {
            await apiJson<GeneralParams>("/api/params", {
              method: "PUT",
              body: JSON.stringify(next)
            });
            setParams(next);
          }}
        />
      )}
      {tab === "data" && (
        <DataPanel
          listings={listings}
          streets={streets}
          ppr={ppr}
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

function Dashboard({
  setting,
  budget,
  listings,
  lastBackupAt,
  onNew
}: {
  setting: BuyerSetting;
  budget: ReturnType<typeof calculateBudget>;
  listings: Array<{ listing: Listing; evaluation: ReturnType<typeof evaluateListing> }>;
  lastBackupAt: string;
  onNew: () => void;
}) {
  const t = useT();
  const d = t.dashboard;
  const [probePrice, setProbePrice] = useState(String(Math.round(budget.comfortablePrice)));
  useEffect(() => {
    setProbePrice(String(Math.round(budget.comfortablePrice)));
  }, [setting.activeScenario, budget.comfortablePrice]);
  const scenario = activeScenario(setting);
  const probeBudget = calculateBudget(scenario, Number(probePrice || 0));
  const transactionCosts = scenario.legalAndClosingCost + scenario.surveyCost + scenario.movingCost + scenario.furnitureBudget;
  const probePriceValue = Number(probePrice || 0);
  const probeLoan = Math.min(scenario.aipLoan, probePriceValue * scenario.maxLtv);
  const probeDeposit = Math.max(0, probePriceValue - probeLoan);
  const openFlags = listings.flatMap((item) => item.evaluation.flags.filter((flag) => item.listing.flagStatus[flag.id] !== "accepted"));
  return (
    <section className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
      <div className="panel">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">{d.title}</h2>
            <p className="text-sm text-ink/65">{d.currentScenario}: {t.scenarios[scenario.key]}</p>
          </div>
          <button className="btn btn-primary" onClick={onNew}>
            <Plus size={18} /> {d.newViewing}
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <ExplainedMetric
            label={d.loanLimit}
            value={money.format(budget.loanLimit)}
            detail={d.loanLimitDetail(money.format(scenario.aipLoan), percent.format(scenario.maxLtv), money.format(budget.loanLimit))}
          />
          <ExplainedMetric
            label={d.cashLimit}
            value={money.format(budget.cashLimit)}
            detail={d.cashLimitDetail(money.format(scenario.savings), money.format(transactionCosts), money.format(scenario.targetCashBuffer), percent.format(1 - scenario.maxLtv), percent.format(scenario.stampDutyRate), money.format(budget.cashLimit))}
          />
          <ExplainedMetric
            label={d.absoluteLimit}
            value={money.format(budget.absoluteLimit)}
            detail={d.absoluteLimitDetail(money.format(budget.loanLimit), money.format(budget.cashLimit), money.format(budget.absoluteLimit))}
          />
          <ExplainedMetric
            label={d.comfortablePrice}
            value={money.format(budget.comfortablePrice)}
            detail={d.comfortableDetail(money.format(budget.absoluteLimit), money.format(scenario.stretchAmount), money.format(budget.comfortablePrice))}
          />
        </div>
        <div className="mt-4 grid gap-3 rounded-md bg-white p-3 sm:grid-cols-[1fr_1fr_1fr]">
          <NumberField label={d.probePriceLabel} value={probePrice} onChange={setProbePrice} />
          <ExplainedMetric
            label={d.remainingCashForecast}
            value={money.format(probeBudget.remainingCashAtPrice)}
            detail={d.remainingCashDetail(money.format(scenario.savings), money.format(transactionCosts), money.format(probePriceValue * scenario.stampDutyRate), money.format(probeDeposit), money.format(probeBudget.remainingCashAtPrice), money.format(probeLoan))}
          />
          <ExplainedMetric
            label={d.budgetStatus}
            value={probeBudget.status}
            detail={d.budgetStatusDetail(money.format(budget.comfortablePrice), scenario.key === "stretch" ? "Stretch" : "Within limit", money.format(budget.absoluteLimit))}
          />
        </div>
        <div className="mt-4 rounded-md bg-moss/10 p-3 text-sm text-ink/75">
          {d.cashNote}
        </div>
      </div>
      <aside className="panel">
        <h2 className="text-xl font-bold">{d.recentStatus}</h2>
        <div className="mt-4 grid gap-3">
          <Metric label={d.viewings} value={d.countListings(listings.length)} />
          <Metric label={d.openFlags} value={d.countFlags(openFlags.length)} />
          <Metric label={d.lastBackup} value={lastBackupAt ? new Date(lastBackupAt).toLocaleString() : d.neverBackedUp} />
        </div>
      </aside>
    </section>
  );
}

function Streets({
  filter,
  setFilter,
  onSaveStreet,
  onPick
}: {
  filter: { region: string; grade: string; beds: string; maxBudget: string };
  setFilter: (value: { region: string; grade: string; beds: string; maxBudget: string }) => void;
  onSaveStreet: (street: StreetProfile) => Promise<void>;
  onPick: (streetKey: string) => void;
}) {
  const t = useT();
  const s = t.streets;
  const [selectedKey, setSelectedKey] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [page, setPage] = useState(1);
  const [streetPage, setStreetPage] = useState<StreetListResult>({ items: [], total: 0, page: 1, pageSize: 8 });
  const [selectedPpr, setSelectedPpr] = useState<PprComparable[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const selectedStreet = streetPage.items.find((street) => street.selectKey === selectedKey) ?? streetPage.items[0];
  const totalPages = Math.max(1, Math.ceil(streetPage.total / streetPage.pageSize));
  const pageStart = streetPage.total === 0 ? 0 : (streetPage.page - 1) * streetPage.pageSize + 1;
  const pageEnd = Math.min(streetPage.total, streetPage.page * streetPage.pageSize);

  async function loadStreetPage(nextPage = page) {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        region: filter.region,
        grade: filter.grade,
        beds: filter.beds,
        maxBudget: filter.maxBudget,
        page: String(nextPage),
        pageSize: "8"
      });
      const next = await apiJson<StreetListResult>(`/api/streets?${params.toString()}`);
      setStreetPage(next);
      setPage(next.page);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : s.loadFailed);
    } finally {
      setLoading(false);
    }
  }

  function updateFilter(patch: Partial<typeof filter>) {
    setPage(1);
    setFilter({ ...filter, ...patch });
  }

  async function saveStreetNotes(street: StreetProfile) {
    await onSaveStreet(street);
    await loadStreetPage(streetPage.page);
  }

  useEffect(() => {
    void loadStreetPage(page);
  }, [filter.region, filter.grade, filter.beds, filter.maxBudget, page]);

  useEffect(() => {
    if (!selectedStreet) return;
    setSelectedKey(selectedStreet.selectKey);
    setNotesDraft(selectedStreet.buyerNotes);
  }, [selectedStreet?.selectKey, selectedStreet?.buyerNotes]);

  useEffect(() => {
    if (!selectedStreet) {
      setSelectedPpr([]);
      return;
    }
    void apiJson<PprComparable[]>(`/api/ppr?streetKey=${encodeURIComponent(selectedStreet.selectKey)}&limit=6`)
      .then(setSelectedPpr)
      .catch(() => setSelectedPpr([]));
  }, [selectedStreet?.selectKey]);

  return (
    <section className="grid gap-4">
      <div className="panel grid gap-3 sm:grid-cols-4">
        <Select label={s.region} value={filter.region} options={["All", "Coosan", "East Bank", "West Bank", "Monksland", "Other"]} onChange={(region) => updateFilter({ region })} />
        <Select label={s.minGrade} value={filter.grade} options={["S", "A", "B", "C", "Watch"]} onChange={(grade) => updateFilter({ grade })} />
        <Select label={s.bedBand} value={filter.beds} options={["3", "4"]} onChange={(beds) => updateFilter({ beds })} />
        <NumberField label={s.maxBand} value={filter.maxBudget} onChange={(maxBudget) => updateFilter({ maxBudget })} />
      </div>
      <div className="panel flex flex-col gap-3 text-sm text-ink/70 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {loading ? s.loading : s.showing(pageStart, pageEnd, streetPage.total)}
          {error && <span className="ml-2 text-clay">{error}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button className="btn" disabled={loading || streetPage.page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>{s.prev}</button>
          <span className="min-w-16 text-center">{streetPage.page} / {totalPages}</span>
          <button className="btn" disabled={loading || streetPage.page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))}>{s.next}</button>
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-[0.78fr_1.22fr]">
        <div className="grid content-start gap-3">
        {streetPage.items.map((street) => (
          <article key={street.selectKey} className={`panel cursor-pointer ${selectedStreet?.selectKey === street.selectKey ? "ring-2 ring-moss" : ""}`} onClick={() => setSelectedKey(street.selectKey)}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold">{street.name}</h3>
                <p className="text-sm text-ink/65">{street.region} · {street.streetGrade} · {street.commuteMinutes} {s.minutes}</p>
              </div>
              <button className="btn" onClick={(event) => { event.stopPropagation(); onPick(street.selectKey); }}>{s.useForViewing}</button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <Metric label={s.guard3} value={`${money.format(street.bed3Low)}-${money.format(street.bed3High)}`} />
              <Metric label={s.guard4} value={`${money.format(street.bed4Low)}-${money.format(street.bed4High)}`} />
              <Metric label={s.locationCommute} value={`${street.locationScore}/5 · ${street.commuteScore}/5`} />
              <Metric label={s.newBuildCompare} value={street.newBuildCompare} />
            </div>
            <p className="mt-3 text-sm text-ink/70">{street.planningRiskDetail}</p>
            <ul className="mt-3 space-y-1 text-sm text-ink/75">
              {street.checklist.map((item) => <li key={item}>· {item}</li>)}
            </ul>
          </article>
        ))}
        {!loading && streetPage.items.length === 0 && <div className="panel text-sm text-ink/70">{s.noStreets}</div>}
        </div>
        {selectedStreet && (
          <article className="panel">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-xl font-bold">{selectedStreet.name}</h2>
                <p className="text-sm text-ink/65">
                  {selectedStreet.streetGrade} {s.grade} · {selectedStreet.region} · {s.lastReviewed} {selectedStreet.lastReviewedAt}
                </p>
              </div>
              <button className="btn btn-primary" onClick={() => onPick(selectedStreet.selectKey)}>{s.useForViewing}</button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Metric label={s.band3RefArea} value={`${money.format(selectedStreet.bed3Low)}-${money.format(selectedStreet.bed3High)} · ${selectedStreet.bed3RefSqm} m²`} />
              <Metric label={s.band4RefArea} value={`${money.format(selectedStreet.bed4Low)}-${money.format(selectedStreet.bed4High)} · ${selectedStreet.bed4RefSqm} m²`} />
              <Metric label={s.newBuildCompare} value={selectedStreet.newBuildCompare} />
              <Metric label={s.evidenceStrength} value={selectedStreet.evidenceStrength} />
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Metric label={s.typicalEra} value={selectedStreet.typicalBuildEra.join(" / ")} />
              <Metric label={s.typicalBer} value={selectedStreet.typicalBER.join(" / ")} />
              <Metric label={s.gardenCommute} value={`${selectedStreet.typicalGarden} · ${selectedStreet.commuteScore}/5`} />
              <Metric label={s.parking} value={s.parkingValue} />
            </div>

            <div className="mt-4 rounded-md bg-white p-3 text-sm">
              <h3 className="font-bold">{s.planningAndRoads}</h3>
              <p className="mt-1 text-ink/70">{s.riskTags}: {selectedStreet.planningRisk.join(" / ")}</p>
              <p className="mt-1 text-ink/75">{selectedStreet.planningRiskDetail || s.noPlanning}</p>
            </div>

            <div className="mt-4 rounded-md bg-white p-3 text-sm">
              <h3 className="font-bold">{s.pprCompare}</h3>
              <div className="mt-2 grid gap-2">
                {selectedPpr.map((item) => (
                  <div key={item.id} className="rounded-md border border-ink/10 p-2">
                    <div className="font-semibold">{item.address}</div>
                    <div className="text-ink/65">{item.date} · {money.format(item.price)} · {item.bedrooms} {s.beds}</div>
                  </div>
                ))}
                {selectedPpr.length === 0 && <p className="text-ink/70">{s.noPpr}</p>}
              </div>
            </div>

            <label className="field mt-4">
              <span className="label">{s.buyerNotes}</span>
              <textarea className="input min-h-24" value={notesDraft} onChange={(event) => setNotesDraft(event.target.value)} />
            </label>
            <button className="btn" onClick={() => void saveStreetNotes({ ...selectedStreet, buyerNotes: notesDraft, lastReviewedAt: new Date().toISOString().slice(0, 10) })}>
              <Save size={18} /> {s.saveNotes}
            </button>

            <div className="mt-4 rounded-md bg-moss/10 p-3 text-sm">
              <h3 className="font-bold">{s.mustCheck}</h3>
              <ul className="mt-2 space-y-1 text-ink/75">
                {selectedStreet.checklist.map((item) => <li key={item}>· {item}</li>)}
              </ul>
            </div>
          </article>
        )}
      </div>
    </section>
  );
}

function ListingEditor({
  draft,
  setDraft,
  streets,
  ppr,
  evaluation,
  onSave,
  onDelete,
  onFresh
}: {
  draft: Listing;
  setDraft: (listing: Listing) => void;
  streets: StreetProfile[];
  ppr: PprComparable[];
  evaluation: ReturnType<typeof evaluateListing>;
  onSave: (listing: Listing) => void;
  onDelete: (id: string) => void;
  onFresh: () => void;
}) {
  const t = useT();
  const l = t.listing;
  const streetPpr = ppr.filter((item) => item.streetKey === draft.streetKey);
  const visibleStreetPpr = streetPpr.slice(0, 10);
  const update = (patch: Partial<Listing>) => setDraft({ ...draft, ...patch });
  const needsRejectedReason = ["Lost", "Withdrawn", "Not pursuing"].includes(draft.offerStatus);
  const [scraping, setScraping] = useState(false);
  const [scrapeError, setScrapeError] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [pastedHtml, setPastedHtml] = useState("");
  const runScrape = async (payload: { url?: string; html?: string }) => {
    setScraping(true);
    setScrapeError("");
    try {
      const patch = await apiJson<Partial<Listing>>("/api/scrape", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const streetKey = patch.address ? matchStreetKey(patch.address, streets) : undefined;
      update(streetKey ? { ...patch, streetKey } : patch);
      return true;
    } catch {
      setScrapeError(l.scrapeError);
      return false;
    } finally {
      setScraping(false);
    }
  };
  const handleScrape = () => {
    const url = (draft.listingUrl ?? "").trim();
    if (!url) {
      setScrapeError(l.scrapeNeedsUrl);
      return;
    }
    void runScrape({ url });
  };
  const handlePasteParse = async () => {
    if (!pastedHtml.trim()) {
      setScrapeError(l.pasteNeedsHtml);
      return;
    }
    if (await runScrape({ html: pastedHtml })) {
      setShowPaste(false);
      setPastedHtml("");
    }
  };
  return (
    <section className="grid gap-4 lg:grid-cols-[1fr_0.85fr]">
      <form className="panel grid gap-3" onSubmit={(event) => { event.preventDefault(); void onSave(draft); }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">{l.title}</h2>
          <div className="flex gap-2">
            <button type="button" className="btn" onClick={onFresh}><Plus size={18} /> {l.newRecord}</button>
            <button type="button" className="btn text-clay" onClick={() => void onDelete(draft.id)}><Trash2 size={18} /> {l.delete}</button>
            <button className="btn btn-primary" disabled={needsRejectedReason && draft.rejectedReasons.length === 0}>
              <Save size={18} /> {l.save}
            </button>
          </div>
        </div>
        {needsRejectedReason && draft.rejectedReasons.length === 0 && (
          <p className="rounded-md bg-clay/15 p-3 text-sm text-clay">{l.reasonRequired}</p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={l.address} value={draft.address} onChange={(address) => update({ address })} />
          <div className="field">
            <span className="label">{l.url}</span>
            <div className="flex gap-2">
              <input className="input flex-1" type="text" value={draft.listingUrl ?? ""} onChange={(event) => update({ listingUrl: event.target.value })} />
              <button type="button" className="btn" onClick={handleScrape} disabled={scraping}>
                <Download size={18} /> {scraping ? l.scraping : l.scrape}
              </button>
            </div>
            {scrapeError && <span className="mt-1 text-sm text-clay">{scrapeError}</span>}
            <button type="button" className="mt-1 self-start text-sm text-ink/60 underline" onClick={() => setShowPaste((value) => !value)}>
              {l.pasteToggle}
            </button>
            {showPaste && (
              <div className="mt-2 grid gap-2">
                <textarea className="input min-h-24" value={pastedHtml} placeholder={l.pastePlaceholder} onChange={(event) => setPastedHtml(event.target.value)} />
                <button type="button" className="btn self-start" onClick={() => void handlePasteParse()} disabled={scraping}>
                  <Download size={18} /> {scraping ? l.scraping : l.pasteParse}
                </button>
              </div>
            )}
          </div>
          <Select label={l.street} value={draft.streetKey} options={streets.map((street) => street.selectKey)} labels={Object.fromEntries(streets.map((street) => [street.selectKey, street.name]))} onChange={(streetKey) => update({ streetKey })} />
          <TextField label={l.date} type="date" value={draft.visitDate} onChange={(visitDate) => update({ visitDate })} />
          <NumberField label={l.price} value={String(draft.listingPrice || "")} onChange={(value) => update({ listingPrice: Number(value || 0) })} />
          <Select label={l.bedrooms} value={String(draft.bedrooms)} options={optionSets.bedrooms} onChange={(value) => update({ bedrooms: value === "unknown" ? "unknown" : Number(value) as Listing["bedrooms"] })} />
          <NumberField label={l.bathrooms} value={draft.bathrooms ? String(draft.bathrooms) : ""} placeholder={l.areaPlaceholder} onChange={(value) => update({ bathrooms: value ? Number(value) : undefined })} />
          <Select label={l.propertyType} value={draft.propertyType} options={optionSets.propertyType} onChange={(propertyType) => update({ propertyType })} />
          <NumberField label={l.area} value={draft.sqm ? String(draft.sqm) : ""} placeholder={l.areaPlaceholder} onChange={(value) => update({ sqm: value ? Number(value) : undefined })} />
          <Select label={l.ber} value={draft.ber} options={optionSets.ber} onChange={(ber) => update({ ber })} />
          <Select label={l.heating} value={draft.heating} options={optionSets.heating} onChange={(heating) => update({ heating })} />
          <Select label={l.renovation} value={draft.renovation} options={optionSets.renovation} onChange={(renovation) => update({ renovation })} />
          <Select label={l.garden} value={draft.garden} options={optionSets.garden} onChange={(garden) => update({ garden })} />
          <Select label={l.orientation} value={draft.gardenOrientation} options={optionSets.orientation} onChange={(gardenOrientation) => update({ gardenOrientation })} />
          <Select label={l.parking} value={draft.parking} options={optionSets.parking} onChange={(parking) => update({ parking })} />
          <Select label={l.light} value={draft.light} options={optionSets.impression} onChange={(light) => update({ light })} />
          <Select label={l.noise} value={draft.noise} options={optionSets.noise} onChange={(noise) => update({ noise })} />
          <Select label={l.neighbour} value={draft.neighbourImpression} options={["unknown", "positive", "neutral", "concern"]} onChange={(neighbourImpression) => update({ neighbourImpression })} />
          <Select label={l.layout} value={String(draft.layoutScore)} options={["unknown", "1", "2", "3", "4", "5"]} onChange={(value) => update({ layoutScore: value === "unknown" ? "unknown" : Number(value) as Listing["layoutScore"] })} />
          <Select label={l.resale} value={String(draft.resaleScore)} options={["unknown", "1", "2", "3", "4", "5"]} onChange={(value) => update({ resaleScore: value === "unknown" ? "unknown" : Number(value) as Listing["resaleScore"] })} />
          <Select label={l.planning} value={draft.planningRisk} options={optionSets.planning} onChange={(planningRisk) => update({ planningRisk })} />
          <NumberField label={l.repair} value={draft.repairCost ? String(draft.repairCost) : ""} placeholder={l.repairPlaceholder} onChange={(value) => update({ repairCost: value ? Number(value) : undefined })} />
          <NumberField label={l.daysOnMarket} value={draft.daysOnMarket ? String(draft.daysOnMarket) : ""} placeholder={l.areaPlaceholder} onChange={(value) => update({ daysOnMarket: value ? Number(value) : undefined })} />
          <Select label={l.heat} value={draft.viewingHeat} options={optionSets.heat} onChange={(viewingHeat) => update({ viewingHeat })} />
          <Select label={l.status} value={draft.offerStatus} options={optionSets.status} onChange={(offerStatus) => update({ offerStatus })} />
        </div>
        {needsRejectedReason && (
          <CheckboxGroup
            label={l.rejectedReasons}
            values={draft.rejectedReasons}
            options={optionSets.rejectedReasons}
            labels={t.rejectedReasons}
            onChange={(rejectedReasons) => update({ rejectedReasons })}
          />
        )}
        <Checklist listing={draft} onChange={update} />
        <label className="field">
          <span className="label">{l.description}</span>
          <textarea className="input min-h-28" value={draft.description ?? ""} onChange={(event) => update({ description: event.target.value })} />
        </label>
        <label className="field">
          <span className="label">{l.personalNotes}</span>
          <textarea className="input min-h-28" value={draft.personalNotes ?? ""} onChange={(event) => update({ personalNotes: event.target.value })} />
        </label>
      </form>
      <aside className="grid gap-4">
        <EvaluationCard evaluation={evaluation} />
        <div className="panel">
          <h3 className="text-lg font-bold">{l.pprCompare}</h3>
          {streetPpr.length < 3 && <p className="mt-2 rounded-md bg-clay/15 p-2 text-sm text-clay">{l.pprInsufficient}</p>}
          {streetPpr.length > 10 && <p className="mt-2 text-sm text-ink/60">{l.pprShowingRecent(streetPpr.length)}</p>}
          <div className="mt-3 grid gap-2">
            {visibleStreetPpr.map((item) => (
              <div key={item.id} className="rounded-md border border-ink/10 bg-white p-3 text-sm">
                <div className="font-semibold">{item.address}</div>
                <div className="text-ink/65">{item.date} · {money.format(item.price)} · {item.bedrooms} {l.beds}</div>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </section>
  );
}

function EvaluationCard({ evaluation }: { evaluation: ReturnType<typeof evaluateListing> }) {
  const t = useT();
  const e = t.evaluation;
  return (
    <div className="panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">{e.conclusion}: {evaluation.conclusion}</h3>
          <p className="text-sm text-ink/70">{e.score} {evaluation.score} / 100 · {e.grade} {evaluation.grade}</p>
        </div>
        <span className={`rounded-md px-2 py-1 text-sm font-bold ${evaluation.budget.status === "Over budget" ? "bg-clay/15 text-clay" : "bg-moss/15 text-moss"}`}>
          {evaluation.budget.status}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Metric label={e.streetReferencePrice} value={money.format(evaluation.streetReferencePrice)} />
        <Metric label={e.valuationAnchor} value={e.valuationAnchorLabels[evaluation.valuationAnchor]} />
        <Metric label={e.modelFairPrice} value={money.format(evaluation.modelFairPrice)} />
        <Metric
          label={e.pprReferencePrice}
          value={evaluation.pprReferencePrice === null ? "n/a" : `${money.format(evaluation.pprReferencePrice)} · n=${evaluation.pprUsedCount} · w=${evaluation.pprWeight.toFixed(1)}`}
        />
        <Metric label={e.propertyAdjustment} value={money.format(evaluation.propertyAdjustment)} />
        <Metric label={e.probePrice} value={money.format(evaluation.probePrice)} />
        <Metric label={e.suggestedMaxPrice} value={money.format(evaluation.suggestedMaxPrice)} />
        <Metric label={e.remainingCash} value={money.format(evaluation.budget.remainingCashAtPrice)} />
      </div>
      <div className="mt-3 rounded-md bg-white p-3 text-sm">
        <p><strong>{e.reasons}: </strong>{evaluation.reasons}</p>
        <p className="mt-1"><strong>{e.nextStep}: </strong>{evaluation.nextStep}</p>
      </div>
      <div className="mt-3 grid gap-2">
        {evaluation.flags.map((flag) => <FlagPill key={flag.id} flag={flag} />)}
      </div>
    </div>
  );
}

function Flags({
  evaluations,
  onStatusChange
}: {
  evaluations: Array<{ listing: Listing; evaluation: ReturnType<typeof evaluateListing> }>;
  onStatusChange: (listing: Listing) => void;
}) {
  const t = useT();
  const f = t.flags;
  const [severity, setSeverity] = useState("All");
  const rows = evaluations.flatMap(({ listing, evaluation }) =>
    evaluation.flags.map((flagItem) => ({ listing, flag: flagItem }))
  ).filter((row) => severity === "All" || row.flag.severity === severity);
  return (
    <section className="grid gap-4">
      <div className="panel flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{f.title}</h2>
        <Select label={f.filter} value={severity} options={["All", "Critical", "High", "Medium", "Info"]} onChange={setSeverity} />
      </div>
      <div className="grid gap-3">
        {rows.map(({ listing, flag }) => (
          <article key={`${listing.id}-${flag.id}`} className="panel">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm text-ink/65">{listing.address || f.unnamed}</p>
                <FlagPill flag={flag} />
                <p className="mt-2 text-sm text-ink/75">{flag.action}</p>
              </div>
              <Select
                label={f.status}
                value={listing.flagStatus[flag.id] ?? "unverified"}
                options={["unverified", "verified", "accepted", "abandoned"]}
                labels={f.statusLabels}
                onChange={(value) => onStatusChange({ ...listing, flagStatus: { ...listing.flagStatus, [flag.id]: value as Listing["flagStatus"][string] } })}
              />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Watchlist({
  evaluations,
  onEdit
}: {
  evaluations: Array<{ listing: Listing; street: StreetProfile; evaluation: ReturnType<typeof evaluateListing> }>;
  onEdit: (listing: Listing) => void;
}) {
  const t = useT();
  const w = t.watchlist;
  const gradeRank: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
  const shortlist = [...evaluations].sort((a, b) => {
    const gradeDelta = gradeRank[a.evaluation.grade] - gradeRank[b.evaluation.grade];
    return gradeDelta || b.evaluation.score - a.evaluation.score || b.listing.visitDate.localeCompare(a.listing.visitDate);
  });
  return (
    <section className="grid gap-3">
      {shortlist.map(({ listing, street, evaluation }) => (
        <article key={listing.id} className="panel">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-lg font-bold">{listing.address || w.unnamed}</h3>
              <p className="text-sm text-ink/65">{street.name} · {money.format(listing.listingPrice)} · {evaluation.grade} / {evaluation.score}</p>
              <p className="mt-2 text-sm text-ink/75">{evaluation.reasons}</p>
              {listing.rejectedReasons.length > 0 && <p className="mt-2 text-sm text-clay">{w.droppedReasons}: {listing.rejectedReasons.map((reason) => t.rejectedReasons[reason as keyof typeof t.rejectedReasons] ?? reason).join(t.valuation.reasonJoin)}</p>}
            </div>
            <button className="btn" onClick={() => onEdit(listing)}>{w.open}</button>
          </div>
        </article>
      ))}
      {shortlist.length === 0 && <div className="panel text-sm text-ink/70">{w.empty}</div>}
    </section>
  );
}

function SettingsPanel({
  setting,
  params,
  onSaveSetting,
  onSaveParams
}: {
  setting: BuyerSetting;
  params: GeneralParams;
  onSaveSetting: (setting: BuyerSetting) => void;
  onSaveParams: (params: GeneralParams) => void;
}) {
  const t = useT();
  const c = t.settings;
  const weights = normalizedWeights(setting.preferences);
  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <div className="panel grid gap-3">
        <h2 className="text-xl font-bold">{c.preferenceSliders}</h2>
        {Object.entries(setting.preferences).map(([key, value]) => (
          <label key={key} className="field">
            <span className="label">{key} · {c.normalizedWeight} {Math.round(weights[key as keyof typeof weights])}%</span>
            <input
              className="accent-moss"
              type="range"
              min={0}
              max={5}
              value={value}
              onChange={(event) => onSaveSetting({ ...setting, preferences: { ...setting.preferences, [key]: Number(event.target.value) } })}
            />
          </label>
        ))}
      </div>
      <div className="panel grid gap-3">
        <h2 className="text-xl font-bold">{c.hardRulesTitle}</h2>
        <Select label={c.minBer} value={setting.hardRules.minBer} options={["A", "B", "C", "D", "E", "F", "G"]} onChange={(minBer) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minBer: minBer as BuyerSetting["hardRules"]["minBer"] } })} />
        <Select label={c.minBedrooms} value={String(setting.hardRules.minBedrooms)} options={["2", "3", "4", "5"]} onChange={(value) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minBedrooms: Number(value) as BuyerSetting["hardRules"]["minBedrooms"] } })} />
        <Select label={c.minGarden} value={setting.hardRules.minGarden} options={["very_small", "small", "medium", "large", "very_large"]} onChange={(minGarden) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minGarden: minGarden as BuyerSetting["hardRules"]["minGarden"] } })} />
        <NumberField label={c.repairThreshold} value={String(setting.hardRules.repairRedFlagThreshold)} onChange={(value) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, repairRedFlagThreshold: Number(value || 0) } })} />
        <NumberField label={c.sqmAdjust} value={String(params.sqmAdjustPerUnit)} onChange={(value) => onSaveParams({ ...params, sqmAdjustPerUnit: Number(value || 0) })} />
        <NumberField label={c.probeDiscount} value={String(params.probePriceDiscount)} onChange={(value) => onSaveParams({ ...params, probePriceDiscount: Number(value || 0) })} />
        <NumberField label={c.maxElasticity} value={String(params.maxPriceElasticity)} onChange={(value) => onSaveParams({ ...params, maxPriceElasticity: Number(value || 0) })} />
      </div>
      <div className="panel grid gap-3 lg:col-span-2">
        <h2 className="text-xl font-bold">{c.scenariosTitle}</h2>
        <div className="grid gap-3 lg:grid-cols-3">
          {setting.scenarios.map((scenario) => (
            <div key={scenario.key} className="rounded-md border border-ink/10 bg-white p-3">
              <h3 className="font-bold">{t.scenarios[scenario.key]}</h3>
              <NumberField label={c.aip} value={String(scenario.aipLoan)} onChange={(value) => saveScenario(setting, scenario.key, { aipLoan: Number(value || 0) }, onSaveSetting)} />
              <NumberField label={c.savings} value={String(scenario.savings)} onChange={(value) => saveScenario(setting, scenario.key, { savings: Number(value || 0) }, onSaveSetting)} />
              <NumberField label={c.cashBuffer} value={String(scenario.targetCashBuffer)} onChange={(value) => saveScenario(setting, scenario.key, { targetCashBuffer: Number(value || 0) }, onSaveSetting)} />
              <NumberField label={c.stretchAmount} value={String(scenario.stretchAmount)} onChange={(value) => saveScenario(setting, scenario.key, { stretchAmount: Number(value || 0) }, onSaveSetting)} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function DataPanel({
  listings,
  streets,
  ppr,
  lastBackupAt,
  onRefresh,
  onSaveStreet,
  onDeleteStreet,
  onSavePpr,
  onDeletePpr
}: {
  listings: Listing[];
  streets: StreetProfile[];
  ppr: PprComparable[];
  lastBackupAt: string;
  onRefresh: () => void;
  onSaveStreet: (street: StreetProfile) => void;
  onDeleteStreet: (selectKey: string) => void;
  onSavePpr: (item: PprComparable) => void;
  onDeletePpr: (id: string) => void;
}) {
  const t = useT();
  const dp = t.data;
  const [mode, setMode] = useState<"replace" | "merge">("merge");
  const [streetDraft, setStreetDraft] = useState<StreetProfile>(() => emptyStreet());
  const [pprDraft, setPprDraft] = useState<PprComparable>(() => emptyPpr(streets[0]?.selectKey ?? ""));
  const [streetQuery, setStreetQuery] = useState("");
  const [streetMatches, setStreetMatches] = useState<StreetProfile[]>([]);
  const [pprQuery, setPprQuery] = useState("");
  const [pprMatches, setPprMatches] = useState<PprComparable[]>([]);
  const [pprStreetQuery, setPprStreetQuery] = useState("");
  const [pprStreetMatches, setPprStreetMatches] = useState<StreetProfile[]>([]);

  async function handleExport() {
    const backup = await exportBackup();
    downloadJson(`athlone-home-assistant-${backup.exportedAt.slice(0, 10)}.json`, backup);
    await onRefresh();
  }
  async function handleImport(file: File | undefined) {
    if (!file) return;
    const parsed = JSON.parse(await file.text());
    await importBackup(parsed, mode);
    await onRefresh();
  }
  async function searchStreetDrafts(query: string) {
    setStreetQuery(query);
    if (query.trim().length < 2) {
      setStreetMatches([]);
      return;
    }
    setStreetMatches(await apiJson<StreetProfile[]>(`/api/streets?q=${encodeURIComponent(query)}&limit=10`));
  }
  async function searchPprDrafts(query: string) {
    setPprQuery(query);
    if (query.trim().length < 2) {
      setPprMatches([]);
      return;
    }
    setPprMatches(await apiJson<PprComparable[]>(`/api/ppr?q=${encodeURIComponent(query)}&limit=10`));
  }
  async function searchPprStreets(query: string) {
    setPprStreetQuery(query);
    if (query.trim().length < 2) {
      setPprStreetMatches([]);
      return;
    }
    setPprStreetMatches(await apiJson<StreetProfile[]>(`/api/streets?q=${encodeURIComponent(query)}&limit=10`));
  }
  return (
    <section className="grid gap-4">
      <div className="panel grid gap-4">
        <h2 className="text-xl font-bold">{dp.title}</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <Metric label={dp.viewings} value={dp.count(listings.length)} />
          <Metric label={dp.streets} value={dp.count(streets.length)} />
          <Metric label={dp.pprSamples} value={dp.count(ppr.length)} />
          <Metric label={dp.lastBackup} value={lastBackupAt ? new Date(lastBackupAt).toLocaleString() : dp.neverBackedUp} />
        </div>
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-primary" onClick={() => void handleExport()}><Download size={18} /> {dp.exportJson}</button>
          <Select label={dp.importMode} value={mode} options={["merge", "replace"]} labels={dp.modeLabels} onChange={(value) => setMode(value as "replace" | "merge")} />
          <label className="btn cursor-pointer">
            <Upload size={18} /> {dp.importJson}
            <input className="hidden" type="file" accept="application/json" onChange={(event) => void handleImport(event.target.files?.[0])} />
          </label>
        </div>
        <p className="text-sm text-ink/70">{dp.storageNote}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <form
          className="panel grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void onSaveStreet({ ...streetDraft, lastReviewedAt: new Date().toISOString().slice(0, 10) });
          }}
        >
          <h2 className="text-xl font-bold">{dp.streetCrud}</h2>
          <SearchPicker
            label={dp.searchLoadStreet}
            value={streetQuery}
            placeholder={dp.searchStreetPlaceholder}
            onChange={(value) => void searchStreetDrafts(value)}
            results={streetMatches}
            render={(street) => `${street.name || street.selectKey} · ${street.region} · ${street.streetGrade}`}
            onPick={(street) => {
              setStreetDraft(street);
              setStreetQuery(street.name || street.selectKey);
              setStreetMatches([]);
            }}
          />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <TextField label={dp.key} value={streetDraft.selectKey} onChange={(selectKey) => setStreetDraft({ ...streetDraft, selectKey })} required />
            <TextField label={dp.name} value={streetDraft.name} onChange={(name) => setStreetDraft({ ...streetDraft, name })} required />
            <Select label={t.streets.region} value={streetDraft.region} options={["Coosan", "East Bank", "West Bank", "Monksland", "Other"]} onChange={(region) => setStreetDraft({ ...streetDraft, region: region as StreetProfile["region"] })} />
            <Select label={dp.grade} value={streetDraft.streetGrade} options={["S", "A", "B", "C", "Watch"]} onChange={(streetGrade) => setStreetDraft({ ...streetDraft, streetGrade: streetGrade as StreetProfile["streetGrade"] })} />
            <NumberField label={dp.commuteMinutes} value={String(streetDraft.commuteMinutes)} onChange={(value) => setStreetDraft({ ...streetDraft, commuteMinutes: Number(value || 0) })} />
            <NumberField label={dp.locationScore} value={String(streetDraft.locationScore)} onChange={(value) => setStreetDraft({ ...streetDraft, locationScore: Number(value || 0) })} />
            <NumberField label={dp.bed3Low} value={String(streetDraft.bed3Low)} onChange={(value) => setStreetDraft({ ...streetDraft, bed3Low: Number(value || 0) })} />
            <NumberField label={dp.bed3High} value={String(streetDraft.bed3High)} onChange={(value) => setStreetDraft({ ...streetDraft, bed3High: Number(value || 0) })} />
            <NumberField label={dp.bed4Low} value={String(streetDraft.bed4Low)} onChange={(value) => setStreetDraft({ ...streetDraft, bed4Low: Number(value || 0) })} />
            <NumberField label={dp.bed4High} value={String(streetDraft.bed4High)} onChange={(value) => setStreetDraft({ ...streetDraft, bed4High: Number(value || 0) })} />
          </div>
          <TextField label={dp.planningDetail} value={streetDraft.planningRiskDetail} onChange={(planningRiskDetail) => setStreetDraft({ ...streetDraft, planningRiskDetail })} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary"><Save size={18} /> {dp.saveStreet}</button>
            <button type="button" className="btn" onClick={() => { setStreetDraft(emptyStreet()); setStreetQuery(""); setStreetMatches([]); }}><Plus size={18} /> {dp.newStreet}</button>
            <button type="button" className="btn text-clay" onClick={() => void onDeleteStreet(streetDraft.selectKey)}><Trash2 size={18} /> {dp.deleteStreet}</button>
          </div>
        </form>

        <form
          className="panel grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void onSavePpr(pprDraft);
          }}
        >
          <h2 className="text-xl font-bold">{dp.pprCrud}</h2>
          <SearchPicker
            label={dp.searchLoadPpr}
            value={pprQuery}
            placeholder={dp.searchPprPlaceholder}
            onChange={(value) => void searchPprDrafts(value)}
            results={pprMatches}
            render={(item) => `${item.address || item.id} · ${item.streetKey} · ${money.format(item.price)}`}
            onPick={(item) => {
              setPprDraft(item);
              setPprQuery(item.address || item.id);
              setPprMatches([]);
            }}
          />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <TextField label={dp.id} value={pprDraft.id} onChange={(id) => setPprDraft({ ...pprDraft, id })} required />
            <SearchPicker
              label={t.streets.pprCompare}
              value={pprStreetQuery}
              placeholder={pprDraft.streetKey || dp.searchStreet}
              onChange={(value) => void searchPprStreets(value)}
              results={pprStreetMatches}
              render={(street) => `${street.name || street.selectKey} · ${street.region}`}
              onPick={(street) => {
                setPprDraft({ ...pprDraft, streetKey: street.selectKey });
                setPprStreetQuery(street.name || street.selectKey);
                setPprStreetMatches([]);
              }}
            />
            <TextField label={dp.address} value={pprDraft.address} onChange={(address) => setPprDraft({ ...pprDraft, address })} required />
            <TextField label={dp.date} type="date" value={pprDraft.date} onChange={(date) => setPprDraft({ ...pprDraft, date })} />
            <NumberField label={dp.pprPrice} value={String(pprDraft.price)} onChange={(value) => setPprDraft({ ...pprDraft, price: Number(value || 0) })} />
            <Select label={t.listing.bedrooms} value={String(pprDraft.bedrooms)} options={["unknown", "3", "4"]} onChange={(value) => setPprDraft({ ...pprDraft, bedrooms: value === "unknown" ? "unknown" : Number(value) as PprComparable["bedrooms"] })} />
          </div>
          <TextField label={dp.notes} value={pprDraft.notes} onChange={(notes) => setPprDraft({ ...pprDraft, notes })} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary"><Save size={18} /> {dp.savePpr}</button>
            <button type="button" className="btn" onClick={() => { setPprDraft(emptyPpr(streets[0]?.selectKey ?? "")); setPprQuery(""); setPprMatches([]); setPprStreetQuery(""); setPprStreetMatches([]); }}><Plus size={18} /> {dp.newPpr}</button>
            <button type="button" className="btn text-clay" onClick={() => void onDeletePpr(pprDraft.id)}><Trash2 size={18} /> {dp.deletePpr}</button>
          </div>
        </form>
      </div>
    </section>
  );
}

function Checklist({ listing, onChange }: { listing: Listing; onChange: (patch: Partial<Listing>) => void }) {
  const t = useT();
  const fields = Object.entries(t.checklist.fields);
  return (
    <div className="grid gap-3">
      <h3 className="text-lg font-bold">{t.checklist.heading}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([key, field]) => {
          const optionKeys = Object.keys(field.options);
          const fallback = optionKeys[optionKeys.length - 1];
          return (
            <Select
              key={key}
              label={field.label}
              value={listing.checklist[key] ?? fallback}
              options={optionKeys}
              labels={field.options}
              onChange={(value) => onChange({ checklist: { ...listing.checklist, [key]: value } })}
            />
          );
        })}
      </div>
    </div>
  );
}

function ScenarioSwitch({ setting, onChange }: { setting: BuyerSetting; onChange: (setting: BuyerSetting) => void }) {
  const t = useT();
  return (
    <div className="flex rounded-md border border-ink/10 bg-white p-1">
      {setting.scenarios.map((scenario) => (
        <button
          key={scenario.key}
          className={`rounded px-3 py-2 text-sm font-semibold ${setting.activeScenario === scenario.key ? "bg-moss text-white" : "text-ink/70"}`}
          onClick={() => onChange({ ...setting, activeScenario: scenario.key })}
        >
          {t.scenarios[scenario.key]}
        </button>
      ))}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <div className="label">{label}</div>
      <div className="mt-1 break-words text-lg font-bold">{value}</div>
    </div>
  );
}

function ExplainedMetric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <details className="metric group cursor-pointer open:bg-moss/5">
      <summary className="list-none">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="label">{label}</div>
            <div className="mt-1 break-words text-lg font-bold">{value}</div>
          </div>
          <span className="rounded-full border border-ink/15 px-2 py-0.5 text-xs font-bold text-ink/60 group-open:bg-moss group-open:text-white">?</span>
        </div>
      </summary>
      <div className="mt-3 rounded-md bg-paper p-3 text-sm leading-6 text-ink/75">
        {detail}
      </div>
    </details>
  );
}

function FlagPill({ flag }: { flag: RedFlag }) {
  const tone = flag.severity === "Critical" ? "bg-clay text-white" : flag.severity === "High" ? "bg-clay/15 text-clay" : flag.severity === "Medium" ? "bg-yellow-100 text-yellow-900" : "bg-moss/10 text-moss";
  return (
    <div className={`rounded-md p-3 text-sm ${tone}`}>
      <div className="font-bold">{flag.severity} · {flag.title}</div>
      <div className="mt-1">{flag.message}</div>
    </div>
  );
}

// Find the street whose name appears in a scraped address. Prefers the longest
// match so e.g. "Brawny Square" wins over "Brawny" when both could match.
function matchStreetKey(address: string, streets: StreetProfile[]): string | undefined {
  const haystack = address.toLowerCase();
  let best: StreetProfile | undefined;
  for (const street of streets) {
    const name = street.name.trim().toLowerCase();
    if (name && haystack.includes(name) && (!best || street.name.length > best.name.length)) {
      best = street;
    }
  }
  return best?.selectKey;
}

function TextField({ label, value, onChange, type = "text", required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" type={type} value={value} required={required} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function NumberField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" type="number" inputMode="numeric" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function SearchPicker<T>({
  label,
  value,
  placeholder,
  results,
  onChange,
  onPick,
  render
}: {
  label: string;
  value: string;
  placeholder?: string;
  results: T[];
  onChange: (value: string) => void;
  onPick: (item: T) => void;
  render: (item: T) => string;
}) {
  return (
    <div className="field min-w-0">
      <label className="field">
        <span className="label">{label}</span>
        <input className="input" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      </label>
      {results.length > 0 && (
        <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-ink/10 bg-white p-1">
          {results.map((item, index) => (
            <button
              key={`${render(item)}-${index}`}
              type="button"
              className="min-w-0 rounded px-2 py-2 text-left text-sm text-ink/75 hover:bg-moss/10"
              onClick={() => onPick(item)}
            >
              <span className="block truncate">{render(item)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Select({
  label,
  value,
  options,
  labels,
  onChange
}: {
  label: string;
  value: string;
  options: string[];
  labels?: Record<string, string>;
  onChange: (value: string) => void;
}) {
  // Keep a stored value that isn't in the current option set visible (e.g. legacy
  // Chinese values saved before the language switch), instead of silently dropping it.
  const allOptions = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <label className="field">
      <span className="label">{label}</span>
      <select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
        {allOptions.map((option) => <option key={option} value={option}>{labels?.[option] ?? pretty(option)}</option>)}
      </select>
    </label>
  );
}

function CheckboxGroup({ label, values, options, labels, onChange }: { label: string; values: string[]; options: string[]; labels?: Record<string, string>; onChange: (values: string[]) => void }) {
  return (
    <fieldset className="field">
      <legend className="label">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((option) => (
          <label key={option} className="flex items-center gap-2 rounded-md border border-ink/10 bg-white p-2 text-sm">
            <input
              type="checkbox"
              className="accent-moss"
              checked={values.includes(option)}
              onChange={(event) => onChange(event.target.checked ? [...values, option] : values.filter((item) => item !== option))}
            />
            {labels?.[option] ?? option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

async function updateSetting(next: BuyerSetting, setSetting: (setting: BuyerSetting) => void) {
  await apiJson<BuyerSetting>("/api/settings", {
    method: "PUT",
    body: JSON.stringify(next)
  });
  setSetting(next);
}

function saveScenario(
  setting: BuyerSetting,
  key: BudgetScenarioKey,
  patch: Partial<BuyerSetting["scenarios"][number]>,
  onSave: (setting: BuyerSetting) => void
) {
  onSave({ ...setting, scenarios: setting.scenarios.map((scenario) => scenario.key === key ? { ...scenario, ...patch } : scenario) });
}

function pretty(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (match) => match.toUpperCase());
}

async function apiJson<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers
    }
  });
  if (!response.ok) {
    throw new Error(`API request failed: ${response.status}`);
  }
  return response.json() as Promise<T>;
}

async function cleanupLegacyServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
  if ("caches" in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  }
}

function emptyStreet(): StreetProfile {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : String(Date.now());
  return {
    selectKey: `new-street-${id}`,
    name: "",
    region: "Other",
    streetGrade: "C",
    locationScore: 3,
    commuteScore: 3,
    commuteMinutes: 15,
    typicalBuildEra: ["Mixed"],
    typicalBER: ["Mixed"],
    typicalGarden: "Mixed",
    bed3Low: 0,
    bed3High: 0,
    bed4Low: 0,
    bed4High: 0,
    bed3RefSqm: 95,
    bed4RefSqm: 120,
    newBuildCompare: "Medium",
    planningRisk: ["None Known"],
    planningRiskDetail: "",
    evidenceStrength: "Low",
    buyerNotes: "",
    lastReviewedAt: new Date().toISOString().slice(0, 10),
    checklist: []
  };
}

function emptyPpr(streetKey: string): PprComparable {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
  return {
    id: `ppr-${id}`,
    streetKey,
    address: "",
    date: new Date().toISOString().slice(0, 10),
    price: 0,
    bedrooms: "unknown",
    notes: ""
  };
}
