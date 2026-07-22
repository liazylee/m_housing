"use client";

import { useState } from "react";
import { useT } from "@/components/i18n";
import { FlagPill } from "@/components/ui/FlagPill";
import { Select } from "@/components/ui/fields";
import type { EvaluatedListing, Listing } from "@/lib/types";

export function Flags({
  evaluations,
  onStatusChange
}: {
  evaluations: EvaluatedListing[];
  onStatusChange: (listing: Listing) => void;
}) {
  const t = useT();
  const f = t.flags;
  const [severity, setSeverity] = useState("All");
  const rows = evaluations.flatMap(({ listing, evaluation }) =>
    (evaluation?.flags ?? []).map((flagItem) => ({ listing, flag: flagItem }))
  ).filter((row) => severity === "All" || row.flag.severity === severity);
  return (
    <section className="grid gap-4">
      <div className="panel flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{f.title}</h2>
        <Select label={f.filter} value={severity} options={["All", "Critical", "High", "Medium", "Info"]} onChange={setSeverity} />
      </div>
      <div className="grid gap-3">
        {rows.map(({ listing, flag }) => (
          <article key={`${listing.id}-${flag.id}`} className="panel">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm text-ink/70">{listing.address || f.unnamed}</p>
                <FlagPill flag={flag} />
                <p className="mt-2 text-sm text-ink/70">{flag.action}</p>
              </div>
              <Select
                label={f.status}
                value={listing.flagStatus[flag.id] ?? "unverified"}
                options={["unverified", "verified", "accepted", "abandoned"]}
                labels={f.statusLabels}
                onChange={(value) => onStatusChange({ ...listing, flagStatus: { ...listing.flagStatus, [flag.id]: value as Listing["flagStatus"][string] } })}
              />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
