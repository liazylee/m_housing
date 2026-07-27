"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Save, Trash2, Upload } from "lucide-react";
import { useT } from "@/components/i18n";
import { Metric } from "@/components/ui/metrics";
import { NumberField, SearchPicker, Select, TextField } from "@/components/ui/fields";
import { apiJson } from "@/lib/api";
import { downloadJson, exportBackup, importBackup } from "@/lib/backup";
import { money } from "@/lib/format";
import { regionOptions, gradeOptions } from "@/lib/options";
import { emptyPpr, emptyStreet } from "@/lib/seed";
import type { Listing, Poi, PprComparable, StreetListResult, StreetProfile } from "@/lib/types";

function parseCoord(text: string): number | undefined {
  const value = Number(text.trim());
  return text.trim() !== "" && Number.isFinite(value) ? value : undefined;
}

export function DataPanel({
  listings,
  lastBackupAt,
  onRefresh,
  onSaveStreet,
  onDeleteStreet,
  onSavePpr,
  onDeletePpr
}: {
  listings: Listing[];
  lastBackupAt: string;
  onRefresh: () => void;
  onSaveStreet: (street: StreetProfile) => void;
  onDeleteStreet: (selectKey: string) => void;
  onSavePpr: (item: PprComparable) => void;
  onDeletePpr: (id: string) => void;
}) {
  const t = useT();
  const dp = t.data;
  // Totals come from the paged endpoints (pageSize=1) instead of downloading
  // the full street/PPR tables just to count them.
  const streetTotalQuery = useQuery({
    queryKey: ["streets-total"],
    queryFn: () => apiJson<StreetListResult>("/api/streets?page=1&pageSize=1")
  });
  const pprTotalQuery = useQuery({
    queryKey: ["ppr-total"],
    queryFn: () => apiJson<{ total: number }>("/api/ppr?page=1&pageSize=1")
  });
  const [mode, setMode] = useState<"replace" | "merge">("merge");
  const [streetDraft, setStreetDraft] = useState<StreetProfile>(() => emptyStreet());
  const [pprDraft, setPprDraft] = useState<PprComparable>(() => emptyPpr(""));
  const [streetQuery, setStreetQuery] = useState("");
  const [streetMatches, setStreetMatches] = useState<StreetProfile[]>([]);
  const [pprQuery, setPprQuery] = useState("");
  const [pprMatches, setPprMatches] = useState<PprComparable[]>([]);
  const [pprStreetQuery, setPprStreetQuery] = useState("");
  const [pprStreetMatches, setPprStreetMatches] = useState<StreetProfile[]>([]);
  // Coordinates are edited as raw text (TextField) so partial input like
  // "53." survives typing; parsed once on submit.
  const [streetCoordsText, setStreetCoordsText] = useState({ lat: "", lng: "" });
  const queryClient = useQueryClient();
  const poisQuery = useQuery({ queryKey: ["pois"], queryFn: () => apiJson<Poi[]>("/api/pois") });
  const [poiDraft, setPoiDraft] = useState({ label: "", address: "", lat: "", lng: "" });
  const [poiManual, setPoiManual] = useState(false);
  const [poiBusy, setPoiBusy] = useState(false);
  const [poiError, setPoiError] = useState("");

  async function invalidatePoiCaches() {
    await queryClient.invalidateQueries({ queryKey: ["pois"] });
    await queryClient.invalidateQueries({ queryKey: ["street-distances"] });
  }

  async function addPoi() {
    setPoiBusy(true);
    setPoiError("");
    const body: Record<string, unknown> = { label: poiDraft.label, address: poiDraft.address };
    const lat = parseCoord(poiDraft.lat);
    const lng = parseCoord(poiDraft.lng);
    if (poiManual && lat != null && lng != null) {
      body.lat = lat;
      body.lng = lng;
    }
    // Raw fetch instead of apiJson: the 422 geocode miss needs its status code.
    const response = await fetch("/api/pois", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    setPoiBusy(false);
    if (!response.ok) {
      setPoiManual(true);
      setPoiError(response.status === 422 ? dp.poiGeocodeFailed : dp.poiSaveFailed);
      return;
    }
    setPoiDraft({ label: "", address: "", lat: "", lng: "" });
    setPoiManual(false);
    await invalidatePoiCaches();
  }

  async function removePoi(id: string) {
    await apiJson(`/api/pois/${encodeURIComponent(id)}`, { method: "DELETE" });
    await invalidatePoiCaches();
  }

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
        <h2 className="text-base font-semibold">{dp.title}</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <Metric label={dp.viewings} value={dp.count(listings.length)} />
          <Metric label={dp.streets} value={streetTotalQuery.data ? dp.count(streetTotalQuery.data.total) : "…"} />
          <Metric label={dp.pprSamples} value={pprTotalQuery.data ? dp.count(pprTotalQuery.data.total) : "…"} />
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
            void onSaveStreet({
              ...streetDraft,
              lat: parseCoord(streetCoordsText.lat),
              lng: parseCoord(streetCoordsText.lng),
              lastReviewedAt: new Date().toISOString().slice(0, 10)
            });
          }}
        >
          <h2 className="text-base font-semibold">{dp.streetCrud}</h2>
          <SearchPicker
            label={dp.searchLoadStreet}
            value={streetQuery}
            placeholder={dp.searchStreetPlaceholder}
            onChange={(value) => void searchStreetDrafts(value)}
            results={streetMatches}
            render={(street) => `${street.name || street.selectKey} · ${street.region} · ${street.streetGrade}`}
            onPick={(street) => {
              setStreetDraft(street);
              setStreetCoordsText({
                lat: street.lat != null ? String(street.lat) : "",
                lng: street.lng != null ? String(street.lng) : ""
              });
              setStreetQuery(street.name || street.selectKey);
              setStreetMatches([]);
            }}
          />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <TextField label={dp.key} value={streetDraft.selectKey} onChange={(selectKey) => setStreetDraft({ ...streetDraft, selectKey })} required />
            <TextField label={dp.name} value={streetDraft.name} onChange={(name) => setStreetDraft({ ...streetDraft, name })} required />
            <Select label={t.streets.region} value={streetDraft.region} options={regionOptions} onChange={(region) => setStreetDraft({ ...streetDraft, region: region as StreetProfile["region"] })} />
            <Select label={dp.grade} value={streetDraft.streetGrade} options={gradeOptions} onChange={(streetGrade) => setStreetDraft({ ...streetDraft, streetGrade: streetGrade as StreetProfile["streetGrade"] })} />
            <NumberField label={dp.commuteMinutes} value={String(streetDraft.commuteMinutes)} onChange={(value) => setStreetDraft({ ...streetDraft, commuteMinutes: Number(value || 0) })} />
            <NumberField label={dp.locationScore} value={String(streetDraft.locationScore)} onChange={(value) => setStreetDraft({ ...streetDraft, locationScore: Number(value || 0) })} />
            <NumberField label={dp.bed3Low} value={String(streetDraft.bed3Low)} onChange={(value) => setStreetDraft({ ...streetDraft, bed3Low: Number(value || 0) })} />
            <NumberField label={dp.bed3High} value={String(streetDraft.bed3High)} onChange={(value) => setStreetDraft({ ...streetDraft, bed3High: Number(value || 0) })} />
            <NumberField label={dp.bed4Low} value={String(streetDraft.bed4Low)} onChange={(value) => setStreetDraft({ ...streetDraft, bed4Low: Number(value || 0) })} />
            <NumberField label={dp.bed4High} value={String(streetDraft.bed4High)} onChange={(value) => setStreetDraft({ ...streetDraft, bed4High: Number(value || 0) })} />
            <TextField label={dp.streetLat} value={streetCoordsText.lat} onChange={(lat) => setStreetCoordsText({ ...streetCoordsText, lat })} />
            <TextField label={dp.streetLng} value={streetCoordsText.lng} onChange={(lng) => setStreetCoordsText({ ...streetCoordsText, lng })} />
          </div>
          <TextField label={dp.planningDetail} value={streetDraft.planningRiskDetail} onChange={(planningRiskDetail) => setStreetDraft({ ...streetDraft, planningRiskDetail })} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary"><Save size={18} /> {dp.saveStreet}</button>
            <button type="button" className="btn" onClick={() => { setStreetDraft(emptyStreet()); setStreetCoordsText({ lat: "", lng: "" }); setStreetQuery(""); setStreetMatches([]); }}><Plus size={18} /> {dp.newStreet}</button>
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
          <h2 className="text-base font-semibold">{dp.pprCrud}</h2>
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
            <button type="button" className="btn" onClick={() => { setPprDraft(emptyPpr("")); setPprQuery(""); setPprMatches([]); setPprStreetQuery(""); setPprStreetMatches([]); }}><Plus size={18} /> {dp.newPpr}</button>
            <button type="button" className="btn text-clay" onClick={() => void onDeletePpr(pprDraft.id)}><Trash2 size={18} /> {dp.deletePpr}</button>
          </div>
        </form>
      </div>

      <form
        className="panel grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void addPoi();
        }}
      >
        <h2 className="text-base font-semibold">{dp.poiTitle}</h2>
        <p className="text-sm text-ink/70">{dp.poiNote}</p>
        <div className="grid gap-2">
          {(poisQuery.data ?? []).map((poi) => (
            <div key={poi.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ink/10 bg-white px-3 py-2 text-sm">
              <div className="min-w-0">
                <span className="font-semibold">{poi.label}</span>
                {poi.address && <span className="ml-2 text-ink/50">{poi.address}</span>}
                <span className="ml-2 text-ink/50">({poi.lat.toFixed(5)}, {poi.lng.toFixed(5)}) · {dp.poiSourceLabels[poi.source] ?? poi.source}</span>
              </div>
              <button type="button" className="btn text-clay" onClick={() => void removePoi(poi.id)}>
                <Trash2 size={16} /> {dp.poiDelete}
              </button>
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={dp.poiLabel} value={poiDraft.label} onChange={(label) => setPoiDraft({ ...poiDraft, label })} required />
          <TextField label={dp.poiAddress} value={poiDraft.address} onChange={(address) => setPoiDraft({ ...poiDraft, address })} />
          {poiManual && (
            <>
              <TextField label={dp.streetLat} value={poiDraft.lat} onChange={(lat) => setPoiDraft({ ...poiDraft, lat })} />
              <TextField label={dp.streetLng} value={poiDraft.lng} onChange={(lng) => setPoiDraft({ ...poiDraft, lng })} />
            </>
          )}
        </div>
        {poiError && <p className="rounded-md bg-clay/15 p-2 text-sm text-clay">{poiError}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" disabled={poiBusy}><Plus size={18} /> {poiBusy ? dp.poiAdding : dp.poiAdd}</button>
        </div>
      </form>
    </section>
  );
}
