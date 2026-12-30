"use client";

import { useEffect, useRef, useState } from "react";
import { monthOf, monthStart, today } from "@/lib/date";
import { PAYMENT_METHODS } from "@/lib/defaults";
import { LABELS, VIEW_NAMES } from "@/lib/labels";
import { parseAmount } from "@/lib/money";
import type { Receipt } from "@/lib/receipt";
import type { AccountType, Category, EntryType, Transaction } from "@/lib/types";
import { useApp } from "./AppProvider";
import { ReceiptReader } from "./ReceiptReader";
import { AmountInput, CategoryPicker, FormSheet, SelectField } from "./ui";

export function TransactionSheet({
  tx,
  preset,
  onClose,
}: {
  tx?: Transaction;
  /** 新規入力で最初から選んでおくカテゴリ */
  preset?: Category;
  onClose: () => void;
}) {
  const { store, mutate, categories, account: currentAccount, month, allTransactions } = useApp();
  const [account, setAccount] = useState<AccountType>(tx?.account_type ?? preset?.account_type ?? currentAccount);
  const [type, setType] = useState<EntryType>(tx?.type ?? "expense");
  // カテゴリを指定して始めたときは、前回そのカテゴリで使った支払い方法にしておく
  const lastMethod =
    preset && allTransactions.find((t) => t.category_id === preset.id && t.payment_method)?.payment_method;
  const defaultDate = tx?.date ?? (monthOf(today()) === month ? today() : monthStart(month));

  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const fieldsRef = useRef<HTMLDivElement>(null);
  /** 自動で入れた値。手で直された欄を上書きしないために覚えておく */
  const autoFilled = useRef<Record<string, string>>({});

  function fill(name: string, value: string, force = false) {
    const field = fieldsRef.current?.closest("form")?.elements.namedItem(name);
    if (!(field instanceof HTMLInputElement || field instanceof RadioNodeList)) return;
    const untouched = field.value === "" || field.value === (autoFilled.current[name] ?? "");
    if (!untouched && !force) return;
    field.value = value;
    if (field instanceof HTMLInputElement) field.setCustomValidity("");
    autoFilled.current[name] = value;
  }

  // 家計/副業を切り替えたときも、その区分に合うカテゴリを選び直す
  useEffect(() => {
    if (!receipt) return;
    autoFilled.current.date ??= defaultDate;
    // 撮り直したとき前のレシートの値が残らないよう、読めなかった欄は初期値に戻す
    fill("date", receipt.date ?? defaultDate);
    fill("amount", receipt.amount?.toString() ?? "");
    fill("memo", receipt.store?.slice(0, 200) ?? "");
    const guess = receipt.category[account];
    const category = categories.find((c) => c.account_type === account && c.type === "expense" && c.name === guess);
    if (type === "expense" && category) fill("category_id", category.id);
  }, [receipt, account, type, categories, defaultDate]);

  return (
    <FormSheet
      title={tx ? "記録を編集" : "記録を追加"}
      onClose={onClose}
      onSubmit={async (form) => {
        const amount = parseAmount(String(form.get("amount")));
        if (amount === null) return false;
        const values = {
          type,
          account_type: account,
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
                { ...values, source: receipt ? "receipt" : "manual", fixed_cost_id: null, fixed_cost_month: null },
              ]),
        );
      }}
      onDelete={
        tx &&
        (async () =>
          confirm("この記録を削除しますか？") && mutate(() => store.remove("transactions", tx.id), "削除しました"))
      }
    >
      {!tx && (
        <ReceiptReader
          onRead={(r) => {
            setType("expense");
            setReceipt(r);
          }}
          onPickAmount={(n) => fill("amount", String(n), true)}
        />
      )}
      <div ref={fieldsRef} className="grid grid-cols-2 gap-2" role="group" aria-label="家計か副業か">
        {(["household", "business"] as const).map((a) => (
          <button
            key={a}
            type="button"
            aria-pressed={account === a}
            className="chip py-2"
            onClick={() => setAccount(a)}
          >
            {VIEW_NAMES[a]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="支出か収入か">
        {(["expense", "income"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={type === t} className="chip py-2" onClick={() => setType(t)}>
            {LABELS[account][t]}
          </button>
        ))}
      </div>
      <AmountInput defaultValue={tx?.amount} autoFocus={!tx} />
      <CategoryPicker
        key={`${account}-${type}`}
        categories={categories.filter((c) => c.account_type === account && c.type === type)}
        defaultId={tx?.category_id ?? preset?.id ?? null}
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
          defaultValue={tx?.payment_method ?? lastMethod ?? "現金"}
        />
      </div>
      <label className="field">
        メモ（任意）
        <input name="memo" maxLength={200} defaultValue={tx?.memo} placeholder="例：スーパーで買い物" />
      </label>
    </FormSheet>
  );
}
