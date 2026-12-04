"use client";

import { useLayoutEffect, useRef, useState } from "react";

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

/** Round axis maximum with 3-5 clean ticks (0, 10, 20 ... or 0, 2.5, 5 ...). */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => +(i * step).toFixed(10));
}

/**
 * Responsive SVG line chart: 2px lines that draw in, a hairline grid, an optional reference line,
 * and a crosshair tooltip listing every series at the hovered point (also by keyboard: focus, then ←/→).
 * A hidden table carries the same numbers for screen readers.
 */
export default function LineChart({ series, xLabels, xTick, yFormat, yTickFormat, yMax, reference, height = 240, area, extra, ariaLabel }: {
  series: LineSeries[];
  /** One per point, used as the tooltip heading. */
  xLabels: string[];
  /** Axis label for a point, or null to leave it unlabelled. */
  xTick: (i: number) => string | null;
  yFormat: (v: number) => string;
  yTickFormat?: (v: number) => string;
  yMax?: number;
  reference?: { value: number; label: string };
  height?: number;
  /** A light wash under the line (single-series charts). */
  area?: boolean;
  /** More detail for the tooltip at a point. */
  extra?: (i: number) => React.ReactNode;
  ariaLabel: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const n = xLabels.length;
  const m = { left: 44, right: 14, top: 12, bottom: 26 };
  const plotW = Math.max(0, width - m.left - m.right);
  const plotH = height - m.top - m.bottom;
  const dataMax = Math.max(0, ...series.flatMap((s) => s.values), reference?.value ?? 0);
  const ticks = niceTicks(yMax ?? dataMax);
  const top = ticks[ticks.length - 1];
  const x = (i: number) => m.left + (n <= 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v: number) => m.top + plotH * (1 - v / top);
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");

  const pick = (clientX: number) => {
    const rect = box.current!.getBoundingClientRect();
    const i = n <= 1 ? 0 : Math.round(((clientX - rect.left - m.left) / plotW) * (n - 1));
    setAt(Math.max(0, Math.min(n - 1, i)));
  };

  const tipLeft = at === null ? 0 : Math.min(Math.max(x(at) - 90, 0), Math.max(0, width - 180));

  return (
    <div ref={box} className="relative select-none" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} tabIndex={0}
          className="overflow-visible outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-sun/50"
          onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setAt(null)}
          onFocus={() => setAt(n - 1)} onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setAt((i) => Math.max(0, (i ?? n - 1) - 1));
            if (e.key === "ArrowRight") setAt((i) => Math.min(n - 1, (i ?? 0) + 1));
          }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} />
              <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-faint text-[11px] tabular-nums">
                {(yTickFormat ?? yFormat)(t)}
              </text>
            </g>
          ))}
          {xLabels.map((_, i) => {
            const label = xTick(i);
            return label && (
              <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 && n > 1 ? "start" : i === n - 1 && n > 1 ? "end" : "middle"}
                className="fill-faint text-[11px] tabular-nums">{label}</text>
            );
          })}

          {reference && (
            <g>
              <line x1={m.left} x2={width - m.right} y1={y(reference.value)} y2={y(reference.value)}
                stroke="var(--color-muted)" strokeWidth={1} strokeDasharray="4 4" />
              <text x={width - m.right} y={y(reference.value) - 6} textAnchor="end" className="fill-muted text-[11px]">
                {reference.label}
              </text>
            </g>
          )}

          {series.map((s) => (
            <g key={s.key}>
              {area && series.length === 1 && n > 1 && (
                <path d={`${path(s.values)}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={s.color} opacity={0.1} />
              )}
              {/* Keyed by its values so a new curve draws in again. */}
              <path key={s.values.join(",")} d={path(s.values)} pathLength={1} fill="none" stroke={s.color} strokeWidth={2}
                strokeLinecap="round" strokeLinejoin="round" className="animate-draw-line" />
              {n > 0 && <circle cx={x(n - 1)} cy={y(s.values[n - 1])} r={4} fill={s.color} stroke="var(--color-surface)" strokeWidth={2} />}
            </g>
          ))}

          {at !== null && (
            <g pointerEvents="none">
              <line x1={x(at)} x2={x(at)} y1={m.top} y2={m.top + plotH} stroke="var(--color-ink)" strokeOpacity={0.25} />
              {series.map((s) => (
                <circle key={s.key} cx={x(at)} cy={y(s.values[at])} r={4.5} fill={s.color} stroke="var(--color-surface)" strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>
      )}

      {at !== null && (
        <div className="pointer-events-none absolute top-0 z-10 w-[180px] rounded-xl bg-surface px-3 py-2.5 text-[12px] shadow-pop"
          style={{ left: tipLeft }}>
          <div className="text-muted">{xLabels[at]}</div>
          <ul className="mt-1.5 space-y-1">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-2">
                <span className="h-[2px] w-3 shrink-0 rounded-full" style={{ background: s.color }} />
                <span className="font-semibold tabular-nums">{yFormat(s.values[at])}</span>
                <span className="truncate text-muted">{s.label}</span>
              </li>
            ))}
          </ul>
          {extra && <div className="mt-1.5 text-muted">{extra(at)}</div>}
        </div>
      )}

      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead><tr><th scope="col" />{series.map((s) => <th key={s.key} scope="col">{s.label}</th>)}</tr></thead>
        <tbody>
          {xLabels.map((l, i) => (
            <tr key={i}><th scope="row">{l}</th>{series.map((s) => <td key={s.key}>{yFormat(s.values[i])}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
