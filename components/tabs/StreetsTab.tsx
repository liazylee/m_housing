"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus, Save, Trash2 } from "lucide-react";
import { useT } from "@/components/i18n";
import { PprList } from "@/components/shared/PprList";
import { StreetDistances } from "@/components/shared/StreetDistances";
import { Metric } from "@/components/ui/metrics";
import { NumberField, Select, TextField } from "@/components/ui/fields";
import { apiJson } from "@/lib/api";
import { money } from "@/lib/format";
import { regionOptions, gradeOptions } from "@/lib/options";
import { emptyPpr, emptyStreet } from "@/lib/seed";
import type { PprComparable, StreetListResult, StreetProfile } from "@/lib/types";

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
  onPick
}: {
  filter: { region: string; grade: string; beds: string; maxBudget: string };
  setFilter: (value: { region: string; grade: string; beds: string; maxBudget: string }) => void;
  onSaveStreet: (street: StreetProfile) => Promise<void>;
  onDeleteStreet: (selectKey: string) => Promise<void>;
  onSavePpr: (item: PprComparable) => Promise<void>;
  onDeletePpr: (id: string) => Promise<void>;
  onPick: (streetKey: string) => void;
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

  function openStreetEdit(street: StreetProfile, isNew: boolean) {
    setStreetEdit(street);
    setEditIsNew(isNew);
    setCoordsText({
      lat: street.lat != null ? String(street.lat) : "",
      lng: street.lng != null ? String(street.lng) : ""
    });
  }

  async function saveStreetEdit() {
    if (!streetEdit) return;
    const next: StreetProfile = {
      ...streetEdit,
      lat: parseCoord(coordsText.lat),
      lng: parseCoord(coordsText.lng),
      lastReviewedAt: new Date().toISOString().slice(0, 10)
    };
    await onSaveStreet(next);
    setStreetEdit(null);
    setSelectedKey(next.selectKey);
    await loadStreetPage(streetPage.page);
  }

  async function deleteStreetEdit() {
    if (!streetEdit || !window.confirm(dp.deleteConfirm)) return;
    await onDeleteStreet(streetEdit.selectKey);
    setStreetEdit(null);
    setSelectedKey("");
    await loadStreetPage(streetPage.page);
  }

  async function savePprAdd() {
    if (!pprAdd) return;
    await onSavePpr(pprAdd);
    setPprAdd(null);
    setPprRefresh((n) => n + 1);
  }

  async function deletePprItem(id: string) {
    if (!window.confirm(dp.deleteConfirm)) return;
    await onDeletePpr(id);
    setPprRefresh((n) => n + 1);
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
  }, [selectedStreet?.selectKey, pprRefresh]);

  return (
    <section className="grid gap-4">
      <div className="panel grid gap-3 sm:grid-cols-4">
        <Select label={s.region} value={filter.region} options={["All", ...regionOptions]} onChange={(region) => updateFilter({ region })} />
        <Select label={s.minGrade} value={filter.grade} options={gradeOptions} onChange={(grade) => updateFilter({ grade })} />
        <Select label={s.bedBand} value={filter.beds} options={["3", "4"]} onChange={(beds) => updateFilter({ beds })} />
        <NumberField label={s.maxBand} value={filter.maxBudget} onChange={(maxBudget) => updateFilter({ maxBudget })} />
      </div>
      <div className="panel flex flex-col gap-3 text-sm text-ink/70 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {loading ? s.loading : s.showing(pageStart, pageEnd, streetPage.total)}
          {error && <span className="ml-2 text-clay">{error}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button className="btn" onClick={() => openStreetEdit(emptyStreet(), true)}><Plus size={16} /> {dp.newStreet}</button>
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
                <h3 className="text-base font-semibold">{street.name}</h3>
                <p className="text-sm text-ink/70">{street.region} · {street.streetGrade}{street.commuteMinutes > 0 ? ` · ${street.commuteMinutes} ${s.minutes}` : ""}</p>
              </div>
              <button className="btn" onClick={(event) => { event.stopPropagation(); onPick(street.selectKey); }}>{s.useForViewing}</button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <Metric label={s.guard3} value={`${money.format(street.bed3Low)}-${money.format(street.bed3High)}`} />
              <Metric label={s.guard4} value={`${money.format(street.bed4Low)}-${money.format(street.bed4High)}`} />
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
                <Select label={s.region} value={streetEdit.region} options={regionOptions} onChange={(region) => setStreetEdit({ ...streetEdit, region: region as StreetProfile["region"] })} />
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
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-primary"><Save size={18} /> {dp.saveStreet}</button>
                <button type="button" className="btn" onClick={() => setStreetEdit(null)}>{dp.cancel}</button>
                {!editIsNew && (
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
                  {selectedStreet.streetGrade} {s.grade} · {selectedStreet.region} · {s.lastReviewed} {selectedStreet.lastReviewedAt}
                </p>
              </div>
              <div className="flex gap-2">
                <button className="btn" onClick={() => openStreetEdit(selectedStreet, false)}><Pencil size={16} /> {dp.editStreet}</button>
                <button className="btn btn-primary" onClick={() => onPick(selectedStreet.selectKey)}>{s.useForViewing}</button>
              </div>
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
                <PprList items={selectedPpr} emptyText={s.noPpr} onDelete={(id) => void deletePprItem(id)} />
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
