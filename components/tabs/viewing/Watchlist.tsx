"use client";

import { useT } from "@/components/i18n";
import { money } from "@/lib/format";
import type { EvaluatedListing, Listing } from "@/lib/types";

export function Watchlist({
  evaluations,
  streetsReady,
  onEdit
}: {
  evaluations: EvaluatedListing[];
  streetsReady: boolean;
  onEdit: (listing: Listing) => void;
}) {
  const t = useT();
  const w = t.watchlist;
  const gradeRank: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
  // Listings without an evaluation (missing street profile) sort last.
  const shortlist = [...evaluations].sort((a, b) => {
    const gradeDelta = (a.evaluation ? gradeRank[a.evaluation.grade] : 9) - (b.evaluation ? gradeRank[b.evaluation.grade] : 9);
    return gradeDelta || (b.evaluation?.score ?? 0) - (a.evaluation?.score ?? 0) || b.listing.visitDate.localeCompare(a.listing.visitDate);
  });
  return (
    <section className="grid gap-3">
      {shortlist.map(({ listing, street, evaluation }) => (
        <article key={listing.id} className="panel">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-base font-semibold">{listing.address || w.unnamed}</h3>
              {evaluation ? (
                <>
                  <p className="text-sm text-ink/70">{street?.name ?? listing.streetKey} · {money.format(listing.listingPrice)} · {evaluation.grade} / {evaluation.score}</p>
                  <p className="mt-2 text-sm text-ink/70">{evaluation.reasons}</p>
                </>
              ) : (
                <p className={`text-sm ${streetsReady ? "text-clay" : "text-ink/70"}`}>
                  {listing.streetKey} · {money.format(listing.listingPrice)} · {streetsReady ? w.streetMissing : t.loading}
                </p>
              )}
              {listing.rejectedReasons.length > 0 && <p className="mt-2 text-sm text-clay">{w.droppedReasons}: {listing.rejectedReasons.map((reason) => t.rejectedReasons[reason as keyof typeof t.rejectedReasons] ?? reason).join(t.valuation.reasonJoin)}</p>}
            </div>
            <button className="btn" onClick={() => onEdit(listing)}>{w.open}</button>
          </div>
        </article>
      ))}
      {shortlist.length === 0 && <div className="panel text-sm text-ink/70">{w.empty}</div>}
    </section>
  );
}
