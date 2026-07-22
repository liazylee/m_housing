"use client";

import type { RedFlag } from "@/lib/types";

export function FlagPill({ flag }: { flag: RedFlag }) {
  const tone = flag.severity === "Critical" ? "bg-clay text-white" : flag.severity === "High" ? "bg-clay/15 text-clay" : flag.severity === "Medium" ? "bg-yellow-100 text-yellow-900" : "bg-moss/10 text-moss";
  return (
    <div className={`rounded-md p-3 text-sm ${tone}`}>
      <div className="font-bold">{flag.severity} · {flag.title}</div>
      <div className="mt-1">{flag.message}</div>
    </div>
  );
}
