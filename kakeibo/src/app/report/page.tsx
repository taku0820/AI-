"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useApp } from "@/components/AppProvider";
import { CategoryDonut } from "@/components/CategoryDonut";
import { TrendChart } from "@/components/TrendChart";
import { AccountTabs } from "@/components/ui";
import { downloadFile, transactionsToCsv } from "@/lib/csv";
import { today } from "@/lib/date";
import { LABELS, VIEW_NAMES, type View } from "@/lib/labels";
import { yen } from "@/lib/money";
import { breakdown, monthlyTrend, totals } from "@/lib/summary";
import type { Transaction } from "@/lib/types";

export default function ReportPage() {
  const { view, store, month, allTransactions, categories } = useApp();
  const [year, setYear] = useState(() => Number(month.slice(0, 4)));
  const [loaded, setLoaded] = useState<{ year: number; rows: Transaction[]; error?: string } | null>(null);

  // allTransactions は保存のたびに新しくなるので、それを合図に年間分も読み直す
  useEffect(() => {
    let stale = false;
    store.listTransactions(`${year}-01-01`, `${year}-12-31`).then(
      (rows) => !stale && setLoaded({ year, rows }),
      (e: Error) => !stale && setLoaded({ year, rows: [], error: e.message }),
    );
    return () => {
      stale = true;
    };
  }, [store, year, allTransactions]);

  const ready = loaded?.year === year && !loaded.error;
  const rows = ready ? loaded.rows.filter((t) => view === "all" || t.account_type === view) : [];
  const sum = totals(rows);
  const labels = LABELS[view];
  const now = today();
  const income = breakdown(rows, categories, "income");
  const expense = breakdown(rows, categories, "expense");

  return (
    <>
      <AccountTabs />
      <div className="mb-4 flex items-center justify-between">
        <button className="btn-icon" aria-label="前の年" onClick={() => setYear(year - 1)}>
          ‹
        </button>
        <h1 className="text-lg font-bold">{year}年の集計</h1>
        <button className="btn-icon" aria-label="次の年" onClick={() => setYear(year + 1)}>
          ›
        </button>
      </div>

      {!ready ? (
        <p className="card text-sm text-sub">
          {loaded?.year === year ? `読み込めませんでした：${loaded.error}` : "読み込み中…"}
        </p>
      ) : (
        <>
          <section className="card" aria-label="年間合計">
            <p className="text-sm text-sub">
              年間の{labels.balance}（{labels.income} − {labels.expense}）
            </p>
            <p className="text-5xl font-bold break-all">{yen(sum.balance)}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <dt className="text-xs text-sub">{labels.income}合計</dt>
                <dd className="text-lg font-bold">{yen(sum.income)}</dd>
              </div>
              <div>
                <dt className="text-xs text-sub">{labels.expense}合計</dt>
                <dd className="text-lg font-bold">{yen(sum.expense)}</dd>
              </div>
            </dl>
          </section>

          <section className="card mt-3">
            <h2 className="card-title">月ごとの集計</h2>
            <TrendChart
              key={`${view}-${year}`}
              data={monthlyTrend(rows, `${year}-12`, 12)}
              labels={labels}
              initial={now.startsWith(`${year}-`) ? Number(now.slice(5, 7)) - 1 : 11}
              tableOpen
            />
          </section>

          {income.length > 0 && (
            <section className="card mt-3">
              <h2 className="card-title">{labels.income}の内訳</h2>
              <CategoryDonut key={`${view}-${year}`} slices={income} title={`${labels.income}合計`} view={view} />
            </section>
          )}
          {expense.length > 0 && (
            <section className="card mt-3">
              <h2 className="card-title">{labels.expense}の内訳</h2>
              <CategoryDonut key={`${view}-${year}`} slices={expense} title={`${labels.expense}合計`} view={view} />
            </section>
          )}
        </>
      )}
      <CsvForm key={`csv-${view}-${year}`} year={year} />
    </>
  );
}

function CsvForm({ year }: { year: number }) {
  const { view, store, categories, notify } = useApp();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const from = String(form.get("from"));
    const to = String(form.get("to"));
    const target = String(form.get("target")) as View;
    if (from > to) return notify("開始日は終了日より前にしてください", true);
    setBusy(true);
    try {
      const rows = (await store.listTransactions(from, to)).filter(
        (t) => target === "all" || t.account_type === target,
      );
      if (rows.length === 0) notify("この条件の記録はありません", true);
      else {
        const name = target === "all" ? "家計と副業" : VIEW_NAMES[target];
        await downloadFile(
          `家計簿_${name}_${from}_${to}.csv`,
          transactionsToCsv(rows, categories),
          "text/csv;charset=utf-8",
        );
        notify(`${rows.length}件を書き出しました`);
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "書き出せませんでした", true);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="card mt-3 space-y-3">
      <h2 className="card-title">CSVに書き出す</h2>
      <div className="grid grid-cols-2 gap-3">
        <label className="field">
          開始日
          <input type="date" name="from" required defaultValue={`${year}-01-01`} />
        </label>
        <label className="field">
          終了日
          <input type="date" name="to" required defaultValue={`${year}-12-31`} />
        </label>
      </div>
      <label className="field">
        対象
        <select name="target" defaultValue={view}>
          <option value="household">家計だけ</option>
          <option value="business">副業だけ</option>
          <option value="all">家計と副業の両方</option>
        </select>
      </label>
      <button className="btn-primary w-full" disabled={busy}>
        {busy ? "書き出し中…" : "CSVをダウンロード"}
      </button>
      <p className="text-xs text-sub">
        Excel・Numbers・Google スプレッドシートで開けます。確定申告の集計の元データに使えます。
      </p>
    </form>
  );
}
