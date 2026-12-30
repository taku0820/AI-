"use client";

import { formatDay } from "@/lib/date";
import { yen } from "@/lib/money";
import { totals } from "@/lib/summary";
import type { Transaction } from "@/lib/types";
import { TransactionRow } from "./TransactionRow";

/** 記録を日ごとにまとめて表示する */
export function DayList({ rows, withYear = false }: { rows: Transaction[]; withYear?: boolean }) {
  const days = new Map<string, Transaction[]>();
  for (const t of rows) days.set(t.date, [...(days.get(t.date) ?? []), t]);
  return [...days].map(([day, list]) => (
    <section key={day} className="card mb-3 !py-2">
      <h2 className="flex justify-between border-b border-line py-2 text-sm text-sub">
        <span>
          {withYear && `${day.slice(0, 4)}年`}
          {formatDay(day)}
        </span>
        <span className="tabular-nums">{yen(totals(list).balance)}</span>
      </h2>
      <ul className="divide-y divide-line">
        {list.map((t) => (
          <TransactionRow key={t.id} tx={t} />
        ))}
      </ul>
    </section>
  ));
}
