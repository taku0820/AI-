"use client";

import { useState } from "react";
import { monthOf, monthStart, today } from "@/lib/date";
import { PAYMENT_METHODS } from "@/lib/defaults";
import { parseAmount } from "@/lib/money";
import type { EntryType, Transaction } from "@/lib/types";
import { useApp } from "./AppProvider";
import { AmountInput, CategoryPicker, FormSheet, SelectField } from "./ui";

export function TransactionSheet({ tx, onClose }: { tx?: Transaction; onClose: () => void }) {
  const { store, mutate, categories, account, month } = useApp();
  const [type, setType] = useState<EntryType>(tx?.type ?? "expense");
  const defaultDate = tx?.date ?? (monthOf(today()) === month ? today() : monthStart(month));

  return (
    <FormSheet
      title={tx ? "記録を編集" : "記録を追加"}
      onClose={onClose}
      onSubmit={async (form) => {
        const amount = parseAmount(String(form.get("amount")));
        if (amount === null) return false;
        const values = {
          type,
          amount,
          date: String(form.get("date")),
          category_id: String(form.get("category_id")),
          memo: String(form.get("memo")).trim(),
          payment_method: String(form.get("payment_method")),
        };
        return mutate(() =>
          tx
            ? store.update("transactions", tx.id, values)
            : store.insert("transactions", [
                { ...values, account_type: account, source: "manual", fixed_cost_id: null, fixed_cost_month: null },
              ]),
        );
      }}
      onDelete={
        tx &&
        (async () =>
          confirm("この記録を削除しますか？") &&
          mutate(() => store.remove("transactions", tx.id), "削除しました"))
      }
    >
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="支出か収入か">
        {(["expense", "income"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={type === t} className="chip py-2" onClick={() => setType(t)}>
            {t === "expense" ? "支出" : "収入"}
          </button>
        ))}
      </div>
      <AmountInput defaultValue={tx?.amount} />
      <CategoryPicker
        key={type}
        categories={categories.filter((c) => c.type === type)}
        defaultId={tx?.category_id ?? null}
      />
      <div className="grid grid-cols-2 gap-3">
        <label className="field">
          日付
          <input type="date" name="date" required min="2000-01-01" max="2100-12-31" defaultValue={defaultDate} />
        </label>
        <SelectField
          label="支払い方法"
          name="payment_method"
          options={PAYMENT_METHODS}
          defaultValue={tx?.payment_method ?? "現金"}
        />
      </div>
      <label className="field">
        メモ（任意）
        <input name="memo" maxLength={200} defaultValue={tx?.memo} placeholder="例：スーパーで買い物" />
      </label>
    </FormSheet>
  );
}
