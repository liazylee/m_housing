"use client";

import { useEffect, useState } from "react";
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
type AppState = {
  buyerSetting: BuyerSetting;
  generalParams: GeneralParams;
  streets: StreetProfile[];
  ppr: PprComparable[];
  listings: Listing[];
  lastBackupAt: string;
};

const money = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const tabs: Array<{ key: Tab; label: string; icon: React.ReactNode }> = [
  { key: "dashboard", label: "首页", icon: <Home size={18} /> },
  { key: "streets", label: "街道", icon: <MapPinned size={18} /> },
  { key: "listing", label: "看房", icon: <Calculator size={18} /> },
  { key: "flags", label: "红旗", icon: <AlertTriangle size={18} /> },
  { key: "watchlist", label: "榜单", icon: <Star size={18} /> },
  { key: "settings", label: "设置", icon: <Settings size={18} /> },
  { key: "data", label: "备份", icon: <Archive size={18} /> }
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
  rejectedReasons: ["价格不合理", "花园太小", "BER 低", "翻修风险", "规划/施工风险", "位置/通勤", "布局不适合", "竞争过热", "资料不足", "其他"]
};

export default function Page() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [setting, setSetting] = useState<BuyerSetting | null>(null);
  const [params, setParams] = useState<GeneralParams | null>(null);
  const [streets, setStreets] = useState<StreetProfile[]>([]);
  const [ppr, setPpr] = useState<PprComparable[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [draft, setDraft] = useState<Listing | null>(null);
  const [lastBackupAt, setLastBackupAtState] = useState("");
  const [streetFilter, setStreetFilter] = useState({ region: "All", grade: "C", beds: "3", maxBudget: "320000" });

  useEffect(() => {
    void refresh();
  }, []);

  async function refresh() {
    const state = await apiJson<AppState>("/api/state");
    setSetting(state.buyerSetting);
    setParams(state.generalParams);
    setStreets(state.streets);
    setPpr(state.ppr);
    setListings(state.listings);
    setLastBackupAtState(state.lastBackupAt);
    setDraft((current) => current ?? emptyListing());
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
    return <main className="mx-auto max-w-6xl p-4 text-sm">正在加载 SQLite 数据...</main>;
  }

  const scenario = activeScenario(setting);
  const dashboardBudget = calculateBudget(scenario, scenario.aipLoan);
  const evaluations = listings
    .map((item) => {
      const street = streets.find((candidate) => candidate.selectKey === item.streetKey) ?? streets[0];
      return { listing: item, street, evaluation: evaluateListing(item, street, setting, params, ppr) };
    })
    .filter((item) => item.street);
  const draftStreet = streets.find((item) => item.selectKey === draft.streetKey) ?? streets[0];
  const draftEvaluation = draftStreet ? evaluateListing(draft, draftStreet, setting, params, ppr) : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-4 p-3 sm:p-5">
      <header className="flex flex-col gap-3 rounded-lg bg-paper/95 p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-moss">Athlone Home Assistant</p>
          <h1 className="text-2xl font-bold tracking-normal sm:text-3xl">买房判断工作台</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink/70">
            SQLite 存储、API 读写。估价是护栏，不是市场价；红旗永远独立于总分。
          </p>
        </div>
        <ScenarioSwitch setting={setting} onChange={async (next) => updateSetting(next, setSetting)} />
      </header>

      <nav className="grid grid-cols-4 gap-2 rounded-lg bg-paper/95 p-2 shadow-sm sm:grid-cols-7">
        {tabs.map((item) => (
          <button
            key={item.key}
            className={`btn min-h-12 flex-col gap-1 px-2 text-xs ${tab === item.key ? "btn-primary" : ""}`}
            onClick={() => setTab(item.key)}
            title={item.label}
          >
            {item.icon}
            {item.label}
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
          streets={streets}
          filter={streetFilter}
          setFilter={setStreetFilter}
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
  const openFlags = listings.flatMap((item) => item.evaluation.flags.filter((flag) => item.listing.flagStatus[flag.id] !== "accepted"));
  return (
    <section className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
      <div className="panel">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">预算驾驶舱</h2>
            <p className="text-sm text-ink/65">当前情景：{activeScenario(setting).name}</p>
          </div>
          <button className="btn btn-primary" onClick={onNew}>
            <Plus size={18} /> 新建看房
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="贷款上限" value={money.format(budget.loanLimit)} />
          <Metric label="现金上限" value={money.format(budget.cashLimit)} />
          <Metric label="绝对上限" value={money.format(budget.absoluteLimit)} />
          <Metric label="舒适买入价" value={money.format(budget.comfortablePrice)} />
        </div>
        <div className="mt-4 rounded-md bg-moss/10 p-3 text-sm text-ink/75">
          剩余现金以具体房价即时重算。低于缓冲显示 High 红旗，低于 0 显示 Critical 红旗。
        </div>
      </div>
      <aside className="panel">
        <h2 className="text-xl font-bold">近期状态</h2>
        <div className="mt-4 grid gap-3">
          <Metric label="看房记录" value={`${listings.length} 套`} />
          <Metric label="未解决红旗" value={`${openFlags.length} 项`} />
          <Metric label="最近备份" value={lastBackupAt ? new Date(lastBackupAt).toLocaleString() : "从未备份"} />
        </div>
      </aside>
    </section>
  );
}

function Streets({
  streets,
  filter,
  setFilter,
  onPick
}: {
  streets: StreetProfile[];
  filter: { region: string; grade: string; beds: string; maxBudget: string };
  setFilter: (value: { region: string; grade: string; beds: string; maxBudget: string }) => void;
  onPick: (streetKey: string) => void;
}) {
  const gradeOrder = { S: 5, A: 4, B: 3, C: 2, Watch: 1 };
  const filtered = streets.filter((street) => {
    const high = filter.beds === "4" ? street.bed4High : street.bed3High;
    return (
      (filter.region === "All" || street.region === filter.region) &&
      gradeOrder[street.streetGrade] >= gradeOrder[filter.grade as keyof typeof gradeOrder] &&
      high <= Number(filter.maxBudget || 999999)
    );
  });
  return (
    <section className="grid gap-4">
      <div className="panel grid gap-3 sm:grid-cols-4">
        <Select label="区域" value={filter.region} options={["All", "Coosan", "East Bank", "West Bank", "Monksland", "Other"]} onChange={(region) => setFilter({ ...filter, region })} />
        <Select label="最低街道等级" value={filter.grade} options={["S", "A", "B", "C", "Watch"]} onChange={(grade) => setFilter({ ...filter, grade })} />
        <Select label="房型价带" value={filter.beds} options={["3", "4"]} onChange={(beds) => setFilter({ ...filter, beds })} />
        <NumberField label="最高价带" value={filter.maxBudget} onChange={(maxBudget) => setFilter({ ...filter, maxBudget })} />
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {filtered.map((street) => (
          <article key={street.selectKey} className="panel">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold">{street.name}</h3>
                <p className="text-sm text-ink/65">{street.region} · {street.streetGrade} · {street.commuteMinutes} 分钟</p>
              </div>
              <button className="btn" onClick={() => onPick(street.selectKey)}>用于看房</button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <Metric label="3 房护栏" value={`${money.format(street.bed3Low)}-${money.format(street.bed3High)}`} />
              <Metric label="4 房护栏" value={`${money.format(street.bed4Low)}-${money.format(street.bed4High)}`} />
              <Metric label="地段/通勤" value={`${street.locationScore}/5 · ${street.commuteScore}/5`} />
              <Metric label="新房竞争" value={street.newBuildCompare} />
            </div>
            <p className="mt-3 text-sm text-ink/70">{street.planningRiskDetail}</p>
            <ul className="mt-3 space-y-1 text-sm text-ink/75">
              {street.checklist.map((item) => <li key={item}>· {item}</li>)}
            </ul>
          </article>
        ))}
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
  const streetPpr = ppr.filter((item) => item.streetKey === draft.streetKey);
  const update = (patch: Partial<Listing>) => setDraft({ ...draft, ...patch });
  const needsRejectedReason = ["Lost", "Withdrawn", "Not pursuing"].includes(draft.offerStatus);
  return (
    <section className="grid gap-4 lg:grid-cols-[1fr_0.85fr]">
      <form className="panel grid gap-3" onSubmit={(event) => { event.preventDefault(); void onSave(draft); }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">看房现场录入</h2>
          <div className="flex gap-2">
            <button type="button" className="btn" onClick={onFresh}><Plus size={18} /> 新记录</button>
            <button type="button" className="btn text-clay" onClick={() => void onDelete(draft.id)}><Trash2 size={18} /> 删除</button>
            <button className="btn btn-primary" disabled={!draft.address || !draft.listingPrice || (needsRejectedReason && draft.rejectedReasons.length === 0)}>
              <Save size={18} /> 保存
            </button>
          </div>
        </div>
        {needsRejectedReason && draft.rejectedReasons.length === 0 && (
          <p className="rounded-md bg-clay/15 p-3 text-sm text-clay">标记为放弃、撤回或不推进时，至少选择一个原因。</p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="地址" value={draft.address} onChange={(address) => update({ address })} required />
          <TextField label="房源链接" value={draft.listingUrl ?? ""} onChange={(listingUrl) => update({ listingUrl })} />
          <Select label="街道档案" value={draft.streetKey} options={streets.map((street) => street.selectKey)} labels={Object.fromEntries(streets.map((street) => [street.selectKey, street.name]))} onChange={(streetKey) => update({ streetKey })} />
          <TextField label="看房日期" type="date" value={draft.visitDate} onChange={(visitDate) => update({ visitDate })} />
          <NumberField label="报价" value={String(draft.listingPrice || "")} onChange={(value) => update({ listingPrice: Number(value || 0) })} />
          <Select label="卧室数" value={String(draft.bedrooms)} options={optionSets.bedrooms} onChange={(value) => update({ bedrooms: value === "unknown" ? "unknown" : Number(value) as Listing["bedrooms"] })} />
          <Select label="房型" value={draft.propertyType} options={optionSets.propertyType} onChange={(propertyType) => update({ propertyType })} />
          <NumberField label="建筑面积 m²" value={draft.sqm ? String(draft.sqm) : ""} placeholder="Unknown 留空" onChange={(value) => update({ sqm: value ? Number(value) : undefined })} />
          <Select label="BER" value={draft.ber} options={optionSets.ber} onChange={(ber) => update({ ber })} />
          <Select label="供暖" value={draft.heating} options={optionSets.heating} onChange={(heating) => update({ heating })} />
          <Select label="翻修状态" value={draft.renovation} options={optionSets.renovation} onChange={(renovation) => update({ renovation })} />
          <Select label="花园大小" value={draft.garden} options={optionSets.garden} onChange={(garden) => update({ garden })} />
          <Select label="花园朝向" value={draft.gardenOrientation} options={optionSets.orientation} onChange={(gardenOrientation) => update({ gardenOrientation })} />
          <Select label="停车" value={draft.parking} options={optionSets.parking} onChange={(parking) => update({ parking })} />
          <Select label="采光" value={draft.light} options={optionSets.impression} onChange={(light) => update({ light })} />
          <Select label="噪音" value={draft.noise} options={optionSets.noise} onChange={(noise) => update({ noise })} />
          <Select label="邻里第一印象" value={draft.neighbourImpression} options={["unknown", "positive", "neutral", "concern"]} onChange={(neighbourImpression) => update({ neighbourImpression })} />
          <Select label="布局满意度" value={String(draft.layoutScore)} options={["unknown", "1", "2", "3", "4", "5"]} onChange={(value) => update({ layoutScore: value === "unknown" ? "unknown" : Number(value) as Listing["layoutScore"] })} />
          <Select label="转售直觉" value={String(draft.resaleScore)} options={["unknown", "1", "2", "3", "4", "5"]} onChange={(value) => update({ resaleScore: value === "unknown" ? "unknown" : Number(value) as Listing["resaleScore"] })} />
          <Select label="规划风险" value={draft.planningRisk} options={optionSets.planning} onChange={(planningRisk) => update({ planningRisk })} />
          <NumberField label="维修预算" value={draft.repairCost ? String(draft.repairCost) : ""} placeholder="Unknown 留空" onChange={(value) => update({ repairCost: value ? Number(value) : undefined })} />
          <NumberField label="挂牌天数" value={draft.daysOnMarket ? String(draft.daysOnMarket) : ""} placeholder="Unknown 留空" onChange={(value) => update({ daysOnMarket: value ? Number(value) : undefined })} />
          <Select label="看房热度" value={draft.viewingHeat} options={optionSets.heat} onChange={(viewingHeat) => update({ viewingHeat })} />
          <Select label="报价状态" value={draft.offerStatus} options={optionSets.status} onChange={(offerStatus) => update({ offerStatus })} />
        </div>
        {needsRejectedReason && (
          <CheckboxGroup
            label="放弃原因"
            values={draft.rejectedReasons}
            options={optionSets.rejectedReasons}
            onChange={(rejectedReasons) => update({ rejectedReasons })}
          />
        )}
        <Checklist listing={draft} onChange={update} />
        <label className="field">
          <span className="label">个人笔记</span>
          <textarea className="input min-h-28" value={draft.personalNotes ?? ""} onChange={(event) => update({ personalNotes: event.target.value })} />
        </label>
      </form>
      <aside className="grid gap-4">
        <EvaluationCard evaluation={evaluation} />
        <div className="panel">
          <h3 className="text-lg font-bold">PPR 对照</h3>
          {streetPpr.length < 3 && <p className="mt-2 rounded-md bg-clay/15 p-2 text-sm text-clay">证据不足：少于 3 笔可比成交。</p>}
          <div className="mt-3 grid gap-2">
            {streetPpr.map((item) => (
              <div key={item.id} className="rounded-md border border-ink/10 bg-white p-3 text-sm">
                <div className="font-semibold">{item.address}</div>
                <div className="text-ink/65">{item.date} · {money.format(item.price)} · {item.bedrooms} 房</div>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </section>
  );
}

function EvaluationCard({ evaluation }: { evaluation: ReturnType<typeof evaluateListing> }) {
  return (
    <div className="panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">实时结论：{evaluation.conclusion}</h3>
          <p className="text-sm text-ink/70">总分 {evaluation.score} / 100 · 等级 {evaluation.grade}</p>
        </div>
        <span className={`rounded-md px-2 py-1 text-sm font-bold ${evaluation.budget.status === "Over budget" ? "bg-clay/15 text-clay" : "bg-moss/15 text-moss"}`}>
          {evaluation.budget.status}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Metric label="模型合理价" value={money.format(evaluation.modelFairPrice)} />
        <Metric label="试探价" value={money.format(evaluation.probePrice)} />
        <Metric label="建议最高价" value={money.format(evaluation.suggestedMaxPrice)} />
        <Metric label="剩余现金" value={money.format(evaluation.budget.remainingCashAtPrice)} />
      </div>
      <div className="mt-3 rounded-md bg-white p-3 text-sm">
        <p><strong>理由：</strong>{evaluation.reasons}</p>
        <p className="mt-1"><strong>下一步：</strong>{evaluation.nextStep}</p>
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
  const [severity, setSeverity] = useState("All");
  const rows = evaluations.flatMap(({ listing, evaluation }) =>
    evaluation.flags.map((flagItem) => ({ listing, flag: flagItem }))
  ).filter((row) => severity === "All" || row.flag.severity === severity);
  return (
    <section className="grid gap-4">
      <div className="panel flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">红旗待办</h2>
        <Select label="过滤" value={severity} options={["All", "Critical", "High", "Medium", "Info"]} onChange={setSeverity} />
      </div>
      <div className="grid gap-3">
        {rows.map(({ listing, flag }) => (
          <article key={`${listing.id}-${flag.id}`} className="panel">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm text-ink/65">{listing.address || "未命名房源"}</p>
                <FlagPill flag={flag} />
                <p className="mt-2 text-sm text-ink/75">{flag.action}</p>
              </div>
              <Select
                label="状态"
                value={listing.flagStatus[flag.id] ?? "unverified"}
                options={["unverified", "verified", "accepted", "abandoned"]}
                labels={{ unverified: "仍未核实", verified: "已核实", accepted: "已接受风险", abandoned: "放弃" }}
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
  const shortlist = evaluations
    .filter((item) => item.listing.starred || item.evaluation.grade === "A" || item.evaluation.grade === "B")
    .sort((a, b) => b.evaluation.score - a.evaluation.score);
  return (
    <section className="grid gap-3">
      {shortlist.map(({ listing, street, evaluation }) => (
        <article key={listing.id} className="panel">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-lg font-bold">{listing.address || "未命名房源"}</h3>
              <p className="text-sm text-ink/65">{street.name} · {money.format(listing.listingPrice)} · {evaluation.grade} / {evaluation.score}</p>
              <p className="mt-2 text-sm text-ink/75">{evaluation.reasons}</p>
              {listing.rejectedReasons.length > 0 && <p className="mt-2 text-sm text-clay">放弃原因：{listing.rejectedReasons.join("、")}</p>}
            </div>
            <button className="btn" onClick={() => onEdit(listing)}>打开</button>
          </div>
        </article>
      ))}
      {shortlist.length === 0 && <div className="panel text-sm text-ink/70">暂无 A/B 级或标星房源。</div>}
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
  const weights = normalizedWeights(setting.preferences);
  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <div className="panel grid gap-3">
        <h2 className="text-xl font-bold">偏好滑块</h2>
        {Object.entries(setting.preferences).map(([key, value]) => (
          <label key={key} className="field">
            <span className="label">{key} · 归一权重 {Math.round(weights[key as keyof typeof weights])}%</span>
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
        <h2 className="text-xl font-bold">硬规则与估价参数</h2>
        <Select label="最低 BER" value={setting.hardRules.minBer} options={["A", "B", "C", "D", "E", "F", "G"]} onChange={(minBer) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minBer: minBer as BuyerSetting["hardRules"]["minBer"] } })} />
        <Select label="最低卧室" value={String(setting.hardRules.minBedrooms)} options={["2", "3", "4", "5"]} onChange={(value) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minBedrooms: Number(value) as BuyerSetting["hardRules"]["minBedrooms"] } })} />
        <Select label="最低花园" value={setting.hardRules.minGarden} options={["very_small", "small", "medium", "large", "very_large"]} onChange={(minGarden) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, minGarden: minGarden as BuyerSetting["hardRules"]["minGarden"] } })} />
        <NumberField label="维修红旗阈值" value={String(setting.hardRules.repairRedFlagThreshold)} onChange={(value) => onSaveSetting({ ...setting, hardRules: { ...setting.hardRules, repairRedFlagThreshold: Number(value || 0) } })} />
        <NumberField label="每平方米调整额" value={String(params.sqmAdjustPerUnit)} onChange={(value) => onSaveParams({ ...params, sqmAdjustPerUnit: Number(value || 0) })} />
        <NumberField label="试探价折让" value={String(params.probePriceDiscount)} onChange={(value) => onSaveParams({ ...params, probePriceDiscount: Number(value || 0) })} />
        <NumberField label="最高价弹性" value={String(params.maxPriceElasticity)} onChange={(value) => onSaveParams({ ...params, maxPriceElasticity: Number(value || 0) })} />
      </div>
      <div className="panel grid gap-3 lg:col-span-2">
        <h2 className="text-xl font-bold">预算情景</h2>
        <div className="grid gap-3 lg:grid-cols-3">
          {setting.scenarios.map((scenario) => (
            <div key={scenario.key} className="rounded-md border border-ink/10 bg-white p-3">
              <h3 className="font-bold">{scenario.name}</h3>
              <NumberField label="AIP" value={String(scenario.aipLoan)} onChange={(value) => saveScenario(setting, scenario.key, { aipLoan: Number(value || 0) }, onSaveSetting)} />
              <NumberField label="可动用存款" value={String(scenario.savings)} onChange={(value) => saveScenario(setting, scenario.key, { savings: Number(value || 0) }, onSaveSetting)} />
              <NumberField label="现金缓冲" value={String(scenario.targetCashBuffer)} onChange={(value) => saveScenario(setting, scenario.key, { targetCashBuffer: Number(value || 0) }, onSaveSetting)} />
              <NumberField label="拉伸额度" value={String(scenario.stretchAmount)} onChange={(value) => saveScenario(setting, scenario.key, { stretchAmount: Number(value || 0) }, onSaveSetting)} />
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
  const [mode, setMode] = useState<"replace" | "merge">("merge");
  const [streetDraft, setStreetDraft] = useState<StreetProfile>(() => emptyStreet());
  const [pprDraft, setPprDraft] = useState<PprComparable>(() => emptyPpr(streets[0]?.selectKey ?? ""));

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
  return (
    <section className="grid gap-4">
      <div className="panel grid gap-4">
        <h2 className="text-xl font-bold">SQLite 数据导出 / 导入</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <Metric label="看房记录" value={`${listings.length} 套`} />
          <Metric label="街道档案" value={`${streets.length} 条`} />
          <Metric label="PPR 样本" value={`${ppr.length} 条`} />
          <Metric label="最近备份" value={lastBackupAt ? new Date(lastBackupAt).toLocaleString() : "从未备份"} />
        </div>
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-primary" onClick={() => void handleExport()}><Download size={18} /> 导出完整 JSON</button>
          <Select label="导入模式" value={mode} options={["merge", "replace"]} labels={{ merge: "合并", replace: "替换" }} onChange={(value) => setMode(value as "replace" | "merge")} />
          <label className="btn cursor-pointer">
            <Upload size={18} /> 导入 JSON
            <input className="hidden" type="file" accept="application/json" onChange={(event) => void handleImport(event.target.files?.[0])} />
          </label>
        </div>
        <p className="text-sm text-ink/70">数据保存在服务端 SQLite 文件中。默认路径是 data/athlone-home-assistant.sqlite，可用 SQLITE_DB_PATH 覆盖。</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <form
          className="panel grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void onSaveStreet({ ...streetDraft, lastReviewedAt: new Date().toISOString().slice(0, 10) });
          }}
        >
          <h2 className="text-xl font-bold">街道档案 CRUD</h2>
          <Select
            label="载入已有街道"
            value={streetDraft.selectKey}
            options={[streetDraft.selectKey, ...streets.map((street) => street.selectKey)].filter((value, index, array) => value && array.indexOf(value) === index)}
            labels={Object.fromEntries(streets.map((street) => [street.selectKey, street.name]))}
            onChange={(selectKey) => setStreetDraft(streets.find((street) => street.selectKey === selectKey) ?? streetDraft)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Key" value={streetDraft.selectKey} onChange={(selectKey) => setStreetDraft({ ...streetDraft, selectKey })} required />
            <TextField label="名称" value={streetDraft.name} onChange={(name) => setStreetDraft({ ...streetDraft, name })} required />
            <Select label="区域" value={streetDraft.region} options={["Coosan", "East Bank", "West Bank", "Monksland", "Other"]} onChange={(region) => setStreetDraft({ ...streetDraft, region: region as StreetProfile["region"] })} />
            <Select label="等级" value={streetDraft.streetGrade} options={["S", "A", "B", "C", "Watch"]} onChange={(streetGrade) => setStreetDraft({ ...streetDraft, streetGrade: streetGrade as StreetProfile["streetGrade"] })} />
            <NumberField label="通勤分钟" value={String(streetDraft.commuteMinutes)} onChange={(value) => setStreetDraft({ ...streetDraft, commuteMinutes: Number(value || 0) })} />
            <NumberField label="地段评分" value={String(streetDraft.locationScore)} onChange={(value) => setStreetDraft({ ...streetDraft, locationScore: Number(value || 0) })} />
            <NumberField label="3房低价" value={String(streetDraft.bed3Low)} onChange={(value) => setStreetDraft({ ...streetDraft, bed3Low: Number(value || 0) })} />
            <NumberField label="3房高价" value={String(streetDraft.bed3High)} onChange={(value) => setStreetDraft({ ...streetDraft, bed3High: Number(value || 0) })} />
            <NumberField label="4房低价" value={String(streetDraft.bed4Low)} onChange={(value) => setStreetDraft({ ...streetDraft, bed4Low: Number(value || 0) })} />
            <NumberField label="4房高价" value={String(streetDraft.bed4High)} onChange={(value) => setStreetDraft({ ...streetDraft, bed4High: Number(value || 0) })} />
          </div>
          <TextField label="规划说明" value={streetDraft.planningRiskDetail} onChange={(planningRiskDetail) => setStreetDraft({ ...streetDraft, planningRiskDetail })} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary"><Save size={18} /> 保存街道</button>
            <button type="button" className="btn" onClick={() => setStreetDraft(emptyStreet())}><Plus size={18} /> 新街道</button>
            <button type="button" className="btn text-clay" onClick={() => void onDeleteStreet(streetDraft.selectKey)}><Trash2 size={18} /> 删除街道</button>
          </div>
        </form>

        <form
          className="panel grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void onSavePpr(pprDraft);
          }}
        >
          <h2 className="text-xl font-bold">PPR 样本 CRUD</h2>
          <Select
            label="载入已有 PPR"
            value={pprDraft.id}
            options={[pprDraft.id, ...ppr.map((item) => item.id)].filter((value, index, array) => value && array.indexOf(value) === index)}
            labels={Object.fromEntries(ppr.map((item) => [item.id, `${item.address} · ${money.format(item.price)}`]))}
            onChange={(id) => setPprDraft(ppr.find((item) => item.id === id) ?? pprDraft)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="ID" value={pprDraft.id} onChange={(id) => setPprDraft({ ...pprDraft, id })} required />
            <Select label="街道" value={pprDraft.streetKey} options={streets.map((street) => street.selectKey)} labels={Object.fromEntries(streets.map((street) => [street.selectKey, street.name]))} onChange={(streetKey) => setPprDraft({ ...pprDraft, streetKey })} />
            <TextField label="地址" value={pprDraft.address} onChange={(address) => setPprDraft({ ...pprDraft, address })} required />
            <TextField label="日期" type="date" value={pprDraft.date} onChange={(date) => setPprDraft({ ...pprDraft, date })} />
            <NumberField label="价格" value={String(pprDraft.price)} onChange={(value) => setPprDraft({ ...pprDraft, price: Number(value || 0) })} />
            <Select label="卧室" value={String(pprDraft.bedrooms)} options={["unknown", "3", "4"]} onChange={(value) => setPprDraft({ ...pprDraft, bedrooms: value === "unknown" ? "unknown" : Number(value) as PprComparable["bedrooms"] })} />
          </div>
          <TextField label="备注" value={pprDraft.notes} onChange={(notes) => setPprDraft({ ...pprDraft, notes })} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary"><Save size={18} /> 保存 PPR</button>
            <button type="button" className="btn" onClick={() => setPprDraft(emptyPpr(streets[0]?.selectKey ?? ""))}><Plus size={18} /> 新 PPR</button>
            <button type="button" className="btn text-clay" onClick={() => void onDeletePpr(pprDraft.id)}><Trash2 size={18} /> 删除 PPR</button>
          </div>
        </form>
      </div>
    </section>
  );
}

function Checklist({ listing, onChange }: { listing: Listing; onChange: (patch: Partial<Listing>) => void }) {
  const fields = [
    ["parking", "停车", ["足够", "勉强", "不足", "未核实"]],
    ["road", "道路", ["安静", "一般", "繁忙", "未核实"]],
    ["privacy", "花园私密性", ["很好", "一般", "差", "未核实"]],
    ["constructionBehind", "后方施工/空地", ["否", "可能", "是", "未核实"]],
    ["damp", "潮湿迹象", ["无明显", "可疑", "明显", "未核实"]],
    ["cracks", "裂缝", ["无明显", "表面性疑似", "需要专业意见", "未核实"]],
    ["roof", "屋顶与檐沟", ["良好", "可疑", "明显老化", "未核实"]],
    ["windows", "窗户", ["现代双层", "旧双层", "单层", "未核实"]],
    ["berSeen", "BER 证书已看", ["是", "否"]],
    ["sqmChecked", "面积已核对", ["是", "否"]],
    ["planningChecked", "规划图已核对", ["是", "否"]],
    ["secondViewing", "第二次看房", ["是", "否"]]
  ];
  return (
    <div className="grid gap-3">
      <h3 className="text-lg font-bold">现场检查清单</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([key, label, options]) => (
          <Select
            key={key as string}
            label={label as string}
            value={listing.checklist[key as string] ?? "未核实"}
            options={options as string[]}
            onChange={(value) => onChange({ checklist: { ...listing.checklist, [key as string]: value } })}
          />
        ))}
      </div>
    </div>
  );
}

function ScenarioSwitch({ setting, onChange }: { setting: BuyerSetting; onChange: (setting: BuyerSetting) => void }) {
  return (
    <div className="flex rounded-md border border-ink/10 bg-white p-1">
      {setting.scenarios.map((scenario) => (
        <button
          key={scenario.key}
          className={`rounded px-3 py-2 text-sm font-semibold ${setting.activeScenario === scenario.key ? "bg-moss text-white" : "text-ink/70"}`}
          onClick={() => onChange({ ...setting, activeScenario: scenario.key })}
        >
          {scenario.name}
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

function FlagPill({ flag }: { flag: RedFlag }) {
  const tone = flag.severity === "Critical" ? "bg-clay text-white" : flag.severity === "High" ? "bg-clay/15 text-clay" : flag.severity === "Medium" ? "bg-yellow-100 text-yellow-900" : "bg-moss/10 text-moss";
  return (
    <div className={`rounded-md p-3 text-sm ${tone}`}>
      <div className="font-bold">{flag.severity} · {flag.title}</div>
      <div className="mt-1">{flag.message}</div>
    </div>
  );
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
  return (
    <label className="field">
      <span className="label">{label}</span>
      <select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option} value={option}>{labels?.[option] ?? pretty(option)}</option>)}
      </select>
    </label>
  );
}

function CheckboxGroup({ label, values, options, onChange }: { label: string; values: string[]; options: string[]; onChange: (values: string[]) => void }) {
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
            {option}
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
