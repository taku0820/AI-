"use client";

import { useEffect, useState } from "react";
import { LABELS } from "@/lib/labels";
import { yen } from "@/lib/money";
import { searchTransactions } from "@/lib/search";
import { totals } from "@/lib/summary";
import type { Transaction } from "@/lib/types";
import { useApp } from "./AppProvider";
import { DayList } from "./DayList";

const STEP = 100; // 一度に表示する件数

/** 月に関係なく、すべての記録から探す。表示しているタブ（家計・副業・合計）で絞り込む */
export function SearchResults({ query }: { query: string }) {
  const { store, view, categories, allTransactions, offline } = useApp();
  const [all, setAll] = useState<Transaction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState(STEP);

  // allTransactions は記録を直したり消したりすると新しくなるので、そのときに読み直す
  useEffect(() => {
    let cancelled = false;
    store.listTransactions("1900-01-01", "9999-12-31").then(
      (rows) => {
        if (cancelled) return;
        setAll(rows);
        setError(null);
      },
      (e) => !cancelled && setError(e instanceof Error ? e.message : "検索できませんでした"),
    );
    return () => {
      cancelled = true;
    };
  }, [store, allTransactions]);

  if (error)
    return (
      <p role="alert" className="card text-sm">
        ⚠️ 検索できませんでした：{error}
      </p>
    );
  if (!all) return <p className="card text-sm text-sub">検索しています…</p>;

  const own = view === "all" ? all : all.filter((t) => t.account_type === view);
  const found = searchTransactions(own, categories, query);
  const sum = totals(found);
  return (
    <>
      <p role="status" className="mb-3 text-center text-sm text-sub">
        {found.length}件・{LABELS[view].income} {yen(sum.income)}・{LABELS[view].expense} {yen(sum.expense)}
      </p>
      {offline && (
        <p className="mb-3 text-center text-xs text-sub">オフライン中は、端末に控えのある直近2年分から探します。</p>
      )}
      {found.length === 0 && (
        <p className="card text-sm text-sub">
          見つかりませんでした。言葉を短くするか、上のタブ（家計・副業・合計）を切り替えてみてください。
        </p>
      )}
      <DayList rows={found.slice(0, limit)} withYear />
      {found.length > limit && (
        <button className="btn-secondary w-full" onClick={() => setLimit(limit + STEP)}>
          さらに表示（残り{found.length - limit}件）
        </button>
      )}
    </>
  );
}
