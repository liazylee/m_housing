"use client";

import { Plus } from "lucide-react";
import { useT } from "@/components/i18n";
import { ListingEditor } from "@/components/tabs/viewing/ListingEditor";
import { Watchlist } from "@/components/tabs/viewing/Watchlist";
import { Segmented } from "@/components/ui/Segmented";
import type { EvaluatedListing, Listing, ListingEvaluation, PprComparable, StreetProfile } from "@/lib/types";

// List -> detail: the list of saved records is the default view, the editor is
// where a single record is filled in. Red flags live on the cards (badge) and
// inside the editor's evaluation card; "flagged" filters the list.
export type ViewingView = "list" | "editor";
export type ViewingFilter = "all" | "flagged";

export function ViewingTab({
  view,
  onViewChange,
  filter,
  onFilterChange,
  draft,
  setDraft,
  draftStreet,
  streetsReady,
  ppr,
  draftEvaluation,
  evaluations,
  onSaveListing,
  onDeleteListing,
  onOpenListing,
  onNew,
  onBrowseStreets
}: {
  view: ViewingView;
  onViewChange: (view: ViewingView) => void;
  filter: ViewingFilter;
  onFilterChange: (filter: ViewingFilter) => void;
  draft: Listing;
  setDraft: (listing: Listing) => void;
  draftStreet: StreetProfile | undefined;
  streetsReady: boolean;
  ppr: PprComparable[];
  draftEvaluation: ListingEvaluation | null;
  evaluations: EvaluatedListing[];
  onSaveListing: (listing: Listing) => Promise<void>;
  onDeleteListing: (id: string) => Promise<void>;
  // Guarded open (dirty-draft confirm) owned by the root component.
  onOpenListing: (listing: Listing) => void;
  onNew: () => void;
  onBrowseStreets: () => void;
}) {
  const t = useT();
  if (view === "editor") {
    return (
      <ListingEditor
        draft={draft}
        setDraft={setDraft}
        street={draftStreet}
        streetsReady={streetsReady}
        ppr={ppr}
        evaluation={draftEvaluation}
        onSave={onSaveListing}
        onDelete={onDeleteListing}
        onBack={() => onViewChange("list")}
        onBrowseStreets={onBrowseStreets}
      />
    );
  }
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button className="btn btn-primary" onClick={onNew}>
          <Plus size={18} /> {t.dashboard.newViewing}
        </button>
        <Segmented
          options={[
            { key: "all", label: t.watchlist.filterAll },
            { key: "flagged", label: t.watchlist.filterFlagged }
          ]}
          value={filter}
          onChange={(key) => onFilterChange(key as ViewingFilter)}
        />
      </div>
      <Watchlist
        evaluations={evaluations}
        streetsReady={streetsReady}
        flagsOnly={filter === "flagged"}
        onEdit={onOpenListing}
      />
    </section>
  );
}
