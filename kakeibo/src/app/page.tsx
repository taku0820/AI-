"use client";

import Link from "next/link";
import { useApp } from "@/components/AppProvider";
import { CategoryDonut } from "@/components/CategoryDonut";
import { QuickAdd } from "@/components/QuickAdd";
import { TransactionRow } from "@/components/TransactionRow";
import { TrendChart } from "@/components/TrendChart";
import { AccountTabs, MonthSwitcher } from "@/components/ui";
import { formatDay, monthOf, today } from "@/lib/date";
import { LABELS } from "@/lib/labels";
import { yen } from "@/lib/money";
import { breakdown, categoryBudgets, dailyAllowance, monthlyTrend, totals } from "@/lib/summary";

export default function Home() {
  const { view, account, month, transactions, categories, budgets } = useApp();
  const labels = LABELS[view];
  const current = transactions.filter((t) => monthOf(t.date) === month);
  const sum = totals(current);
  const budget = budgets.find((b) => b.year_month === month)?.amount ?? null;
  // 生活費の目安なので、副業と合計では出さない
  const daily = view === "household" ? dailyAllowance(month, today(), sum, budget) : null;
  const limits = categoryBudgets(current, categories, account);
  const slices = breakdown(current, categories, "expense");

  return (
    <>
      <AccountTabs />
      <MonthSwitcher />
      <QuickAdd />
      <section className="card" aria-label="収支サマリー">
        <p className="text-sm text-sub">
          {labels.balance}（{labels.income} − {labels.expense}）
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
        {daily && (
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-xs text-sub">
              1日あたり使える額（{budget === null ? "収入" : "予算"}の残り ÷ あと{daily.daysLeft}日）
            </p>
            <p className="text-lg font-bold">{yen(daily.perDay)}</p>
          </div>
        )}
      </section>

      {view !== "all" && (
        <section className="card mt-3">
          <h2 className="card-title">{view === "business" ? "経費の予算" : "予算"}</h2>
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
          {limits.length > 0 && <CategoryBudgets items={limits} />}
        </section>
      )}

      <section className="card mt-3">
        <h2 className="card-title">カテゴリ別の{labels.expense}</h2>
        {slices.length ? (
          <CategoryDonut key={`${view}-${month}`} slices={slices} title={`${labels.expense}合計`} view={view} />
        ) : (
          <p className="text-sm text-sub">{labels.expense}の記録がありません。右下の「＋」から追加できます。</p>
        )}
      </section>

      <section className="card mt-3">
        <h2 className="card-title">直近6か月の推移</h2>
        <TrendChart key={`${view}-${month}`} labels={labels} data={monthlyTrend(transactions, month)} />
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

function CategoryBudgets({ items }: { items: ReturnType<typeof categoryBudgets> }) {
  return (
    <div className="mt-4 border-t border-line pt-3">
      <h3 className="text-sm text-sub">カテゴリごとの予算</h3>
      <ul className="mt-2 space-y-4">
        {items.map(({ category, budget, spent }) => (
          <li key={category.id}>
            <p className="truncate text-sm">
              {category.icon} {category.name}
            </p>
            <BudgetMeter budget={budget} spent={spent} name={category.name} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** name を渡すと、カテゴリ用の小さい表示になる */
function BudgetMeter({ budget, spent, name }: { budget: number; spent: number; name?: string }) {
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
        <span className={`font-bold ${name ? "" : "text-2xl"}`}>{percent}%</span>
        <span className="text-sm text-sub">
          {yen(spent)} / {yen(budget)}
        </span>
      </div>
      <div
        role="meter"
        aria-label={`${name ?? "全体"}の予算の使用率`}
        aria-valuenow={Math.min(percent, 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${percent}%`}
        className={`overflow-hidden rounded-full ${name ? "my-1 h-2" : "my-2 h-3"}`}
        style={{ background: `color-mix(in srgb, ${color} 20%, transparent)` }}
      >
        <div className="h-full rounded-full" style={{ width: `${Math.min(percent, 100)}%`, background: color }} />
      </div>
      <p className={name ? "text-xs" : "text-sm"}>{status}</p>
    </>
  );
}
