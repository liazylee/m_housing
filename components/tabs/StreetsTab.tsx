"use client";

import { useEffect, useState } from "react";
import { History, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { useT } from "@/components/i18n";
import { PprList } from "@/components/shared/PprList";
import { hasManualBand, pickDisplayBand } from "@/components/shared/pprBand";
import { StreetDistances } from "@/components/shared/StreetDistances";
import { Metric } from "@/components/ui/metrics";
import { NumberField, Select, TextField } from "@/components/ui/fields";
import { ApiError, apiJson } from "@/lib/api";
import { money } from "@/lib/format";
import { gradeOptions } from "@/lib/options";
import { emptyPpr, emptyStreet } from "@/lib/seed";
import { canonicalCounty, IRISH_COUNTIES, streetLocationLabel, titleCasePlace } from "@/lib/streetKey";
import type { PprComparable, SharedRevision, StreetListResult, StreetProfile } from "@/lib/types";

export type StreetFilter = { county: string; town: string; grade: string; beds: string; maxBudget: string; q: string };

// 3/4-bed guardrail metrics when a manual band is maintained; otherwise the
// PPR default band (street, else town, else county) with its sample count.
function BandMetrics({ street, withRefArea = false }: { street: StreetProfile; withRefArea?: boolean }) {
  const t = useT();
  const s = t.streets;
  if (hasManualBand(street)) {
    const band = (low: number, high: number, refSqm: number) =>
      `${low > 0 && high > 0 ? `${money.format(low)}-${money.format(high)}` : "—"}${withRefArea ? ` · ${refSqm} m²` : ""}`;
    return (
      <>
        <Metric label={withRefArea ? s.band3RefArea : s.guard3} value={band(street.bed3Low, street.bed3High, street.bed3RefSqm)} />
        <Metric label={withRefArea ? s.band4RefArea : s.guard4} value={band(street.bed4Low, street.bed4High, street.bed4RefSqm)} />
      </>
    );
  }
  const choice = pickDisplayBand(street);
  if (!choice) return <Metric label={s.pprBand} value={s.noBand} />;
  const { stats, level } = choice;
  return (
    <>
      <Metric label={s.pprBand} value={s.pprBandValue(money.format(stats.p25 ?? 0), money.format(stats.p75 ?? 0), money.format(stats.median ?? 0))} />
      <Metric label={s.pprBandSamples} value={s.pprBandSamplesValue(stats.count, (stats.latestDate ?? "").slice(0, 7), s.pprBandLevel[level])} />
    </>
  );
}

// Fields never worth listing in a history row (bookkeeping / read-time views).
const silentDiffFields = new Set(["updatedAt", "updatedBy", "updatedByName", "createdAt", "createdBy", "lastReviewedAt", "geocodedAt", "geocodeFailedAt", "geocodeSource", "source", "pprStats", "areaStats", "selectKey"]);

type FieldChange = { field: string; from: string; to: string };

// Top-level field differences between two profile snapshots, formatted for
// display (arrays joined, numbers/strings as-is, missing shown as "—").
function diffProfiles(before: unknown, after: unknown): FieldChange[] {
  const a = (before ?? {}) as Record<string, unknown>;
  const b = (after ?? {}) as Record<string, unknown>;
  const show = (value: unknown) => value == null || value === "" ? "—" : Array.isArray(value) ? value.join(" / ") : typeof value === "object" ? JSON.stringify(value) : String(value);
  const changes: FieldChange[] = [];
  for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (silentDiffFields.has(field)) continue;
    if (JSON.stringify(a[field] ?? null) === JSON.stringify(b[field] ?? null)) continue;
    changes.push({ field, from: show(a[field]), to: show(b[field]) });
  }
  return changes;
}

function parseCoord(text: string): number | undefined {
  const value = Number(text.trim());
  return text.trim() !== "" && Number.isFinite(value) ? value : undefined;
}

export function StreetsTab({
  filter,
  setFilter,
  onSaveStreet,
  onDeleteStreet,
  onSavePpr,
  onDeletePpr,
  onPick,
  isOwner
}: {
  filter: StreetFilter;
  setFilter: (value: StreetFilter) => void;
  // Resolves to the saved profile (the server assigns the key on create).
  onSaveStreet: (street: StreetProfile) => Promise<StreetProfile>;
  onDeleteStreet: (selectKey: string) => Promise<void>;
  onSavePpr: (item: PprComparable) => Promise<void>;
  onDeletePpr: (id: string) => Promise<void>;
  onPick: (streetKey: string) => void;
  // Deleting shared data is owner-only (server enforces 403); hides the buttons for members.
  isOwner: boolean;
}) {
  const t = useT();
  const s = t.streets;
  const dp = t.data;
  const [selectedKey, setSelectedKey] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [page, setPage] = useState(1);
  const [streetPage, setStreetPage] = useState<StreetListResult>({ items: [], total: 0, page: 1, pageSize: 8 });
  const [selectedPpr, setSelectedPpr] = useState<PprComparable[]>([]);
  const [pprRefresh, setPprRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // Street maintenance state: non-null draft = edit form open (new or existing).
  const [streetEdit, setStreetEdit] = useState<StreetProfile | null>(null);
  const [editIsNew, setEditIsNew] = useState(false);
  const [coordsText, setCoordsText] = useState({ lat: "", lng: "" });
  const [pprAdd, setPprAdd] = useState<PprComparable | null>(null);
  const [saveError, setSaveError] = useState("");
  const [towns, setTowns] = useState<string[]>([]);
  const [townsVersion, setTownsVersion] = useState(0);
  // Canonical town names for the county being edited (street form suggestions).
  const [gazetteerTownList, setGazetteerTownList] = useState<string[]>([]);
  // A selected street that is not on the current page (just created, opened
  // as a duplicate, or filtered out) is fetched on its own so the detail
  // panel can still show it.
  const [pinnedStreet, setPinnedStreet] = useState<StreetProfile | null>(null);
  // Change history of the selected street (loaded when the panel is opened).
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<SharedRevision[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);
  const selectedStreet = streetPage.items.find((street) => street.selectKey === selectedKey)
    ?? (pinnedStreet && pinnedStreet.selectKey === selectedKey ? pinnedStreet : undefined);
  const totalPages = Math.max(1, Math.ceil(streetPage.total / streetPage.pageSize));
  const pageStart = streetPage.total === 0 ? 0 : (streetPage.page - 1) * streetPage.pageSize + 1;
  const pageEnd = Math.min(streetPage.total, streetPage.page * streetPage.pageSize);

  // resetSelection: select the first street of the page that ARRIVES (paging /
  // filter changes) instead of the stale page still on screen.
  async function loadStreetPage(nextPage = page, resetSelection = false) {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        county: filter.county,
        town: filter.town,
        grade: filter.grade,
        beds: filter.beds,
        maxBudget: filter.maxBudget,
        search: filter.q,
        page: String(nextPage),
        pageSize: "8"
      });
      const next = await apiJson<StreetListResult>(`/api/streets?${params.toString()}`);
      setStreetPage(next);
      setPage(next.page);
      if (resetSelection) setSelectedKey(next.items[0]?.selectKey ?? "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : s.loadFailed);
    } finally {
      setLoading(false);
    }
  }

  const [resetOnLoad, setResetOnLoad] = useState(false);

  // Free-text search over the catalog (name / estate / town, FTS-backed
  // server-side). Debounced so the reload fires once the user pauses typing.
  const [searchDraft, setSearchDraft] = useState(filter.q);
  useEffect(() => setSearchDraft(filter.q), [filter.q]);
  useEffect(() => {
    if (searchDraft === filter.q) return;
    const handle = window.setTimeout(() => updateFilter({ q: searchDraft }), 300);
    return () => window.clearTimeout(handle);
  }, [searchDraft, filter.q]);

  function updateFilter(patch: Partial<StreetFilter>) {
    setPage(1);
    setResetOnLoad(true);
    // A county change invalidates the town choice.
    setFilter({ ...filter, ...patch, ...(patch.county !== undefined && patch.county !== filter.county ? { town: "All" } : {}) });
  }

  async function afterSave(saved: StreetProfile) {
    setSelectedKey(saved.selectKey);
    if (pinnedStreet?.selectKey === saved.selectKey) setPinnedStreet(saved);
    setHistoryVersion((n) => n + 1);
    await loadStreetPage(streetPage.page);
  }

  // 409 "stale": someone saved this street since we loaded it — show who,
  // drop the pending edit and refresh to their version.
  async function handleStale(error: unknown): Promise<boolean> {
    if (!(error instanceof ApiError) || error.code !== "stale") return false;
    const current = error.current as StreetProfile | undefined;
    setSaveError(s.staleEdit(current?.updatedByName ?? ""));
    setStreetEdit(null);
    if (current) await afterSave(current);
    return true;
  }

  async function saveStreetNotes(street: StreetProfile) {
    setSaveError("");
    try {
      await afterSave(await onSaveStreet(street));
    } catch (error) {
      if (!(await handleStale(error))) setSaveError(error instanceof Error ? error.message : s.loadFailed);
    }
  }

  async function restoreRevision(revision: SharedRevision) {
    if (!selectedStreet || !window.confirm(s.historyUndoConfirm)) return;
    setSaveError("");
    try {
      const restored = await apiJson<StreetProfile>(`/api/streets/${encodeURIComponent(selectedStreet.selectKey)}/revisions/${revision.id}/restore`, { method: "POST" });
      await afterSave(restored);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : s.loadFailed);
    }
  }

  function openStreetEdit(street: StreetProfile, isNew: boolean) {
    setSaveError("");
    setStreetEdit(street);
    setEditIsNew(isNew);
    setCoordsText({
      lat: street.lat != null ? String(street.lat) : "",
      lng: street.lng != null ? String(street.lng) : ""
    });
  }

  async function saveStreetEdit() {
    if (!streetEdit) return;
    if (!streetEdit.county) {
      setSaveError(dp.countyRequired);
      return;
    }
    const next: StreetProfile = {
      ...streetEdit,
      lat: parseCoord(coordsText.lat),
      lng: parseCoord(coordsText.lng),
      lastReviewedAt: new Date().toISOString().slice(0, 10)
    };
    try {
      const saved = await onSaveStreet(next);
      setStreetEdit(null);
      if (editIsNew) {
        // Jump the filter to the new street's town so it shows in the list
        // (reload explicitly when the filter already points there).
        setPinnedStreet(saved);
        setSelectedKey(saved.selectKey);
        setTownsVersion((n) => n + 1);
        await jumpTo(saved.county, saved.town);
      } else {
        await afterSave(saved);
      }
    } catch (error) {
      if (await handleStale(error)) return;
      const existingKey = (error as { existingKey?: string }).existingKey;
      if (existingKey) {
        // Same county/town/name already in the catalog: open that one. The
        // server stores canonical county / title-cased town, so match that.
        setStreetEdit(null);
        setSelectedKey(existingKey);
        setSaveError(dp.duplicateStreet);
        await jumpTo(canonicalCounty(next.county) || next.county, titleCasePlace(next.town));
        return;
      }
      setSaveError(error instanceof Error ? error.message : s.loadFailed);
    }
  }

  // Point the filter at a county/town; if it already does, just reload page 1.
  async function jumpTo(county: string, town: string) {
    const nextFilter = { ...filter, county, town: town || "All" };
    if (nextFilter.county === filter.county && nextFilter.town === filter.town && page === 1) {
      await loadStreetPage(1);
    } else {
      setPage(1);
      setFilter(nextFilter);
    }
  }

  async function deleteStreetEdit() {
    if (!streetEdit || !window.confirm(dp.deleteConfirm)) return;
    try {
      await onDeleteStreet(streetEdit.selectKey);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : s.loadFailed);
      return;
    }
    setStreetEdit(null);
    setPinnedStreet(null);
    await loadStreetPage(streetPage.page, true);
  }

  // After a sample write the street's default band changed on the server:
  // refresh the PPR list and the street rows (list page + pinned copy).
  async function afterPprWrite() {
    setPprRefresh((n) => n + 1);
    if (pinnedStreet) {
      const rows = await apiJson<StreetProfile[]>(`/api/streets?keys=${encodeURIComponent(pinnedStreet.selectKey)}`).catch(() => []);
      if (rows[0]) setPinnedStreet(rows[0]);
    }
    await loadStreetPage(streetPage.page);
  }

  async function savePprAdd() {
    if (!pprAdd) return;
    try {
      await onSavePpr(pprAdd);
    } catch (error) {
      setError(error instanceof Error ? error.message : s.loadFailed);
      return;
    }
    setPprAdd(null);
    await afterPprWrite();
  }

  async function deletePprItem(id: string) {
    if (!window.confirm(dp.deleteConfirm)) return;
    try {
      await onDeletePpr(id);
    } catch (error) {
      setError(error instanceof Error ? error.message : s.loadFailed);
      return;
    }
    await afterPprWrite();
  }

  useEffect(() => {
    void loadStreetPage(page, resetOnLoad);
    setResetOnLoad(false);
  }, [filter.county, filter.town, filter.grade, filter.beds, filter.maxBudget, filter.q, page]);

  // Town choices follow the selected county.
  useEffect(() => {
    if (filter.county === "All") {
      setTowns([]);
      return;
    }
    let cancelled = false;
    void apiJson<string[]>(`/api/lookup/towns?county=${encodeURIComponent(filter.county)}`)
      .then((list) => { if (!cancelled) setTowns(list); })
      .catch(() => { if (!cancelled) setTowns([]); });
    return () => { cancelled = true; };
  }, [filter.county, townsVersion]);

  // Nothing selected -> first street of the page.
  useEffect(() => {
    if (!selectedKey && streetPage.items[0]) setSelectedKey(streetPage.items[0].selectKey);
  }, [selectedKey, streetPage.items]);

  // Selected street missing from the page -> fetch it on its own.
  useEffect(() => {
    if (!selectedKey || streetPage.items.some((street) => street.selectKey === selectedKey) || pinnedStreet?.selectKey === selectedKey) return;
    let cancelled = false;
    void apiJson<StreetProfile[]>(`/api/streets?keys=${encodeURIComponent(selectedKey)}`)
      .then((rows) => { if (!cancelled) setPinnedStreet(rows[0] ?? null); })
      .catch(() => { if (!cancelled) setPinnedStreet(null); });
    return () => { cancelled = true; };
  }, [selectedKey, streetPage.items, pinnedStreet?.selectKey]);

  useEffect(() => {
    if (!selectedStreet) return;
    setNotesDraft(selectedStreet.buyerNotes);
  }, [selectedStreet?.selectKey, selectedStreet?.buyerNotes]);

  useEffect(() => {
    const county = streetEdit?.county;
    if (!county) {
      setGazetteerTownList([]);
      return;
    }
    let cancelled = false;
    void apiJson<string[]>(`/api/lookup/towns?county=${encodeURIComponent(county)}&from=gazetteer`)
      .then((list) => { if (!cancelled) setGazetteerTownList(list); })
      .catch(() => { if (!cancelled) setGazetteerTownList([]); });
    return () => { cancelled = true; };
  }, [streetEdit?.county]);

  useEffect(() => {
    if (!historyOpen || !selectedStreet) return;
    let cancelled = false;
    void apiJson<SharedRevision[]>(`/api/streets/${encodeURIComponent(selectedStreet.selectKey)}/revisions?limit=20`)
      .then((rows) => { if (!cancelled) setHistory(rows); })
      .catch(() => { if (!cancelled) setHistory([]); });
    return () => { cancelled = true; };
  }, [historyOpen, selectedStreet?.selectKey, selectedStreet?.updatedAt, historyVersion]);

  useEffect(() => {
    if (!selectedStreet) {
      setSelectedPpr([]);
      return;
    }
    void apiJson<PprComparable[]>(`/api/ppr?streetKey=${encodeURIComponent(selectedStreet.selectKey)}&limit=6`)
      .then(setSelectedPpr)
      .catch(() => setSelectedPpr([]));
  }, [selectedStreet?.selectKey, pprRefresh]);

  return (
    <section className="grid gap-4">
      <div className="panel grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <TextField label={s.search} value={searchDraft} placeholder={s.searchPlaceholder} onChange={setSearchDraft} />
        <Select label={s.county} value={filter.county} options={["All", ...IRISH_COUNTIES]} labels={{ All: s.allCounties }} onChange={(county) => updateFilter({ county })} />
        <Select label={s.town} value={filter.town} options={["All", ...towns, ...(filter.county !== "All" ? ["Other"] : [])]} labels={{ All: s.allTowns, Other: s.unknownTown }} onChange={(town) => updateFilter({ town })} />
        <Select label={s.minGrade} value={filter.grade} options={gradeOptions} onChange={(grade) => updateFilter({ grade })} />
        <Select label={s.bedBand} value={filter.beds} options={["3", "4"]} onChange={(beds) => updateFilter({ beds })} />
        <NumberField label={s.maxBand} value={filter.maxBudget} onChange={(maxBudget) => updateFilter({ maxBudget })} />
      </div>
      <div className="panel flex flex-col gap-3 text-sm text-ink/70 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {loading ? s.loading : s.showing(pageStart, pageEnd, streetPage.total)}
          {error && <span className="ml-2 text-clay">{error}</span>}
          {saveError && !streetEdit && <span className="ml-2 text-clay">{saveError}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button className="btn" onClick={() => openStreetEdit(emptyStreet(), true)}><Plus size={16} /> {dp.newStreet}</button>
          <button className="btn" disabled={loading || streetPage.page <= 1} onClick={() => { setResetOnLoad(true); setPage((current) => Math.max(1, current - 1)); }}>{s.prev}</button>
          <span className="min-w-16 text-center">{streetPage.page} / {totalPages}</span>
          <button className="btn" disabled={loading || streetPage.page >= totalPages} onClick={() => { setResetOnLoad(true); setPage((current) => Math.min(totalPages, current + 1)); }}>{s.next}</button>
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-[0.78fr_1.22fr]">
        <div className="grid content-start gap-3">
        {streetPage.items.map((street) => (
          <article key={street.selectKey} className={`panel cursor-pointer ${selectedStreet?.selectKey === street.selectKey ? "ring-2 ring-moss" : ""}`} onClick={() => setSelectedKey(street.selectKey)}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">{street.name}</h3>
                <p className="text-sm text-ink/70">{streetLocationLabel(street, true) || s.unknownTown} · {street.streetGrade}{street.commuteMinutes > 0 ? ` · ${street.commuteMinutes} ${s.minutes}` : ""}</p>
              </div>
              <button className="btn" onClick={(event) => { event.stopPropagation(); onPick(street.selectKey); }}>{s.useForViewing}</button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <BandMetrics street={street} />
              <Metric label={s.locationCommute} value={`${street.locationScore}/5 · ${street.commuteScore}/5`} />
              <Metric label={s.newBuildCompare} value={street.newBuildCompare} />
            </div>
          </article>
        ))}
        {!loading && streetPage.items.length === 0 && <div className="panel text-sm text-ink/70">{s.noStreets}</div>}
        </div>
        {streetEdit && (
          <article className="panel">
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void saveStreetEdit();
              }}
            >
              <h2 className="text-base font-semibold">{editIsNew ? dp.newStreet : `${dp.editStreet} · ${streetEdit.name}`}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label={dp.name} value={streetEdit.name} onChange={(name) => setStreetEdit({ ...streetEdit, name })} required />
                <Select label={dp.county} value={streetEdit.county} options={["", ...IRISH_COUNTIES]} labels={{ "": "—" }} onChange={(county) => setStreetEdit({ ...streetEdit, county })} />
                <TextField label={dp.town} value={streetEdit.town} placeholder={dp.townPlaceholder} suggestions={gazetteerTownList} onChange={(town) => setStreetEdit({ ...streetEdit, town })} />
                <TextField label={dp.area} value={streetEdit.area ?? ""} onChange={(area) => setStreetEdit({ ...streetEdit, area })} />
                <Select label={dp.grade} value={streetEdit.streetGrade} options={gradeOptions} onChange={(streetGrade) => setStreetEdit({ ...streetEdit, streetGrade: streetGrade as StreetProfile["streetGrade"] })} />
                <NumberField label={dp.commuteMinutes} value={String(streetEdit.commuteMinutes)} onChange={(value) => setStreetEdit({ ...streetEdit, commuteMinutes: Number(value || 0) })} />
                <NumberField label={dp.locationScore} value={String(streetEdit.locationScore)} onChange={(value) => setStreetEdit({ ...streetEdit, locationScore: Number(value || 0) })} />
                <NumberField label={dp.bed3Low} value={String(streetEdit.bed3Low)} onChange={(value) => setStreetEdit({ ...streetEdit, bed3Low: Number(value || 0) })} />
                <NumberField label={dp.bed3High} value={String(streetEdit.bed3High)} onChange={(value) => setStreetEdit({ ...streetEdit, bed3High: Number(value || 0) })} />
                <NumberField label={dp.bed4Low} value={String(streetEdit.bed4Low)} onChange={(value) => setStreetEdit({ ...streetEdit, bed4Low: Number(value || 0) })} />
                <NumberField label={dp.bed4High} value={String(streetEdit.bed4High)} onChange={(value) => setStreetEdit({ ...streetEdit, bed4High: Number(value || 0) })} />
                <TextField label={dp.streetLat} value={coordsText.lat} onChange={(lat) => setCoordsText({ ...coordsText, lat })} />
                <TextField label={dp.streetLng} value={coordsText.lng} onChange={(lng) => setCoordsText({ ...coordsText, lng })} />
              </div>
              <TextField label={dp.planningDetail} value={streetEdit.planningRiskDetail} onChange={(planningRiskDetail) => setStreetEdit({ ...streetEdit, planningRiskDetail })} />
              {saveError && <p className="text-sm text-clay">{saveError}</p>}
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-primary"><Save size={18} /> {dp.saveStreet}</button>
                <button type="button" className="btn" onClick={() => setStreetEdit(null)}>{dp.cancel}</button>
                {!editIsNew && isOwner && (
                  <button type="button" className="btn text-clay" onClick={() => void deleteStreetEdit()}>
                    <Trash2 size={18} /> {dp.deleteStreet}
                  </button>
                )}
              </div>
            </form>
          </article>
        )}
        {!streetEdit && selectedStreet && (
          <article className="panel">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-base font-semibold">{selectedStreet.name}</h2>
                <p className="text-sm text-ink/70">
                  {selectedStreet.streetGrade} {s.grade} · {streetLocationLabel(selectedStreet, true) || s.unknownTown} · {s.lastReviewed} {selectedStreet.lastReviewedAt}
                </p>
                <p className="text-xs text-ink/50">
                  {s.sourceLabels[selectedStreet.source ?? "manual"] ?? selectedStreet.source}
                  {selectedStreet.updatedAt ? ` · ${s.updatedBy(selectedStreet.updatedByName ?? "", selectedStreet.updatedAt.slice(0, 10))}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <button className="btn" onClick={() => openStreetEdit(selectedStreet, false)}><Pencil size={16} /> {dp.editStreet}</button>
                <button className="btn btn-primary" onClick={() => onPick(selectedStreet.selectKey)}>{s.useForViewing}</button>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <BandMetrics street={selectedStreet} withRefArea />
              <Metric label={s.newBuildCompare} value={selectedStreet.newBuildCompare} />
              <Metric label={s.evidenceStrength} value={selectedStreet.evidenceStrength} />
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Metric label={s.typicalEra} value={selectedStreet.typicalBuildEra.join(" / ")} />
              <Metric label={s.typicalBer} value={selectedStreet.typicalBER.join(" / ")} />
              <Metric label={s.gardenCommute} value={`${selectedStreet.typicalGarden} · ${selectedStreet.commuteScore}/5`} />
              <Metric label={s.parking} value={s.parkingValue} />
            </div>

            <div className="mt-4 rounded-md bg-white/5 p-3 text-sm">
              <h3 className="font-bold">{s.planningAndRoads}</h3>
              <p className="mt-1 text-ink/70">{s.riskTags}: {selectedStreet.planningRisk.join(" / ")}</p>
              <p className="mt-1 text-ink/70">{selectedStreet.planningRiskDetail || s.noPlanning}</p>
            </div>

            <StreetDistances streetKey={selectedStreet.selectKey} street={selectedStreet} className="mt-4 rounded-md bg-white/5 p-3" />

            <div className="mt-4 rounded-md bg-white/5 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold">{s.pprCompare}</h3>
                <button type="button" className="btn" onClick={() => setPprAdd(emptyPpr(selectedStreet.selectKey))}>
                  <Plus size={16} /> {dp.addPpr}
                </button>
              </div>
              <div className="mt-2">
                <PprList items={selectedPpr} emptyText={s.noPpr} onDelete={isOwner ? (id) => void deletePprItem(id) : undefined} />
              </div>
              {pprAdd && (
                <form
                  className="mt-3 grid gap-3 rounded-md border border-ink/10 bg-paper p-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void savePprAdd();
                  }}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label={dp.address} value={pprAdd.address} onChange={(address) => setPprAdd({ ...pprAdd, address })} required />
                    <TextField label={dp.date} type="date" value={pprAdd.date} onChange={(date) => setPprAdd({ ...pprAdd, date })} />
                    <NumberField label={dp.pprPrice} value={pprAdd.price ? String(pprAdd.price) : ""} onChange={(value) => setPprAdd({ ...pprAdd, price: Number(value || 0) })} />
                    <Select
                      label={t.listing.bedrooms}
                      value={String(pprAdd.bedrooms)}
                      options={["unknown", "3", "4"]}
                      labels={t.options.unknown}
                      onChange={(value) => setPprAdd({ ...pprAdd, bedrooms: value === "unknown" ? "unknown" : Number(value) as PprComparable["bedrooms"] })}
                    />
                  </div>
                  <TextField label={dp.notes} value={pprAdd.notes} onChange={(notes) => setPprAdd({ ...pprAdd, notes })} />
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-primary"><Save size={16} /> {dp.savePpr}</button>
                    <button type="button" className="btn" onClick={() => setPprAdd(null)}>{dp.cancel}</button>
                  </div>
                </form>
              )}
            </div>

            <label className="field mt-4">
              <span className="label">{s.buyerNotes}</span>
              <textarea className="input min-h-24" value={notesDraft} onChange={(event) => setNotesDraft(event.target.value)} />
            </label>
            <button className="btn" onClick={() => void saveStreetNotes({ ...selectedStreet, buyerNotes: notesDraft, lastReviewedAt: new Date().toISOString().slice(0, 10) })}>
              <Save size={18} /> {s.saveNotes}
            </button>

            <details className="mt-4 rounded-md bg-white/5 p-3 text-sm" open={historyOpen} onToggle={(event) => setHistoryOpen((event.target as HTMLDetailsElement).open)}>
              <summary className="cursor-pointer font-bold"><History size={14} className="mr-1 inline" />{s.history}</summary>
              <div className="mt-2 grid gap-2">
                {history.length === 0 && <p className="text-ink/50">{s.historyEmpty}</p>}
                {history.map((revision) => {
                  const changes = revision.action === "update" || revision.action === "restore" ? diffProfiles(revision.before, revision.after) : [];
                  const shown = changes.slice(0, 6);
                  const canUndo = revision.action !== "create" && revision.before !== null;
                  return (
                    <div key={revision.id} className="rounded-md border border-ink/10 p-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <span className="font-semibold">{s.historyActions[revision.action] ?? revision.action}</span>
                          {" · "}
                          <span className="text-ink/70">{s.historyBy(revision.changedByName ?? "", new Date(revision.changedAt).toLocaleString())}</span>
                        </span>
                        {canUndo && (
                          <button type="button" className="btn min-h-8 px-2 py-1 text-xs" onClick={() => void restoreRevision(revision)}>
                            <RotateCcw size={14} /> {revision.action === "delete" ? s.historyUndelete : s.historyUndo}
                          </button>
                        )}
                      </div>
                      {(revision.action === "update" || revision.action === "restore") && (
                        <ul className="mt-1 text-xs text-ink/70">
                          {shown.length === 0 && <li>{s.historyNoDiff}</li>}
                          {shown.map((change) => (
                            <li key={change.field}>
                              {(dp as Record<string, unknown>)[change.field] as string | undefined ?? (change.field === "buyerNotes" ? s.buyerNotes : change.field)}: {change.from} → {change.to}
                            </li>
                          ))}
                          {changes.length > shown.length && <li>{s.historyMoreFields(changes.length - shown.length)}</li>}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </details>

            <div className="mt-4 rounded-md bg-moss/10 p-3 text-sm">
              <h3 className="font-bold">{s.mustCheck}</h3>
              <ul className="mt-2 space-y-1 text-ink/70">
                {selectedStreet.checklist.map((item) => <li key={item}>· {item}</li>)}
              </ul>
            </div>
          </article>
        )}
      </div>
    </section>
  );
}
