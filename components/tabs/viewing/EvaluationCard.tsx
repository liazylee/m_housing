"use client";

import { useT } from "@/components/i18n";
import { FlagPill } from "@/components/ui/FlagPill";
import { Metric } from "@/components/ui/metrics";
import { money } from "@/lib/format";
import type { ListingEvaluation } from "@/lib/types";

export function EvaluationCard({ evaluation }: { evaluation: ListingEvaluation }) {
  const t = useT();
  const e = t.evaluation;
  return (
    <div className="panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">{e.conclusion}: {evaluation.conclusion}</h3>
          <p className="text-sm text-ink/70">{e.score} {evaluation.score} / 100 · {e.grade} {evaluation.grade}</p>
        </div>
        <span className={`rounded-md px-2 py-1 text-sm font-bold ${evaluation.budget.status === "Over budget" ? "bg-clay/15 text-clay" : "bg-moss/15 text-moss"}`}>
          {evaluation.budget.status}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Metric label={e.streetReferencePrice} value={money.format(evaluation.streetReferencePrice)} />
        <Metric label={e.valuationAnchor} value={e.valuationAnchorLabels[evaluation.valuationAnchor]} />
        <Metric label={e.modelFairPrice} value={money.format(evaluation.modelFairPrice)} />
        <Metric
          label={e.pprReferencePrice}
          value={
            evaluation.pprReferencePrice === null
              ? "n/a"
              : `${money.format(evaluation.pprReferencePrice)} · n=${evaluation.pprUsedCount} · w=${evaluation.pprWeight.toFixed(1)}${evaluation.pprIndexed ? ` · ${e.pprIndexedTag}` : ""}`
          }
        />
        <Metric label={e.propertyAdjustment} value={money.format(evaluation.propertyAdjustment)} />
        <Metric label={e.probePrice} value={money.format(evaluation.probePrice)} />
        <Metric label={e.suggestedMaxPrice} value={money.format(evaluation.suggestedMaxPrice)} />
        <Metric label={e.remainingCash} value={money.format(evaluation.budget.remainingCashAtPrice)} />
      </div>
      <div className="mt-3 rounded-md bg-white p-3 text-sm">
        <p><strong>{e.reasons}: </strong>{evaluation.reasons}</p>
        <p className="mt-1"><strong>{e.nextStep}: </strong>{evaluation.nextStep}</p>
      </div>
      <div className="mt-3 grid gap-2">
        {evaluation.flags.map((flag) => <FlagPill key={flag.id} flag={flag} />)}
      </div>
    </div>
  );
}
