"use client";

import { useState } from "react";
import { palette } from "@/lib/palette";

export function StackedBarChart({
  xLabels,
  segments,
  height = 240,
  xTickEvery = 2
}: {
  xLabels: string[];
  segments: Array<{ label: string; color: string; values: number[] }>;
  height?: number;
  xTickEvery?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 720;
  const pad = { top: 14, right: 16, bottom: 26, left: 44 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  if (xLabels.length === 0) return null;
  const totals = xLabels.map((_, index) => segments.reduce((sum, segment) => sum + (segment.values[index] ?? 0), 0));
  const yMax = Math.max(...totals, 1) * 1.05;
  const slotWidth = innerWidth / xLabels.length;
  const barWidth = Math.min(38, slotWidth * 0.62);
  const yAt = (value: number) => pad.top + innerHeight - (value / yMax) * innerHeight;
  const yTicks = [0, 1, 2, 3].map((step) => (yMax * step) / 3);

  return (
    <div className="relative">
      <div className="mb-1 flex flex-wrap gap-4 text-xs text-ink/75">
        {segments.map((segment) => (
          <span key={segment.label} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: segment.color }} /> {segment.label}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" onPointerLeave={() => setHover(null)}>
        {yTicks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={yAt(tick)} y2={yAt(tick)} stroke={palette.ink} strokeOpacity={0.08} />
            <text x={pad.left - 6} y={yAt(tick) + 4} textAnchor="end" fontSize={11} fill={palette.ink} fillOpacity={0.55}>
              {tick >= 10000 ? `${Math.round(tick / 1000)}k` : Math.round(tick)}
            </text>
          </g>
        ))}
        {xLabels.map((label, index) => {
          const xCenter = pad.left + slotWidth * index + slotWidth / 2;
          let stackTop = pad.top + innerHeight;
          return (
            <g key={label} onPointerEnter={() => setHover(index)}>
              <rect x={pad.left + slotWidth * index} y={pad.top} width={slotWidth} height={innerHeight} fill="transparent" />
              {segments.map((segment, segmentIndex) => {
                const value = segment.values[index] ?? 0;
                // Upper segments give up 2px at their bottom edge so a surface
                // gap separates them from the segment below.
                const segmentHeight = Math.max(0, (value / yMax) * innerHeight - (segmentIndex > 0 ? 2 : 0));
                stackTop -= (value / yMax) * innerHeight;
                const isTop = segmentIndex === segments.length - 1;
                const yTop = stackTop;
                return value > 0 ? (
                  isTop ? (
                    <path
                      key={segment.label}
                      d={roundedTopRect(xCenter - barWidth / 2, yTop, barWidth, Math.max(1, segmentHeight), 3)}
                      fill={segment.color}
                      opacity={hover === null || hover === index ? 1 : 0.55}
                    />
                  ) : (
                    <rect
                      key={segment.label}
                      x={xCenter - barWidth / 2}
                      y={yTop}
                      width={barWidth}
                      height={Math.max(1, segmentHeight)}
                      fill={segment.color}
                      opacity={hover === null || hover === index ? 1 : 0.55}
                    />
                  )
                ) : null;
              })}
              {index % xTickEvery === 0 && (
                <text x={xCenter} y={height - 8} textAnchor="middle" fontSize={11} fill={palette.ink} fillOpacity={0.55}>{label}</text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-md border border-ink/15 bg-white px-2.5 py-1.5 text-xs shadow-sm"
          style={{
            left: `${((pad.left + slotWidth * hover + slotWidth / 2) / width) * 100}%`,
            transform: pad.left + slotWidth * hover > width / 2 ? "translateX(-105%)" : "translateX(8px)"
          }}
        >
          <div className="font-bold">{xLabels[hover]}</div>
          {segments.map((segment) => (
            <div key={segment.label} className="mt-0.5 flex items-center gap-1.5 text-ink/80">
              <span className="inline-block h-2 w-2 rounded-sm" style={{ background: segment.color }} />
              {segment.label}: {segment.values[hover] ?? 0}
            </div>
          ))}
          <div className="mt-0.5 text-ink/60">Σ {totals[hover]}</div>
        </div>
      )}
    </div>
  );
}

function roundedTopRect(x: number, y: number, barWidth: number, barHeight: number, radius: number): string {
  const r = Math.min(radius, barWidth / 2, barHeight);
  return `M${x},${y + barHeight}V${y + r}Q${x},${y} ${x + r},${y}H${x + barWidth - r}Q${x + barWidth},${y} ${x + barWidth},${y + r}V${y + barHeight}Z`;
}
