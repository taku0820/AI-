"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { AccountTabs, AmountInput, CategoryPicker, FormSheet, MonthSwitcher, SelectField } from "@/components/ui";
import { PAYMENT_METHODS } from "@/lib/defaults";
import { parseAmount, yen } from "@/lib/money";
import { businessShare, pendingFixedCosts } from "@/lib/summary";
import type { FixedCost } from "@/lib/types";

export default function FixedPage() {
  const { month, fixedCosts, allTransactions, categories, store, mutate } = useApp();
  const [editing, setEditing] = useState<{ item?: FixedCost } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = pendingFixedCosts(fixedCosts, allTransactions, month);
  const pendingIds = new Set(pending.map((p) => p.fixed_cost_id));
  const active = fixedCosts.filter((f) => f.is_active);
  const monthLabel = `${Number(month.slice(5))}月`;

  async function apply() {
    setBusy(true);
    await mutate(() => store.insert("transactions", pending), `${pendingIds.size}件を${monthLabel}に反映しました`);
    setBusy(false);
  }

  return (
    <>
      <AccountTabs withAll={false} />
      <MonthSwitcher />
      <section className="card">
        <p className="text-sm text-sub">毎月の固定費（有効 {active.length}件）</p>
        <p className="text-3xl font-bold">{yen(active.reduce((s, f) => s + f.amount, 0))}</p>
        <button
          className="btn-primary mt-3 w-full"
          disabled={busy || pending.length === 0}
          onClick={() => void apply()}
        >
          {pending.length
            ? `${monthLabel}に反映（${pendingIds.size}件・${yen(pending.reduce((s, p) => s + p.amount, 0))}）`
            : active.length
              ? `${monthLabel}は反映済みです`
              : "固定費を登録すると反映できます"}
        </button>
        <p className="mt-2 text-xs text-sub">同じ月に何度押しても、二重には登録されません。</p>
      </section>

      <section className="card mt-3">
        <h2 className="card-title">登録済みの固定費</h2>
        <ul className="divide-y divide-line">
          {fixedCosts.map((f) => {
            const c = categories.find((x) => x.id === f.category_id);
            return (
              <li key={f.id}>
                <button
                  className={`flex w-full items-center gap-3 py-2.5 text-left ${f.is_active ? "" : "opacity-60"}`}
                  onClick={() => setEditing({ item: f })}
                >
                  <span aria-hidden className="text-2xl">
                    {c?.icon ?? "❔"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{f.name}</span>
                    <span className="block text-xs text-sub">
                      毎月{f.day_of_month}日・{f.payment_method}・
                      {!f.is_active ? "停止中" : pendingIds.has(f.id) ? "未反映" : "反映済み"}
                    </span>
                    {businessShare(f) > 0 && (
                      <span className="block text-xs text-sub">
                        うち副業 {f.business_percent}%（{yen(businessShare(f))}）
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums">{yen(f.amount)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <button className="btn-secondary mt-2 w-full" onClick={() => setEditing({})}>
          ＋ 固定費を追加
        </button>
      </section>
      {editing && <FixedSheet item={editing.item} onClose={() => setEditing(null)} />}
    </>
  );
}

function FixedSheet({ item, onClose }: { item?: FixedCost; onClose: () => void }) {
  const { store, mutate, categories, account, notify } = useApp();
  const businessCategories = categories.filter((c) => c.account_type === "business" && c.type === "expense");
  return (
    <FormSheet
      title={item ? "固定費を編集" : "固定費を追加"}
      onClose={onClose}
      onSubmit={async (form) => {
        const amount = parseAmount(String(form.get("amount")));
        if (amount === null) return false;
        const percentText = String(form.get("business_percent") ?? "")
          .replace(/[%％]/, "")
          .trim();
        const percent = percentText ? parseAmount(percentText) : null;
        if (percentText && (percent === null || percent > 99)) {
          notify("副業の割合は1〜99の整数で入力してください。全額が副業なら「副業」タブで登録します", true);
          return false;
        }
        const split = {
          business_percent: percent,
          business_category_id: percent ? String(form.get("business_category_id")) || null : null,
        };
        const splitChanged =
          split.business_percent !== (item?.business_percent ?? null) ||
          split.business_category_id !== (item?.business_category_id ?? null);
        const values = {
          name: String(form.get("name")).trim(),
          amount,
          category_id: String(form.get("category_id")),
          payment_method: String(form.get("payment_method")),
          day_of_month: Number(form.get("day_of_month")),
          is_active: form.get("is_active") === "on",
          account_type: account,
          ...(splitChanged && split), // 変えたときだけ送る（データベースの更新前でも、ほかの編集はできるように）
        };
        return mutate(() =>
          item ? store.update("fixed_costs", item.id, values) : store.insert("fixed_costs", [values]),
        );
      }}
      onDelete={
        item &&
        (async () =>
          confirm(`「${item.name}」を削除しますか？\n反映済みの記録は残ります。`) &&
          mutate(() => store.remove("fixed_costs", item.id), "削除しました"))
      }
    >
      <label className="field">
        名前
        <input name="name" required pattern=".*\S.*" maxLength={50} defaultValue={item?.name} placeholder="例：家賃" />
      </label>
      <AmountInput defaultValue={item?.amount} />
      <CategoryPicker
        categories={categories.filter((c) => c.account_type === account && c.type === "expense")}
        defaultId={item?.category_id ?? null}
      />
      <div className="grid grid-cols-2 gap-3">
        <label className="field">
          毎月の支払日
          <select name="day_of_month" defaultValue={item?.day_of_month ?? 1}>
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}日
              </option>
            ))}
          </select>
        </label>
        <SelectField
          label="支払い方法"
          name="payment_method"
          options={PAYMENT_METHODS}
          defaultValue={item?.payment_method ?? "口座振替"}
        />
      </div>
      {account === "household" && (
        <div>
          <div className="grid grid-cols-2 gap-3">
            <label className="field">
              副業の割合（%・任意）
              <input
                name="business_percent"
                inputMode="numeric"
                autoComplete="off"
                defaultValue={item?.business_percent ?? ""}
                placeholder="例：20"
              />
            </label>
            <label className="field">
              副業のカテゴリ
              <select
                name="business_category_id"
                defaultValue={
                  item?.business_percent
                    ? (item.business_category_id ?? "")
                    : businessCategories.find((c) => c.name === "通信費按分")?.id
                }
              >
                <option value="">未分類</option>
                {businessCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mt-1 text-xs text-sub">
            スマホ代など副業でも使うものは、反映するときに家計分と副業分の2件に分けて記録します。反映済みの月は変わりません。
          </p>
        </div>
      )}
      <label className="flex items-center gap-2">
        <input type="checkbox" name="is_active" defaultChecked={item?.is_active ?? true} className="size-5" />
        有効（オフにすると反映されません）
      </label>
    </FormSheet>
  );
}
