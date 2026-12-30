"use client";

import { useState } from "react";
import { formatMonth } from "@/lib/date";
import { yen } from "@/lib/money";
import type { monthlyTrend } from "@/lib/summary";

const W = 340;
const H = 170;
const LEFT = 44;
const TOP = 10;
const BASE = 145;

/** 目盛りの間隔を 1・2・5 ×10^n の切りのよい数にする */
function niceStep(max: number): number {
  const raw = Math.max(max, 3000) / 3; // 記録がない月でも 0〜3,000 の目盛りを出す
  const unit = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * unit).find((s) => s >= raw)!;
}

const axisLabel = (n: number, max: number) =>
  max >= 10_000 ? (n === 0 ? "0" : `${(n / 10_000).toLocaleString("ja-JP")}万`) : n.toLocaleString("ja-JP");

/** 上の角だけ丸い棒 */
function bar(x: number, top: number, width: number): string {
  const h = BASE - top;
  const r = Math.min(4, h);
  return `M${x},${BASE}v${-(h - r)}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}v${h - r}z`;
}

export function TrendChart({
  data,
  labels,
  initial = data.length - 1,
  tableOpen = false,
}: {
  data: ReturnType<typeof monthlyTrend>;
  labels: { income: string; expense: string; balance: string };
  /** 最初に数値を表示する月の位置 */
  initial?: number;
  tableOpen?: boolean;
}) {
  const [active, setActive] = useState(initial);
  const step = niceStep(Math.max(...data.flatMap((d) => [d.income, d.expense])));
  const ticks = [0, 1, 2, 3].map((i) => i * step);
  const max = ticks[3];
  const y = (v: number) => BASE - (v / max) * (BASE - TOP);
  const slot = (W - LEFT) / data.length;
  const width = Math.min(16, slot / 2 - 3);
  const shown = data[active];

  return (
    <div>
      <div className="mb-2 text-sm">
        <p className="font-bold">{formatMonth(shown.month)}</p>
        <p className="flex flex-wrap gap-x-4">
          <Legend color="var(--c-blue)" label={labels.income} value={shown.income} />
          <Legend color="var(--c-orange)" label={labels.expense} value={shown.expense} />
        </p>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="group"
        aria-label={`月ごとの${labels.income}と${labels.expense}`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={W} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={LEFT - 6} y={y(t)} textAnchor="end" dominantBaseline="central" fontSize="10" fill="var(--sub)">
              {axisLabel(t, max)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const center = LEFT + slot * (i + 0.5);
          return (
            <g
              key={d.month}
              role="button"
              tabIndex={0}
              aria-label={`${formatMonth(d.month)} ${labels.income}${yen(d.income)} ${labels.expense}${yen(d.expense)}`}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
              className="outline-none"
            >
              <rect
                x={LEFT + slot * i}
                y={0}
                width={slot}
                height={H}
                rx={6}
                fill={active === i ? "var(--ink)" : "transparent"}
                fillOpacity={0.05}
              />
              {d.income > 0 && <path d={bar(center - width - 1, y(d.income), width)} fill="var(--c-blue)" />}
              {d.expense > 0 && <path d={bar(center + 1, y(d.expense), width)} fill="var(--c-orange)" />}
              <text x={center} y={BASE + 16} textAnchor="middle" fontSize="11" fill="var(--sub)">
                {Number(d.month.slice(5))}
                {data.length <= 6 && "月"}
              </text>
            </g>
          );
        })}
      </svg>
      <details open={tableOpen} className="mt-2 text-sm">
        <summary className="cursor-pointer text-sub">表で見る</summary>
        <table className="mt-2 w-full text-right tabular-nums">
          <thead className="text-xs text-sub">
            <tr>
              <th className="text-left font-normal">月</th>
              <th className="font-normal">{labels.income}</th>
              <th className="font-normal">{labels.expense}</th>
              <th className="font-normal">{labels.balance}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month} className="border-t border-line">
                <td className="py-1 text-left">{formatMonth(d.month)}</td>
                <td>{yen(d.income)}</td>
                <td>{yen(d.expense)}</td>
                <td>{yen(d.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function Legend({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="size-3 rounded-sm" style={{ background: color }} />
      {label} {yen(value)}
    </span>
  );
}
