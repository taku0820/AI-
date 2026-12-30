"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { DayList } from "@/components/DayList";
import { SearchResults } from "@/components/SearchResults";
import { AccountTabs, MonthSwitcher } from "@/components/ui";
import { monthOf } from "@/lib/date";
import { LABELS } from "@/lib/labels";
import { yen } from "@/lib/money";
import { totals } from "@/lib/summary";

export default function TransactionsPage() {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const word = query.trim();
  return (
    <>
      <AccountTabs />
      <form
        role="search"
        className="mb-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          input.current?.blur(); // スマホのキーボードを閉じて、結果を見やすくする
        }}
      >
        <div className="field flex-1">
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="記録を検索"
            placeholder="🔍 店名・メモ・カテゴリ・金額"
            enterKeyHint="search"
            autoComplete="off"
          />
        </div>
        {query && (
          <button type="button" className="btn-secondary mt-1 shrink-0" onClick={() => setQuery("")}>
            クリア
          </button>
        )}
      </form>
      {word ? <SearchResults query={word} /> : <MonthList />}
    </>
  );
}

function MonthList() {
  const { view, month, transactions } = useApp();
  const current = transactions.filter((t) => monthOf(t.date) === month);
  const sum = totals(current);
  return (
    <>
      <MonthSwitcher />
      <p className="mb-3 text-center text-sm text-sub">
        {current.length}件・{LABELS[view].income} {yen(sum.income)}・{LABELS[view].expense} {yen(sum.expense)}
      </p>
      <Link href="/import" className="btn-secondary mb-3 flex items-center justify-center">
        📥 銀行・カードの明細CSVを取り込む
      </Link>
      {current.length === 0 && <p className="card text-sm text-sub">この月の記録はありません。</p>}
      <DayList rows={current} />
    </>
  );
}
