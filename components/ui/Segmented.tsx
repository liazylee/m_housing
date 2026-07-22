"use client";

export function Segmented({
  options,
  value,
  onChange
}: {
  options: Array<{ key: string; label: string }>;
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="flex rounded-md border border-ink/10 bg-white p-1">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          className={`flex-1 rounded px-3 py-2 text-sm font-semibold ${value === option.key ? "bg-moss text-white" : "text-ink/70"}`}
          onClick={() => onChange(option.key)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
