"use client";

import { useState } from "react";
import { chartMoney } from "@/lib/format";
import { palette } from "@/lib/palette";

export type TrendSeries = { label: string; color: string; values: Array<number | null> };

export function TrendChart({
  xLabels,
  series,
  band,
  refLines = [],
  height = 240,
  xTickEvery = 1,
  yFormat = chartMoney
}: {
  xLabels: string[];
  series: TrendSeries[];
  band?: { lower: Array<number | null>; upper: Array<number | null> };
  refLines?: Array<{ y: number; label: string }>;
  height?: number;
  xTickEvery?: number;
  yFormat?: (value: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 720;
  const pad = { top: 14, right: 16, bottom: 26, left: 54 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const numeric = [
    ...series.flatMap((line) => line.values.filter((value): value is number => value !== null)),
    ...(band ? [...band.lower, ...band.upper].filter((value): value is number => value !== null) : []),
    ...refLines.map((line) => line.y)
  ];
  if (numeric.length === 0 || xLabels.length === 0) return null;
  const yMin = Math.min(...numeric) * 0.97;
  const yMax = Math.max(...numeric) * 1.03 || 1;
  const xAt = (index: number) => pad.left + (xLabels.length === 1 ? innerWidth / 2 : (index / (xLabels.length - 1)) * innerWidth);
  const yAt = (value: number) => pad.top + innerHeight - ((value - yMin) / (yMax - yMin || 1)) * innerHeight;
  const linePath = (values: Array<number | null>) => {
    let path = "";
    let previousWasNull = true;
    values.forEach((value, index) => {
      if (value === null) {
        previousWasNull = true;
        return;
      }
      path += `${previousWasNull ? "M" : "L"}${xAt(index).toFixed(1)},${yAt(value).toFixed(1)}`;
      previousWasNull = false;
    });
    return path;
  };
  const bandPoints = band
    ? xLabels
        .map((_, index) => ({ index, lower: band.lower[index], upper: band.upper[index] }))
        .filter((point): point is { index: number; lower: number; upper: number } => point.lower !== null && point.upper !== null)
    : [];
  const bandPath = bandPoints.length > 1
    ? `M${bandPoints.map((point) => `${xAt(point.index).toFixed(1)},${yAt(point.upper).toFixed(1)}`).join("L")}L${[...bandPoints].reverse().map((point) => `${xAt(point.index).toFixed(1)},${yAt(point.lower).toFixed(1)}`).join("L")}Z`
    : "";
  const yTicks = [0, 1, 2, 3].map((step) => yMin + ((yMax - yMin) * step) / 3);
  const lastLabeled = lastIndexWithValue(series[0].values);

  function handlePointer(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const relativeX = ((event.clientX - rect.left) / rect.width) * width;
    const fraction = (relativeX - pad.left) / innerWidth;
    const index = Math.round(fraction * (xLabels.length - 1));
    setHover(Math.min(xLabels.length - 1, Math.max(0, index)));
  }

  return (
    <div className="relative">
      {series.length > 1 && (
        <div className="mb-1 flex flex-wrap gap-4 text-xs text-ink/70">
          {series.map((line) => (
            <span key={line.label} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: line.color }} /> {line.label}
            </span>
          ))}
        </div>
      )}
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" onPointerMove={handlePointer} onPointerLeave={() => setHover(null)}>
        {yTicks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={yAt(tick)} y2={yAt(tick)} stroke={palette.ink} strokeOpacity={0.08} />
            <text x={pad.left - 6} y={yAt(tick) + 4} textAnchor="end" fontSize={11} fill={palette.ink} fillOpacity={0.55}>{yFormat(tick)}</text>
          </g>
        ))}
        {xLabels.map((label, index) =>
          index % xTickEvery === 0 ? (
            <text key={label + index} x={xAt(index)} y={height - 8} textAnchor="middle" fontSize={11} fill={palette.ink} fillOpacity={0.55}>
              {label}
            </text>
          ) : null
        )}
        {bandPath && <path d={bandPath} fill={palette.chartBlue} fillOpacity={0.12} />}
        {refLines.map((line) => (
          <g key={line.label}>
            <line x1={pad.left} x2={width - pad.right} y1={yAt(line.y)} y2={yAt(line.y)} stroke={palette.ink} strokeOpacity={0.45} strokeDasharray="5 4" strokeWidth={1.5} />
            <text x={width - pad.right} y={yAt(line.y) - 5} textAnchor="end" fontSize={11} fill={palette.ink} fillOpacity={0.7}>
              {line.label} {yFormat(line.y)}
            </text>
          </g>
        ))}
        {series.map((line) => (
          <path key={line.label} d={linePath(line.values)} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {lastLabeled !== null && series[0].values[lastLabeled] !== null && (
          <text
            x={Math.min(xAt(lastLabeled), width - pad.right - 4)}
            y={yAt(series[0].values[lastLabeled] as number) - 8}
            textAnchor="end"
            fontSize={11}
            fontWeight={700}
            fill={palette.ink}
            fillOpacity={0.8}
          >
            {yFormat(series[0].values[lastLabeled] as number)}
          </text>
        )}
        {hover !== null && (
          <g>
            <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.top} y2={height - pad.bottom} stroke={palette.ink} strokeOpacity={0.3} />
            {series.map((line) =>
              line.values[hover] !== null ? (
                <circle key={line.label} cx={xAt(hover)} cy={yAt(line.values[hover] as number)} r={4} fill={line.color} stroke={palette.paper} strokeWidth={2} />
              ) : null
            )}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-md border border-ink/15 bg-white px-2.5 py-1.5 text-xs shadow-sm"
          style={{ left: `${(xAt(hover) / width) * 100}%`, transform: xAt(hover) > width / 2 ? "translateX(-105%)" : "translateX(8px)" }}
        >
          <div className="font-bold">{xLabels[hover]}</div>
          {series.map((line) => (
            <div key={line.label} className="mt-0.5 flex items-center gap-1.5 text-ink/70">
              <span className="inline-block h-2 w-2 rounded-sm" style={{ background: line.color }} />
              {line.label}: {line.values[hover] === null ? "n/a" : yFormat(line.values[hover] as number)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function lastIndexWithValue(values: Array<number | null>): number | null {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    if (values[i] !== null) return i;
  }
  return null;
}
