"use client";

import { useT } from "@/components/i18n";
import type { RedFlag } from "@/lib/types";

export function FlagPill({ flag }: { flag: RedFlag }) {
  const t = useT();
  const tone = flag.severity === "Critical" ? "bg-clay text-abyss" : flag.severity === "High" ? "bg-clay/15 text-clay" : flag.severity === "Medium" ? "bg-amber/10 text-amber" : "bg-moss/10 text-moss";
  return (
    <div className={`rounded-md p-3 text-sm ${tone}`}>
      <div className="font-bold">{t.options.severity[flag.severity]} · {flag.title}</div>
      <div className="mt-1">{flag.message}</div>
    </div>
  );
}
