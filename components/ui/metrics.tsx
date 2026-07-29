"use client";

export function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <div className="label">{label}</div>
      <div className="mt-1 break-words text-lg font-bold">{value}</div>
    </div>
  );
}

export function ExplainedMetric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <details className="metric group cursor-pointer open:bg-moss/5">
      <summary className="list-none">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="label">{label}</div>
            <div className="mt-1 break-words text-lg font-bold">{value}</div>
          </div>
          <span className="rounded-full border border-ink/15 px-2 py-0.5 text-xs font-bold text-ink/50 group-open:border-moss group-open:bg-moss group-open:text-abyss">?</span>
        </div>
      </summary>
      <div className="mt-3 rounded-md bg-abyss/40 p-3 text-sm leading-6 text-ink/70">
        {detail}
      </div>
    </details>
  );
}
