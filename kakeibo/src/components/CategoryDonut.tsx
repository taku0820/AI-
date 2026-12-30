"use client";

import { useState } from "react";
import { colorVar } from "@/lib/defaults";
import { categoryName, type View } from "@/lib/labels";
import { yen } from "@/lib/money";
import type { CategorySlice } from "@/lib/summary";

const R = 70;
const STROKE = 26;
const C = 2 * Math.PI * R;
const GAP = 2;

export function CategoryDonut({ slices, title, view }: { slices: CategorySlice[]; title: string; view: View }) {
  const [active, setActive] = useState<number | null>(null);
  const total = slices.reduce((s, x) => s + x.amount, 0);
  const shown = active === null ? undefined : slices[active];
  const name = (s: CategorySlice) => categoryName(s.category, view);
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((s, x) => s + x.ratio, 0));

  return (
    <div onPointerLeave={() => setActive(null)}>
      <div className="relative mx-auto size-52">
        <svg viewBox="0 0 200 200" aria-hidden className="size-full">
          {slices.map((s, i) => (
            <circle
              key={s.category?.id ?? "none"}
              cx="100"
              cy="100"
              r={R}
              fill="none"
              stroke={colorVar(s.category?.color)}
              strokeWidth={active === i ? STROKE + 6 : STROKE}
              strokeDasharray={`${Math.max(0.5, s.ratio * C - (slices.length > 1 ? GAP : 0))} ${C}`}
              transform={`rotate(${starts[i] * 360 - 90} 100 100)`}
              onPointerEnter={() => setActive(i)}
              onClick={() => setActive(i)}
            />
          ))}
          {/* 色だけに頼らず見分けられるよう、大きい区画にはアイコンを載せる */}
          {slices.map((s, i) => {
            if (s.ratio < 0.07) return null;
            const angle = (starts[i] + s.ratio / 2) * 2 * Math.PI - Math.PI / 2;
            return (
              <text
                key={s.category?.id ?? "none"}
                x={100 + R * Math.cos(angle)}
                y={100 + R * Math.sin(angle)}
                fontSize="14"
                textAnchor="middle"
                dominantBaseline="central"
                pointerEvents="none"
              >
                {s.category?.icon ?? "❔"}
              </text>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="max-w-24 truncate text-xs text-sub">{shown ? name(shown) : title}</span>
          <span className="font-bold">{yen(shown ? shown.amount : total)}</span>
          {shown && <span className="text-xs text-sub">{Math.round(shown.ratio * 100)}%</span>}
        </div>
      </div>
      <ul className="mt-4 space-y-1">
        {slices.map((s, i) => (
          <li key={s.category?.id ?? "none"}>
            <button
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm ${active === i ? "bg-page" : ""}`}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
            >
              <span aria-hidden className="size-3 rounded-full" style={{ background: colorVar(s.category?.color) }} />
              <span className="min-w-0 flex-1 truncate">
                {s.category?.icon} {name(s)}
              </span>
              <span className="text-xs text-sub tabular-nums">{Math.round(s.ratio * 100)}%</span>
              <span className="w-24 text-right tabular-nums">{yen(s.amount)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
