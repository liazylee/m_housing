"use client";

import { useT } from "@/components/i18n";
import { FlagPill } from "@/components/ui/FlagPill";
import { Metric } from "@/components/ui/metrics";
import { Select } from "@/components/ui/fields";
import { money } from "@/lib/format";
import type { Listing, ListingEvaluation } from "@/lib/types";

export function EvaluationCard({
  evaluation,
  flagStatus,
  onFlagStatusChange
}: {
  evaluation: ListingEvaluation;
  // When provided, each flag gets an inline status select so flags are
  // handled where they are seen instead of on a separate view.
  flagStatus?: Listing["flagStatus"];
  onFlagStatusChange?: (flagId: string, status: Listing["flagStatus"][string]) => void;
}) {
  const t = useT();
  const e = t.evaluation;
  const priceValue = (value: number) => (evaluation.priceBasisReliable ? money.format(value) : e.noPriceBasis);
  return (
    <div className="panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">{e.conclusion}: {evaluation.conclusion}</h3>
          <p className="text-sm text-ink/70">{e.score} {evaluation.score} / 100 · {e.grade} {evaluation.grade}</p>
        </div>
        <span
          className={`rounded-md px-2 py-1 text-sm font-bold ${
            evaluation.budget.status === "Over budget"
              ? "bg-clay/15 text-clay"
              : evaluation.budget.status === "Comfortable"
                ? "bg-moss/15 text-moss"
                : "bg-amber/10 text-amber"
          }`}
        >
          {t.budgetStatus[evaluation.budget.status]}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Metric label={e.suggestedMaxPrice} value={priceValue(evaluation.suggestedMaxPrice)} />
        <Metric label={e.remainingCash} value={money.format(evaluation.budget.remainingCashAtPrice)} />
      </div>
      {!evaluation.priceBasisReliable && evaluation.areaReference && (
        <p className="mt-2 rounded-md bg-white/5 p-2 text-xs text-ink/70">
          {e.areaReference(evaluation.areaReference.label, e.areaReferenceLevels[evaluation.areaReference.level])}
          {" · "}
          {e.areaReferenceValue(
            money.format(evaluation.areaReference.stats.p25 ?? 0),
            money.format(evaluation.areaReference.stats.p75 ?? 0),
            money.format(evaluation.areaReference.stats.median ?? 0),
            evaluation.areaReference.stats.count
          )}
        </p>
      )}
      <div className="mt-3 rounded-md bg-white/5 p-3 text-sm">
        <p><strong>{e.reasons}: </strong>{evaluation.reasons}</p>
        <p className="mt-1"><strong>{e.nextStep}: </strong>{evaluation.nextStep}</p>
      </div>
      <details className="mt-3 rounded-md bg-white/5 p-3">
        <summary className="cursor-pointer text-sm font-semibold">{e.calcDetails}</summary>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Metric label={e.streetReferencePrice} value={money.format(evaluation.streetReferencePrice)} />
          <Metric label={e.valuationAnchor} value={e.valuationAnchorLabels[evaluation.valuationAnchor]} />
          <Metric label={e.modelFairPrice} value={priceValue(evaluation.modelFairPrice)} />
          <Metric
            label={e.pprReferencePrice}
            value={
              evaluation.pprReferencePrice === null
                ? "n/a"
                : `${money.format(evaluation.pprReferencePrice)} · n=${evaluation.pprUsedCount} · w=${evaluation.pprWeight.toFixed(1)}${evaluation.pprIndexed ? ` · ${e.pprIndexedTag}` : ""}`
            }
          />
          <Metric label={e.propertyAdjustment} value={money.format(evaluation.propertyAdjustment)} />
          <Metric label={e.probePrice} value={priceValue(evaluation.probePrice)} />
        </div>
      </details>
      <div className="mt-3 grid gap-2">
        {evaluation.flags.map((flag) => (
          <div key={flag.id} className="grid gap-2">
            <FlagPill flag={flag} />
            {flagStatus && onFlagStatusChange && (
              <Select
                label={t.flags.status}
                value={flagStatus[flag.id] ?? "unverified"}
                options={["unverified", "verified", "accepted", "abandoned"]}
                labels={t.flags.statusLabels}
                onChange={(value) => onFlagStatusChange(flag.id, value as Listing["flagStatus"][string])}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
