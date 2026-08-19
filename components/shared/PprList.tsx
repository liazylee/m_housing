"use client";

import { Trash2 } from "lucide-react";
import { useT } from "@/components/i18n";
import { money } from "@/lib/format";
import type { PprComparable } from "@/lib/types";

// The one PPR rendering used everywhere: street detail and the viewing aside
// use the "card" variant, the market browser uses the denser "row" variant.
// onDelete adds a per-item remove button (street page maintenance only).
export function PprList({
  items,
  variant = "card",
  warning,
  note,
  emptyText,
  onDelete
}: {
  items: PprComparable[];
  variant?: "card" | "row";
  warning?: string;
  note?: string;
  emptyText?: string;
  onDelete?: (id: string) => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-2">
      {warning && <p className="rounded-md bg-clay/15 p-2 text-sm text-clay">{warning}</p>}
      {note && <p className="text-sm text-ink/50">{note}</p>}
      {items.map((item) =>
        variant === "row" ? (
          <div key={item.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-ink/10 bg-white/5 p-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-semibold">{item.address}</span>
            <span className="text-ink/70">{item.date}</span>
            <span className="font-bold">{money.format(item.price)}</span>
          </div>
        ) : (
          <div key={item.id} className="flex items-start justify-between gap-2 rounded-md border border-ink/10 bg-white/5 p-3 text-sm">
            <div className="min-w-0">
              <div className="font-semibold">{item.address}</div>
              <div className="text-ink/70">{item.date} · {money.format(item.price)} · {item.bedrooms} {t.listing.beds}</div>
            </div>
            {onDelete && item.source !== "ppr" && (
              <button type="button" className="shrink-0 rounded p-1 text-clay hover:bg-clay/10" onClick={() => onDelete(item.id)}>
                <Trash2 size={16} />
              </button>
            )}
          </div>
        )
      )}
      {items.length === 0 && emptyText && <p className="text-sm text-ink/70">{emptyText}</p>}
    </div>
  );
}
