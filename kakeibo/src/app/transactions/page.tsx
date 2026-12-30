"use client";

import Link from "next/link";
import { useApp } from "@/components/AppProvider";
import { TransactionRow } from "@/components/TransactionRow";
import { AccountTabs, MonthSwitcher } from "@/components/ui";
import { formatDay, monthOf } from "@/lib/date";
import { LABELS } from "@/lib/labels";
import { yen } from "@/lib/money";
import { totals } from "@/lib/summary";

export default function TransactionsPage() {
  const { view, month, transactions } = useApp();
  const current = transactions.filter((t) => monthOf(t.date) === month);
  const sum = totals(current);
  const days = [...new Set(current.map((t) => t.date))];

  return (
    <>
      <AccountTabs />
      <MonthSwitcher />
      <p className="mb-3 text-center text-sm text-sub">
        {current.length}件・{LABELS[view].income} {yen(sum.income)}・{LABELS[view].expense} {yen(sum.expense)}
      </p>
      <Link href="/import" className="btn-secondary mb-3 flex items-center justify-center">
        📥 銀行・カードの明細CSVを取り込む
      </Link>
      {days.length === 0 && <p className="card text-sm text-sub">この月の記録はありません。</p>}
      {days.map((day) => {
        const rows = current.filter((t) => t.date === day);
        return (
          <section key={day} className="card mb-3 !py-2">
            <h2 className="flex justify-between border-b border-line py-2 text-sm text-sub">
              <span>{formatDay(day)}</span>
              <span className="tabular-nums">{yen(totals(rows).balance)}</span>
            </h2>
            <ul className="divide-y divide-line">
              {rows.map((t) => (
                <TransactionRow key={t.id} tx={t} />
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
