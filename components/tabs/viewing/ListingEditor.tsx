"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Save, Trash2 } from "lucide-react";
import { useT } from "@/components/i18n";
import { PprList } from "@/components/shared/PprList";
import { StreetDistances } from "@/components/shared/StreetDistances";
import { Checklist } from "@/components/tabs/viewing/Checklist";
import { EvaluationCard } from "@/components/tabs/viewing/EvaluationCard";
import { ScrapePanel } from "@/components/tabs/viewing/ScrapePanel";
import { CheckboxGroup, NumberField, SearchPicker, Select, TextField } from "@/components/ui/fields";
import { apiJson } from "@/lib/api";
import { money } from "@/lib/format";
import { optionSets } from "@/lib/options";
import { streetLocationLabel } from "@/lib/streetKey";
import type { BuyerSetting, Listing, ListingEvaluation, PprComparable, StreetLookupItem, StreetProfile } from "@/lib/types";

export function ListingEditor({
  draft,
  setDraft,
  street,
  streetsReady,
  ppr,
  evaluation,
  onSave,
  onDelete,
  onBack,
  onBrowseStreets
}: {
  draft: Listing;
  setDraft: (listing: Listing) => void;
  street?: StreetProfile;
  streetsReady: boolean;
  ppr: PprComparable[];
  evaluation: ListingEvaluation | null;
  onSave: (listing: Listing) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onBack: () => void;
  onBrowseStreets: () => void;
}) {
  const t = useT();
  const l = t.listing;
  const streetPpr = ppr.filter((item) => item.streetKey === draft.streetKey);
  const visibleStreetPpr = streetPpr.slice(0, 10);
  const update = (patch: Partial<Listing>) => setDraft({ ...draft, ...patch });
  // Buyer's own county (Settings) ranks first in the street search.
  const settingQuery = useQuery({ queryKey: ["settings"], queryFn: () => apiJson<BuyerSetting>("/api/settings") });
  const preferCounty = settingQuery.data?.homeCounty;
  const needsRejectedReason = ["Lost", "Withdrawn", "Not pursuing"].includes(draft.offerStatus);
  const [streetQuery, setStreetQuery] = useState("");
  const [streetMatches, setStreetMatches] = useState<StreetLookupItem[]>([]);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  async function handleSave() {
    setSaveState("saving");
    try {
      await onSave(draft);
      setSaveState("saved");
      window.setTimeout(() => setSaveState((state) => (state === "saved" ? "idle" : state)), 2000);
    } catch {
      setSaveState("error");
    }
  }
  // Drop any half-typed street search when the draft is swapped out
  // (New record / Delete / opening another listing).
  useEffect(() => {
    setStreetQuery("");
    setStreetMatches([]);
    setSaveState("idle");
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
      const prefer = preferCounty ? `&prefer=${encodeURIComponent(preferCounty)}` : "";
      const results = await apiJson<StreetLookupItem[]>(`/api/lookup/streets?q=${encodeURIComponent(query)}&limit=10${prefer}`);
      if (requestId === streetRequestId.current) setStreetMatches(results);
    } catch {
      if (requestId === streetRequestId.current) setStreetMatches([]);
    }
  }
  function clearStreetSearch() {
    streetRequestId.current += 1;
    setStreetQuery("");
    setStreetMatches([]);
  }
  const evalRef = useRef<HTMLElement | null>(null);
  // Progressive disclosure: only Basics stays expanded; each folded section
  // advertises how many of its fields are already filled in.
  const conditionFilled = [
    draft.ber !== "Unknown",
    draft.heating !== "unknown",
    draft.renovation !== "unknown",
    draft.garden !== "unknown",
    draft.gardenOrientation !== "Unknown",
    draft.parking !== "unknown"
  ].filter(Boolean).length;
  const observationsFilled = [
    draft.light !== "unknown",
    draft.noise !== "unknown",
    draft.neighbourImpression !== "unknown",
    draft.layoutScore !== "unknown",
    draft.resaleScore !== "unknown",
    draft.planningRisk !== "Unknown",
    draft.repairCost != null
  ].filter(Boolean).length;
  const transactionFilled = [draft.daysOnMarket != null, draft.viewingHeat !== "unknown", true].filter(Boolean).length;
  const notesFilled = [Boolean(draft.description?.trim()), Boolean(draft.personalNotes?.trim())].filter(Boolean).length;
  const foldedSection = (label: string, filled: number, total: number, children: React.ReactNode) => (
    <details className="rounded-md border border-ink/10 bg-white/5 p-3">
      <summary className="cursor-pointer text-base font-semibold">
        {label} <span className="text-sm font-normal text-ink/50">{filled}/{total}</span>
      </summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
    </details>
  );
  return (
    <section className="grid gap-4 lg:grid-cols-[1fr_0.85fr]">
      <form className="panel grid gap-3" onSubmit={(event) => { event.preventDefault(); void handleSave(); }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button type="button" className="btn" onClick={onBack}><ArrowLeft size={18} /> {l.backToList}</button>
            <h2 className="text-base font-semibold">{l.title}</h2>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn text-clay"
              onClick={() => {
                if (window.confirm(l.deleteConfirm)) void onDelete(draft.id);
              }}
            >
              <Trash2 size={18} /> {l.delete}
            </button>
            <button className="btn btn-primary" disabled={saveState === "saving" || (needsRejectedReason && draft.rejectedReasons.length === 0)}>
              <Save size={18} /> {saveState === "saving" ? l.saving : saveState === "saved" ? l.saved : l.save}
            </button>
          </div>
        </div>
        {saveState === "error" && <p className="rounded-md bg-clay/15 p-3 text-sm text-clay">{l.saveFailed}</p>}
        {needsRejectedReason && draft.rejectedReasons.length === 0 && (
          <p className="rounded-md bg-clay/15 p-3 text-sm text-clay">{l.reasonRequired}</p>
        )}

        <div className="rounded-md border border-moss/30 bg-moss/5 p-3">
          <p className="mb-2 text-sm font-semibold text-moss">{l.scrapeLead}</p>
          <ScrapePanel
            url={draft.listingUrl ?? ""}
            onUrlChange={(listingUrl) => update({ listingUrl })}
            onApply={(patch, matchedStreetKey) => {
              update(matchedStreetKey ? { ...patch, streetKey: matchedStreetKey } : patch);
              if (matchedStreetKey) clearStreetSearch();
            }}
          />
        </div>

        <h3 className="text-base font-semibold">{l.sectionBasics}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={l.address} value={draft.address} onChange={(address) => update({ address })} />
          <div className="grid min-w-0 content-start gap-1">
            <SearchPicker
              label={l.street}
              value={streetQuery}
              placeholder={l.streetSearchPlaceholder}
              onChange={(value) => void searchStreetOptions(value)}
              results={streetMatches}
              render={(item) => `${item.name || item.selectKey} · ${streetLocationLabel(item, true) || l.streetNoTown}`}
              onPick={(item) => {
                update({ streetKey: item.selectKey });
                clearStreetSearch();
              }}
              selectedLabel={draft.streetKey ? (street ? `${street.name} · ${streetLocationLabel(street) || l.streetNoTown}` : draft.streetKey) : undefined}
              onClear={() => update({ streetKey: "" })}
            />
            <button type="button" className="justify-self-start text-sm text-ink/50 underline" onClick={onBrowseStreets}>
              {l.browseStreets}
            </button>
          </div>
          <TextField label={l.date} type="date" value={draft.visitDate} onChange={(visitDate) => update({ visitDate })} />
          <NumberField label={l.price} value={String(draft.listingPrice || "")} onChange={(value) => update({ listingPrice: Number(value || 0) })} />
          <Select label={l.bedrooms} value={String(draft.bedrooms)} options={optionSets.bedrooms} labels={t.options.unknown} onChange={(value) => update({ bedrooms: value === "unknown" ? "unknown" : Number(value) as Listing["bedrooms"] })} />
          <NumberField label={l.bathrooms} value={draft.bathrooms ? String(draft.bathrooms) : ""} placeholder={l.areaPlaceholder} onChange={(value) => update({ bathrooms: value ? Number(value) : undefined })} />
          <Select label={l.propertyType} value={draft.propertyType} options={optionSets.propertyType} labels={t.options.propertyType} onChange={(propertyType) => update({ propertyType })} />
          <NumberField label={l.area} value={draft.sqm ? String(draft.sqm) : ""} placeholder={l.areaPlaceholder} onChange={(value) => update({ sqm: value ? Number(value) : undefined })} />
        </div>

        {foldedSection(l.sectionCondition, conditionFilled, 6, (
          <>
            <Select label={l.ber} value={draft.ber} options={optionSets.ber} labels={t.options.unknown} onChange={(ber) => update({ ber })} />
            <Select label={l.heating} value={draft.heating} options={optionSets.heating} labels={t.options.heating} onChange={(heating) => update({ heating })} />
            <Select label={l.renovation} value={draft.renovation} options={optionSets.renovation} labels={t.options.renovation} onChange={(renovation) => update({ renovation })} />
            <Select label={l.garden} value={draft.garden} options={optionSets.garden} labels={t.options.garden} onChange={(garden) => update({ garden })} />
            <Select label={l.orientation} value={draft.gardenOrientation} options={optionSets.orientation} labels={t.options.orientation} onChange={(gardenOrientation) => update({ gardenOrientation })} />
            <Select label={l.parking} value={draft.parking} options={optionSets.parking} labels={t.options.parking} onChange={(parking) => update({ parking })} />
          </>
        ))}

        {foldedSection(l.sectionObservations, observationsFilled, 7, (
          <>
            <Select label={l.light} value={draft.light} options={optionSets.impression} labels={t.options.impression} onChange={(light) => update({ light })} />
            <Select label={l.noise} value={draft.noise} options={optionSets.noise} labels={t.options.noise} onChange={(noise) => update({ noise })} />
            <Select label={l.neighbour} value={draft.neighbourImpression} options={["unknown", "positive", "neutral", "concern"]} labels={t.options.neighbour} onChange={(neighbourImpression) => update({ neighbourImpression })} />
            <Select label={l.layout} value={String(draft.layoutScore)} options={["unknown", "1", "2", "3", "4", "5"]} labels={t.options.unknown} onChange={(value) => update({ layoutScore: value === "unknown" ? "unknown" : Number(value) as Listing["layoutScore"] })} />
            <Select label={l.resale} value={String(draft.resaleScore)} options={["unknown", "1", "2", "3", "4", "5"]} labels={t.options.unknown} onChange={(value) => update({ resaleScore: value === "unknown" ? "unknown" : Number(value) as Listing["resaleScore"] })} />
            <Select label={l.planning} value={draft.planningRisk} options={optionSets.planning} labels={t.options.planning} onChange={(planningRisk) => update({ planningRisk })} />
            <NumberField label={l.repair} value={draft.repairCost ? String(draft.repairCost) : ""} placeholder={l.repairPlaceholder} onChange={(value) => update({ repairCost: value ? Number(value) : undefined })} />
          </>
        ))}

        {foldedSection(l.sectionTransaction, transactionFilled, 3, (
          <>
            <NumberField label={l.daysOnMarket} value={draft.daysOnMarket ? String(draft.daysOnMarket) : ""} placeholder={l.areaPlaceholder} onChange={(value) => update({ daysOnMarket: value ? Number(value) : undefined })} />
            <Select label={l.heat} value={draft.viewingHeat} options={optionSets.heat} labels={t.options.heat} onChange={(viewingHeat) => update({ viewingHeat })} />
            <Select label={l.status} value={draft.offerStatus} options={optionSets.status} labels={t.options.status} onChange={(offerStatus) => update({ offerStatus })} />
          </>
        ))}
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

        {foldedSection(l.sectionNotes, notesFilled, 2, (
          <>
            <label className="field sm:col-span-2">
              <span className="label">{l.description}</span>
              <textarea className="input min-h-28" value={draft.description ?? ""} onChange={(event) => update({ description: event.target.value })} />
            </label>
            <label className="field sm:col-span-2">
              <span className="label">{l.personalNotes}</span>
              <textarea className="input min-h-28" value={draft.personalNotes ?? ""} onChange={(event) => update({ personalNotes: event.target.value })} />
            </label>
          </>
        ))}
      </form>
      <aside ref={evalRef} className="grid content-start gap-4">
        {evaluation ? (
          <EvaluationCard
            evaluation={evaluation}
            flagStatus={draft.flagStatus}
            onFlagStatusChange={(flagId, status) => update({ flagStatus: { ...draft.flagStatus, [flagId]: status } })}
          />
        ) : (
          <div className="panel text-sm text-ink/70">
            {draft.streetKey ? (streetsReady ? l.streetMissing : l.streetNotLoaded) : l.noStreetSelected}
          </div>
        )}
        {draft.streetKey && <StreetDistances streetKey={draft.streetKey} street={street} />}
        {draft.streetKey && (
          <div className="panel">
            <h3 className="text-base font-semibold">{l.pprCompare}</h3>
            <div className="mt-3">
              <PprList
                items={visibleStreetPpr}
                warning={streetPpr.length < 3 ? l.pprInsufficient : undefined}
                note={streetPpr.length > 10 ? l.pprShowingRecent(streetPpr.length) : undefined}
              />
            </div>
          </div>
        )}
      </aside>
      {evaluation && (
        // Mobile-only sticky verdict bar: the evaluation card sits below the
        // form on small screens, so surface the conclusion while typing.
        <button
          type="button"
          className="fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex items-center justify-between gap-2 rounded-lg bg-moss px-3 py-2 text-sm text-abyss shadow-glow lg:hidden"
          onClick={() => evalRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
        >
          <span className="min-w-0 truncate font-semibold">{evaluation.conclusion}</span>
          <span className="shrink-0">
            {t.evaluation.suggestedMaxPrice}: {evaluation.priceBasisReliable ? money.format(evaluation.suggestedMaxPrice) : t.evaluation.noPriceBasis}
          </span>
          <span className="shrink-0 rounded bg-abyss/20 px-1.5 py-0.5 font-semibold">🚩 {evaluation.flags.length}</span>
        </button>
      )}
    </section>
  );
}
