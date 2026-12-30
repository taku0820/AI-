"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useApp } from "@/components/AppProvider";
import { BackupCard } from "@/components/BackupCard";
import { ThemeCard } from "@/components/ThemeCard";
import { AccountTabs, FormSheet, MonthSwitcher } from "@/components/ui";
import { COLORS, colorVar } from "@/lib/defaults";
import { LABELS } from "@/lib/labels";
import { parseAmount, yen } from "@/lib/money";
import type { Category, EntryType } from "@/lib/types";

const COLOR_NAMES: Record<(typeof COLORS)[number], string> = {
  blue: "青",
  orange: "オレンジ",
  aqua: "青緑",
  yellow: "黄",
  magenta: "ピンク",
  green: "緑",
  violet: "紫",
  red: "赤",
  gray: "グレー",
};

export default function SettingsPage() {
  const { account, month, categories, isDemo, signOut } = useApp();
  const [editing, setEditing] = useState<{ item?: Category; type: EntryType } | null>(null);

  return (
    <>
      <AccountTabs withAll={false} />
      <MonthSwitcher />
      <BudgetForm key={`${account}-${month}`} />
      {(["expense", "income"] as const).map((type) => (
        <section key={type} className="card mt-3">
          <h2 className="card-title">{LABELS[account][type]}のカテゴリ</h2>
          <ul className="divide-y divide-line">
            {categories
              .filter((c) => c.account_type === account && c.type === type)
              .map((c) => (
                <li key={c.id}>
                  <button
                    className="flex w-full items-center gap-3 py-2 text-left"
                    onClick={() => setEditing({ item: c, type })}
                  >
                    <span aria-hidden className="size-3 rounded-full" style={{ background: colorVar(c.color) }} />
                    <span aria-hidden className="text-xl">
                      {c.icon}
                    </span>
                    <span className="flex-1 truncate">{c.name}</span>
                    <span className="text-sm text-sub">
                      {c.monthly_budget ? `月 ${yen(c.monthly_budget)}` : "編集"}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
          <button className="btn-secondary mt-2 w-full" onClick={() => setEditing({ type })}>
            ＋ カテゴリを追加
          </button>
        </section>
      ))}
      <section className="card mt-3">
        <h2 className="card-title">明細の取り込み</h2>
        <Link href="/rules" className="btn-secondary mb-2 flex items-center justify-center">
          カテゴリの自動判定ルール
        </Link>
        <Link href="/import" className="btn-secondary flex items-center justify-center">
          明細CSVを取り込む
        </Link>
      </section>
      <BackupCard />
      <ThemeCard />
      {!isDemo && (
        <button className="btn-secondary mt-3 w-full" onClick={signOut}>
          ログアウト
        </button>
      )}
      {editing && <CategorySheet {...editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function BudgetForm() {
  const { month, budgets, categories, store, mutate, account } = useApp();
  const byCategory = categories
    .filter((c) => c.account_type === account && c.type === "expense")
    .reduce((s, c) => s + (c.monthly_budget ?? 0), 0);
  const [busy, setBusy] = useState(false);
  const current = budgets.find((b) => b.year_month === month);
  // 未設定なら直近の過去の予算を初期値にして、毎月の入力を楽にする
  const previous = budgets
    .filter((b) => b.year_month < month)
    .sort((a, b) => b.year_month.localeCompare(a.year_month))[0];

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get("budget")).trim();
    const amount = parseAmount(text);
    setBusy(true);
    if (text === "" && current) await mutate(() => store.remove("budgets", current.id), "予算を解除しました");
    else
      await mutate(async () => {
        if (amount === null) throw new Error("予算は1円以上の整数で入力してください");
        if (current) await store.update("budgets", current.id, { amount });
        else await store.insert("budgets", [{ year_month: month, amount, account_type: account }], "reject");
      }, "予算を保存しました");
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="card">
      <h2 className="card-title">この月の予算</h2>
      <div className="flex items-end gap-2">
        <label className="field flex-1">
          {LABELS[account].expense}の上限（円）
          <input
            name="budget"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={current?.amount ?? previous?.amount}
            placeholder="例：200000"
          />
        </label>
        <button className="btn-primary" disabled={busy}>
          保存
        </button>
      </div>
      <p className="mt-2 text-xs text-sub">
        {current
          ? `現在の予算は ${yen(current.amount)} です。空にして保存すると解除できます。`
          : previous
            ? "まだ保存されていません。前回の予算を入れてあるので、よければ保存してください。"
            : "まだ設定されていません。"}
      </p>
      <p className="mt-1 text-xs text-sub">
        {byCategory > 0
          ? `カテゴリごとの予算の合計は、毎月 ${yen(byCategory)} です。`
          : "カテゴリごとの予算は、下のカテゴリをタップして設定できます。"}
      </p>
    </form>
  );
}

function CategorySheet({ item, type, onClose }: { item?: Category; type: EntryType; onClose: () => void }) {
  const { store, mutate, categories, account, notify } = useApp();
  return (
    <FormSheet
      title={item ? "カテゴリを編集" : `${LABELS[account][type]}カテゴリを追加`}
      onClose={onClose}
      onSubmit={async (form) => {
        const budgetText = String(form.get("monthly_budget") ?? "").trim();
        const monthly_budget = budgetText ? parseAmount(budgetText) : null;
        if (budgetText && monthly_budget === null) {
          notify("月の予算は1円以上の整数で入力してください", true);
          return false;
        }
        const values = {
          name: String(form.get("name")).trim(),
          icon: String(form.get("icon")).trim() || "📦",
          color: String(form.get("color")),
          // 変えたときだけ送る（データベースの更新前でも、名前や色の編集はできるように）
          ...(monthly_budget !== (item?.monthly_budget ?? null) && { monthly_budget }),
        };
        const sort_order = Math.max(0, ...categories.map((c) => c.sort_order)) + 1;
        return mutate(() =>
          item
            ? store.update("categories", item.id, values)
            : store.insert("categories", [{ ...values, type, account_type: account, sort_order }], "reject"),
        );
      }}
      onDelete={
        item &&
        (async () =>
          confirm(`「${item.name}」を削除しますか？\nこのカテゴリの記録は消えず「未分類」になります。`) &&
          mutate(() => store.remove("categories", item.id), "削除しました"))
      }
    >
      <div className="grid grid-cols-[1fr_5rem] gap-3">
        <label className="field">
          名前
          <input name="name" required pattern=".*\S.*" maxLength={30} defaultValue={item?.name} />
        </label>
        <label className="field">
          絵文字
          <input name="icon" maxLength={8} defaultValue={item?.icon ?? "📦"} className="text-center" />
        </label>
      </div>
      {type === "expense" && (
        <label className="field">
          月の予算（円・任意）
          <input
            name="monthly_budget"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={item?.monthly_budget ?? ""}
            placeholder="例：40000"
          />
          <span className="mt-1 block text-xs">
            毎月この金額を上限として、ホームに使用率を表示します。空にすると解除します。
          </span>
        </label>
      )}
      <fieldset>
        <legend className="mb-1 text-sm text-sub">グラフの色</legend>
        <div className="grid grid-cols-3 gap-2">
          {COLORS.map((c) => (
            <label key={c} className="chip gap-2 py-2 text-sm">
              <input type="radio" name="color" value={c} defaultChecked={c === (item?.color ?? "gray")} />
              <span aria-hidden className="size-4 rounded-full" style={{ background: colorVar(c) }} />
              {COLOR_NAMES[c]}
            </label>
          ))}
        </div>
      </fieldset>
    </FormSheet>
  );
}
