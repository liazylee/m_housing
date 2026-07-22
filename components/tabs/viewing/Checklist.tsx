"use client";

import { useT } from "@/components/i18n";
import { Select } from "@/components/ui/fields";
import type { Listing } from "@/lib/types";

export function Checklist({ listing, onChange }: { listing: Listing; onChange: (patch: Partial<Listing>) => void }) {
  const t = useT();
  const fields = Object.entries(t.checklist.fields);
  return (
    <div className="grid gap-3">
      <h3 className="text-lg font-bold">{t.checklist.heading}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([key, field]) => {
          const optionKeys = Object.keys(field.options);
          const fallback = optionKeys[optionKeys.length - 1];
          return (
            <Select
              key={key}
              label={field.label}
              value={listing.checklist[key] ?? fallback}
              options={optionKeys}
              labels={field.options}
              onChange={(value) => onChange({ checklist: { ...listing.checklist, [key]: value } })}
            />
          );
        })}
      </div>
    </div>
  );
}
