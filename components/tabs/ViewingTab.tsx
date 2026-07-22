"use client";

import { useT } from "@/components/i18n";
import { Flags } from "@/components/tabs/viewing/Flags";
import { ListingEditor } from "@/components/tabs/viewing/ListingEditor";
import { Watchlist } from "@/components/tabs/viewing/Watchlist";
import { Segmented } from "@/components/ui/Segmented";
import type { EvaluatedListing, Listing, ListingEvaluation, PprComparable, StreetProfile } from "@/lib/types";

export type ViewingView = "record" | "shortlist" | "flags";

export function ViewingTab({
  view,
  onViewChange,
  draft,
  setDraft,
  draftStreet,
  streetsReady,
  ppr,
  draftEvaluation,
  evaluations,
  onSaveListing,
  onDeleteListing,
  onFresh
}: {
  view: ViewingView;
  onViewChange: (view: ViewingView) => void;
  draft: Listing;
  setDraft: (listing: Listing) => void;
  draftStreet: StreetProfile | undefined;
  streetsReady: boolean;
  ppr: PprComparable[];
  draftEvaluation: ListingEvaluation | null;
  evaluations: EvaluatedListing[];
  onSaveListing: (listing: Listing) => Promise<void>;
  onDeleteListing: (id: string) => Promise<void>;
  onFresh: () => void;
}) {
  const t = useT();
  return (
    <section className="grid gap-4">
      <Segmented
        options={[
          { key: "record", label: t.viewingViews.record },
          { key: "shortlist", label: t.viewingViews.shortlist },
          { key: "flags", label: t.viewingViews.flags }
        ]}
        value={view}
        onChange={(key) => onViewChange(key as ViewingView)}
      />
      {view === "record" && (
        <ListingEditor
          draft={draft}
          setDraft={setDraft}
          street={draftStreet}
          streetsReady={streetsReady}
          ppr={ppr}
          evaluation={draftEvaluation}
          onSave={onSaveListing}
          onDelete={onDeleteListing}
          onFresh={onFresh}
        />
      )}
      {view === "shortlist" && (
        <Watchlist
          evaluations={evaluations}
          streetsReady={streetsReady}
          onEdit={(listing) => {
            setDraft(listing);
            onViewChange("record");
          }}
        />
      )}
      {view === "flags" && <Flags evaluations={evaluations} onStatusChange={onSaveListing} />}
    </section>
  );
}
