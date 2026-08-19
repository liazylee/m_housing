"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useT } from "@/components/i18n";
import { Select, TextField } from "@/components/ui/fields";
import { apiJson } from "@/lib/api";
import { IRISH_COUNTIES } from "@/lib/streetKey";
import type { BuyerSetting, MarketSnapshot, Poi } from "@/lib/types";

function parseCoord(text: string): number | undefined {
  const value = Number(text.trim());
  return text.trim() !== "" && Number.isFinite(value) ? value : undefined;
}

// Settings → Commute & places: where the buyer is looking (default county /
// town / CSO area), the main workplace, and the user's own points of interest
// that street distances are measured against.
export function PlacesPanel({ setting, onSaveSetting }: { setting: BuyerSetting; onSaveSetting: (setting: BuyerSetting) => void }) {
  const t = useT();
  const p = t.places;
  const queryClient = useQueryClient();
  const poisQuery = useQuery({ queryKey: ["pois"], queryFn: () => apiJson<Poi[]>("/api/pois") });
  const homeCounty = setting.homeCounty ?? "";
  const townsQuery = useQuery({
    queryKey: ["towns", homeCounty],
    enabled: Boolean(homeCounty),
    queryFn: () => apiJson<string[]>(`/api/lookup/towns?county=${encodeURIComponent(homeCounty)}`)
  });
  // CSO area list comes with any market snapshot (empty until CSO is cached).
  const marketQuery = useQuery({ queryKey: ["market", "-"], queryFn: () => apiJson<MarketSnapshot>("/api/market?area=-") });
  const csoAreas = marketQuery.data?.areas ?? [];
  const csoLabels = Object.fromEntries(csoAreas.map((area) => [area.code, area.code === "-" ? p.allIreland : area.label]));
  const pois = poisQuery.data ?? [];
  const mainWorkplace = pois.some((poi) => poi.id === setting.mainWorkplace) ? setting.mainWorkplace : "";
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
      setPoiError(response.status === 422 ? p.geocodeFailed : p.saveFailed);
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

  return (
    <>
    <section className="panel grid gap-3">
      <h2 className="text-base font-semibold">{p.areaTitle}</h2>
      <p className="text-sm text-ink/70">{p.areaNote}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label={p.homeCounty}
          value={homeCounty}
          options={["", ...IRISH_COUNTIES]}
          labels={{ "": p.anyCounty }}
          onChange={(county) => onSaveSetting({ ...setting, homeCounty: county || undefined, homeTown: undefined })}
        />
        <Select
          label={p.homeTown}
          value={setting.homeTown ?? ""}
          options={["", ...(townsQuery.data ?? [])]}
          labels={{ "": p.anyTown }}
          onChange={(town) => onSaveSetting({ ...setting, homeTown: town || undefined })}
        />
        {csoAreas.length > 0 ? (
          <Select
            label={p.csoArea}
            value={setting.csoArea && csoLabels[setting.csoArea] ? setting.csoArea : "-"}
            options={csoAreas.map((area) => area.code)}
            labels={csoLabels}
            onChange={(code) => onSaveSetting({ ...setting, csoArea: code === "-" ? undefined : code })}
          />
        ) : (
          <label className="field"><span className="label">{p.csoArea}</span><span className="text-sm text-ink/50">{p.csoNotCached}</span></label>
        )}
      </div>
    </section>
    <form
      className="panel grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void addPoi();
      }}
    >
      <h2 className="text-base font-semibold">{p.title}</h2>
      <p className="text-sm text-ink/70">{p.note}</p>
      {pois.length > 0 && (
        <Select
          label={p.mainWorkplace}
          value={mainWorkplace}
          options={["", ...pois.map((poi) => poi.id)]}
          labels={{ "": p.mainWorkplaceNone, ...Object.fromEntries(pois.map((poi) => [poi.id, poi.label])) }}
          onChange={(id) => onSaveSetting({ ...setting, mainWorkplace: id })}
        />
      )}
      {pois.length > 0 && <p className="-mt-2 text-xs text-ink/50">{p.mainWorkplaceNote}</p>}
      <div className="grid gap-2">
        {(poisQuery.data ?? []).map((poi) => (
          <div key={poi.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ink/10 bg-white/5 px-3 py-2 text-sm">
            <div className="min-w-0">
              <span className="font-semibold">{poi.label}</span>
              {poi.address && <span className="ml-2 text-ink/50">{poi.address}</span>}
              <span className="ml-2 text-ink/50">({poi.lat.toFixed(5)}, {poi.lng.toFixed(5)}) · {p.sourceLabels[poi.source] ?? poi.source}</span>
            </div>
            <button type="button" className="btn text-clay" onClick={() => { if (window.confirm(p.deleteConfirm)) void removePoi(poi.id); }}>
              <Trash2 size={16} /> {p.delete}
            </button>
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={p.name} value={poiDraft.label} onChange={(label) => setPoiDraft({ ...poiDraft, label })} required />
        <TextField label={p.address} value={poiDraft.address} onChange={(address) => setPoiDraft({ ...poiDraft, address })} />
        {poiManual && (
          <>
            <TextField label={p.lat} value={poiDraft.lat} onChange={(lat) => setPoiDraft({ ...poiDraft, lat })} />
            <TextField label={p.lng} value={poiDraft.lng} onChange={(lng) => setPoiDraft({ ...poiDraft, lng })} />
          </>
        )}
      </div>
      {poiError && <p className="rounded-md bg-clay/15 p-2 text-sm text-clay">{poiError}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={poiBusy}><Plus size={18} /> {poiBusy ? p.adding : p.add}</button>
      </div>
    </form>
    </>
  );
}
