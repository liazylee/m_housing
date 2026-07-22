"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Plus, Save, Trash2 } from "lucide-react";
import { useT } from "@/components/i18n";
import { Checklist } from "@/components/tabs/viewing/Checklist";
import { EvaluationCard } from "@/components/tabs/viewing/EvaluationCard";
import { CheckboxGroup, NumberField, SearchPicker, Select, TextField } from "@/components/ui/fields";
import { apiJson } from "@/lib/api";
import { money } from "@/lib/format";
import { optionSets } from "@/lib/options";
import type { Listing, ListingEvaluation, PprComparable, StreetLookupItem, StreetProfile } from "@/lib/types";

export function ListingEditor({
  draft,
  setDraft,
  street,
  streetsReady,
  ppr,
  evaluation,
  onSave,
  onDelete,
  onFresh
}: {
  draft: Listing;
  setDraft: (listing: Listing) => void;
  street?: StreetProfile;
  streetsReady: boolean;
  ppr: PprComparable[];
  evaluation: ListingEvaluation | null;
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
  const [streetQuery, setStreetQuery] = useState("");
  const [streetMatches, setStreetMatches] = useState<StreetLookupItem[]>([]);
  // Drop any half-typed street search when the draft is swapped out
  // (New record / Delete / opening another listing).
  useEffect(() => {
    setStreetQuery("");
    setStreetMatches([]);
  }, [draft.id]);
  // Ignore out-of-order autocomplete responses.
  const streetRequestId = useRef(0);
  async function searchStreetOptions(query: string) {
    setStreetQuery(query);
    const requestId = ++streetRequestId.current;
    if (query.trim().length < 2) {
      setStreetMatches([]);
      return;
    }
    try {
      const results = await apiJson<StreetLookupItem[]>(`/api/lookup/streets?q=${encodeURIComponent(query)}&limit=10`);
      if (requestId === streetRequestId.current) setStreetMatches(results);
    } catch {
      if (requestId === streetRequestId.current) setStreetMatches([]);
    }
  }
  const runScrape = async (payload: { url?: string; html?: string }) => {
    setScraping(true);
    setScrapeError("");
    try {
      const patch = await apiJson<Partial<Listing>>("/api/scrape", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      let streetKey: string | undefined;
      if (patch.address) {
        try {
          const match = await apiJson<{ selectKey: string | null }>(`/api/lookup/street-match?address=${encodeURIComponent(patch.address)}`);
          streetKey = match.selectKey ?? undefined;
        } catch {
          streetKey = undefined;
        }
      }
      update(streetKey ? { ...patch, streetKey } : patch);
      if (streetKey) {
        streetRequestId.current += 1;
        setStreetQuery("");
        setStreetMatches([]);
      }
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
          <SearchPicker
            label={l.street}
            value={streetQuery}
            placeholder={street?.name ?? (draft.streetKey || l.streetSearchPlaceholder)}
            onChange={(value) => void searchStreetOptions(value)}
            results={streetMatches}
            render={(item) => `${item.name || item.selectKey} · ${item.region}`}
            onPick={(item) => {
              update({ streetKey: item.selectKey });
              streetRequestId.current += 1;
              setStreetQuery("");
              setStreetMatches([]);
            }}
          />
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
        {evaluation ? (
          <EvaluationCard evaluation={evaluation} />
        ) : (
          <div className="panel text-sm text-ink/70">
            {draft.streetKey ? (streetsReady ? l.streetMissing : l.streetNotLoaded) : l.noStreetSelected}
          </div>
        )}
        {draft.streetKey && (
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
        )}
      </aside>
    </section>
  );
}
