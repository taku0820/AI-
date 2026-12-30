"use client";

import { categoryName } from "@/lib/labels";
import { yen } from "@/lib/money";
import type { Transaction } from "@/lib/types";
import { useApp } from "./AppProvider";

export function TransactionRow({ tx, note }: { tx: Transaction; note?: string }) {
  const { categories, openEntry, view } = useApp();
  const category = categories.find((c) => c.id === tx.category_id);
  const sub = [
    view === "all" && !category && tx.account_type === "business" && "副業",
    note,
    tx.memo,
    tx.payment_method,
  ]
    .filter(Boolean)
    .join("・");
  return (
    <li>
      <button onClick={() => openEntry(tx)} className="flex w-full items-center gap-3 py-2.5 text-left">
        <span aria-hidden className="text-2xl">
          {category?.icon ?? "❔"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{categoryName(category, view)}</span>
          <span className="block truncate text-xs text-sub">{sub}</span>
        </span>
        <span className="tabular-nums">
          {tx.type === "income" ? "+" : "−"}
          {yen(tx.amount)}
        </span>
      </button>
    </li>
  );
}
