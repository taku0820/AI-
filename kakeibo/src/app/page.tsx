"use client";

import Link from "next/link";
import { useApp } from "@/components/AppProvider";
import { ExpenseDonut } from "@/components/ExpenseDonut";
import { TransactionRow } from "@/components/TransactionRow";
import { TrendChart } from "@/components/TrendChart";
import { MonthSwitcher } from "@/components/ui";
import { formatDay, monthOf, today } from "@/lib/date";
import { yen } from "@/lib/money";
import { dailyAllowance, expenseByCategory, monthlyTrend, totals } from "@/lib/summary";

export default function Home() {
  const { month, transactions, categories, budgets } = useApp();
  const current = transactions.filter((t) => monthOf(t.date) === month);
  const sum = totals(current);
  const budget = budgets.find((b) => b.year_month === month)?.amount ?? null;
  const daily = dailyAllowance(month, today(), sum, budget);
  const slices = expenseByCategory(current, categories);

  return (
    <>
      <MonthSwitcher />
      <section className="card" aria-label="収支サマリー">
        <p className="text-sm text-sub">残り（収入 − 支出）</p>
        <p className="text-5xl font-bold break-all">{yen(sum.balance)}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <dt className="text-xs text-sub">収入合計</dt>
            <dd className="text-lg font-bold">{yen(sum.income)}</dd>
          </div>
          <div>
            <dt className="text-xs text-sub">支出合計</dt>
            <dd className="text-lg font-bold">{yen(sum.expense)}</dd>
          </div>
        </dl>
        {daily && (
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-xs text-sub">
              1日あたり使える額（{budget === null ? "収入" : "予算"}の残り ÷ あと{daily.daysLeft}日）
            </p>
            <p className="text-lg font-bold">{yen(daily.perDay)}</p>
          </div>
        )}
      </section>

      <section className="card mt-3">
        <h2 className="card-title">予算</h2>
        {budget === null ? (
          <p className="text-sm text-sub">
            この月の予算は未設定です。
            <Link href="/settings" className="text-accent underline">
              設定する
            </Link>
          </p>
        ) : (
          <BudgetMeter budget={budget} spent={sum.expense} />
        )}
      </section>

      <section className="card mt-3">
        <h2 className="card-title">カテゴリ別の支出</h2>
        {slices.length ? (
          <ExpenseDonut key={month} slices={slices} />
        ) : (
          <p className="text-sm text-sub">支出の記録がありません。下の「＋」から追加できます。</p>
        )}
      </section>

      <section className="card mt-3">
        <h2 className="card-title">直近6か月の推移</h2>
        <TrendChart key={month} data={monthlyTrend(transactions, month)} />
      </section>

      {current.length > 0 && (
        <section className="card mt-3">
          <div className="flex justify-between">
            <h2 className="card-title">最近の記録</h2>
            <Link href="/transactions" className="text-sm text-accent underline">
              すべて見る
            </Link>
          </div>
          <ul className="divide-y divide-line">
            {current.slice(0, 5).map((t) => (
              <TransactionRow key={t.id} tx={t} note={formatDay(t.date)} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function BudgetMeter({ budget, spent }: { budget: number; spent: number }) {
  const percent = Math.floor((spent / budget) * 100);
  const left = budget - spent;
  const [color, status] =
    left < 0
      ? ["var(--critical)", `⚠️ ${yen(-left)} 超過しています`]
      : percent >= 80
        ? ["var(--warning)", `⚠️ 残り ${yen(left)}（もうすぐ上限です）`]
        : ["var(--accent)", `残り ${yen(left)}`];
  return (
    <>
      <div className="flex items-baseline justify-between">
        <span className="text-2xl font-bold">{percent}%</span>
        <span className="text-sm text-sub">
          {yen(spent)} / {yen(budget)}
        </span>
      </div>
      <div
        role="meter"
        aria-label="予算の使用率"
        aria-valuenow={Math.min(percent, 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${percent}%`}
        className="my-2 h-3 overflow-hidden rounded-full"
        style={{ background: `color-mix(in srgb, ${color} 20%, transparent)` }}
      >
        <div className="h-full rounded-full" style={{ width: `${Math.min(percent, 100)}%`, background: color }} />
      </div>
      <p className="text-sm">{status}</p>
    </>
  );
}
