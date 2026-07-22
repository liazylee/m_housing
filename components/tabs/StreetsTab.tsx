"use client";

import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { useT } from "@/components/i18n";
import { Metric } from "@/components/ui/metrics";
import { NumberField, Select } from "@/components/ui/fields";
import { apiJson } from "@/lib/api";
import { money } from "@/lib/format";
import { regionOptions, gradeOptions } from "@/lib/options";
import type { PprComparable, StreetListResult, StreetProfile } from "@/lib/types";

export function StreetsTab({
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
                <p className="text-sm text-ink/65">{street.region} · {street.streetGrade}{street.commuteMinutes > 0 ? ` · ${street.commuteMinutes} ${s.minutes}` : ""}</p>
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
