"use client";

import { frequentCategories } from "@/lib/summary";
import { useApp } from "./AppProvider";

/** よく使うカテゴリ。1回タップすると、カテゴリを選んだ状態で金額の入力から始められる */
export function QuickAdd() {
  const { allTransactions, categories, account, openEntry } = useApp();
  const items = frequentCategories(allTransactions, categories, account);
  if (items.length === 0) return null;
  return (
    <section className="mb-3" aria-label="すぐ記録">
      <div className="grid grid-cols-4 gap-2">
        {items.map((c) => (
          <button
            key={c.id}
            className="chip min-w-0 flex-col !border-transparent bg-surface py-2 text-xs"
            aria-label={`${c.name}をすぐ記録`}
            onClick={() => openEntry(undefined, c)}
          >
            <span aria-hidden className="text-xl leading-7">
              {c.icon}
            </span>
            <span className="w-full truncate">{c.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
