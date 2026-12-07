'use client';

import React from 'react';

/** Lightweight dependency-free SVG charts. */

export function BarChart({
  data,
  height = 180,
  format = (n: number) => String(Math.round(n)),
  color = '#4f46e5',
  color2,
}: {
  data: Array<{ label: string; value: number; value2?: number }>;
  height?: number;
  format?: (n: number) => string;
  color?: string;
  color2?: string;
}) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.value, d.value2 || 0)));
  const bw = 100 / data.length;
  return (
    <div className="w-full">
      <svg viewBox={`0 0 100 ${height / 4}`} className="w-full" style={{ height }} preserveAspectRatio="none">
        {[0.25, 0.5, 0.75, 1].map((g) => (
          <line key={g} x1={0} x2={100} y1={(height / 4) * (1 - g)} y2={(height / 4) * (1 - g)} stroke="#e2e8f0" strokeWidth={0.5} />
        ))}
        {data.map((d, i) => {
          const h1 = (d.value / max) * (height / 4) * 0.92;
          const h2 = d.value2 != null ? (d.value2 / max) * (height / 4) * 0.92 : 0;
          const x = i * bw;
          const show2 = d.value2 != null && color2;
          return (
            <g key={i}>
              <rect
                x={x + bw * (show2 ? 0.15 : 0.22)}
                y={height / 4 - h1}
                width={bw * (show2 ? 0.32 : 0.56)}
                height={h1}
                rx={1}
                fill={color}
                opacity={0.9}
              />
              {show2 ? (
                <rect
                  x={x + bw * 0.52}
                  y={height / 4 - h2}
                  width={bw * 0.32}
                  height={h2}
                  rx={1}
                  fill={color2}
                  opacity={0.75}
                />
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between gap-1 text-[10px] text-ink-400">
        {data.map((d, i) => (
          <span key={i} className="flex-1 text-center truncate" title={`${d.label}: ${format(d.value)}`}>
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function LineChart({
  data,
  height = 160,
  color = '#4f46e5',
  format = (n: number) => String(Math.round(n)),
}: {
  data: Array<{ label: string; value: number }>;
  height?: number;
  color?: string;
  format?: (n: number) => string;
}) {
  const w = 100;
  const h = height / 3;
  const max = Math.max(1, ...data.map((d) => d.value));
  const min = Math.min(0, ...data.map((d) => d.value));
  const range = max - min || 1;
  const pts = data.map((d, i) => {
    const x = data.length === 1 ? w / 2 : (i / (data.length - 1)) * w;
    const y = h - ((d.value - min) / range) * (h - 6) - 3;
    return [x, y] as const;
  });
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ');
  const area = `${path} L${w},${h} L0,${h} Z`;
  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" style={{ height }} preserveAspectRatio="none">
        {[0.25, 0.5, 0.75, 1].map((g) => (
          <line key={g} x1={0} x2={w} y1={h * (1 - g)} y2={h * (1 - g)} stroke="#e2e8f0" strokeWidth={0.4} />
        ))}
        <path d={area} fill={color} opacity={0.08} />
        <path d={path} fill="none" stroke={color} strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {pts.map((p, i) => (
          <circle key={i} cx={p[0]} cy={p[1]} r={1.2} fill={color} />
        ))}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-ink-400">
        {data.map((d, i) => (
          <span key={i} className="flex-1 text-center truncate" title={`${d.label}: ${format(d.value)}`}>
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Donut({
  segments,
  size = 130,
  centerLabel,
  centerValue,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  size?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex items-center gap-4">
      <svg width={size} height={size} viewBox="0 0 100 100" className="shrink-0">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#f1f5f9" strokeWidth="14" />
        {segments.map((s, i) => {
          const frac = s.value / total;
          const dash = frac * c;
          const el = (
            <circle
              key={i}
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth="14"
              strokeDasharray={`${dash} ${c - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 50 50)"
            />
          );
          offset += dash;
          return el;
        })}
        {centerValue ? (
          <>
            <text x="50" y="47" textAnchor="middle" className="fill-ink-900 font-bold" style={{ fontSize: 13 }}>
              {centerValue}
            </text>
            <text x="50" y="60" textAnchor="middle" className="fill-ink-400" style={{ fontSize: 7 }}>
              {centerLabel}
            </text>
          </>
        ) : null}
      </svg>
      <ul className="space-y-1.5 text-sm">
        {segments.map((s, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
            <span className="text-ink-600">{s.label}</span>
            <span className="ml-auto font-semibold tabular-nums text-ink-800">
              {s.value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProgressBar({ value, tone = 'brand' }: { value: number; tone?: string }) {
  const colors: Record<string, string> = {
    brand: 'bg-brand-600',
    green: 'bg-emerald-500',
    amber: 'bg-amber-500',
    red: 'bg-rose-500',
  };
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-ink-100">
      <div className={`h-full rounded-full ${colors[tone] || colors.brand}`} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Sparkline({ values, color = '#4f46e5', width = 90, height = 28 }: { values: number[]; color?: string; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * width},${height - ((v - min) / range) * (height - 4) - 2}`)
    .join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
