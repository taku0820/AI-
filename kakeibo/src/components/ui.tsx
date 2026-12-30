"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { addMonths, formatMonth, monthOf, today } from "@/lib/date";
import { VIEW_NAMES, type View } from "@/lib/labels";
import { MAX_AMOUNT, parseAmount } from "@/lib/money";
import type { Category } from "@/lib/types";
import { useApp } from "./AppProvider";

/** 家計／副業の切り替え。固定費や設定のように合計が意味を持たない画面では withAll を外す */
export function AccountTabs({ withAll = true }: { withAll?: boolean }) {
  const { view, account, setView } = useApp();
  const selected: View = withAll ? view : account;
  return (
    <div role="group" aria-label="表示する収支" className="mb-3 flex rounded-xl bg-line p-1">
      {(withAll ? (["household", "business", "all"] as const) : (["household", "business"] as const)).map((v) => (
        <button
          key={v}
          aria-pressed={v === selected}
          onClick={() => setView(v)}
          className={`min-h-10 flex-1 rounded-lg text-sm ${v === selected ? "bg-surface font-bold text-accent" : "text-sub"}`}
        >
          {VIEW_NAMES[v]}
        </button>
      ))}
    </div>
  );
}

export function MonthSwitcher() {
  const { month, setMonth } = useApp();
  const current = monthOf(today());
  return (
    <div className="mb-4 flex items-center justify-between">
      <button className="btn-icon" aria-label="前の月" onClick={() => setMonth(addMonths(month, -1))}>
        ‹
      </button>
      <div className="text-center">
        <h1 className="text-lg font-bold">{formatMonth(month)}</h1>
        {month !== current && (
          <button className="text-xs text-accent underline" onClick={() => setMonth(current)}>
            今月に戻る
          </button>
        )}
      </div>
      <button className="btn-icon" aria-label="次の月" onClick={() => setMonth(addMonths(month, 1))}>
        ›
      </button>
    </div>
  );
}

/** 画面下から出る入力フォーム。onSubmit が true を返したら閉じる */
export function FormSheet({
  title,
  onClose,
  onSubmit,
  onDelete,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: (form: FormData) => Promise<boolean>;
  onDelete?: () => Promise<boolean>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  async function run(action: () => Promise<boolean>) {
    if (busy) return; // 連打による二重登録を防ぐ
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose}>
      <form
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void run(() => onSubmit(form));
        }}
        className="space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" className="btn-icon" aria-label="閉じる" onClick={onClose}>
            ×
          </button>
        </div>
        {children}
        <div className="flex gap-3">
          {onDelete && (
            <button type="button" className="btn-danger" disabled={busy} onClick={() => void run(onDelete)}>
              削除
            </button>
          )}
          <button className="btn-primary flex-1" disabled={busy}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function AmountInput({ defaultValue }: { defaultValue?: number }) {
  return (
    <label className="field">
      金額（円）
      <input
        name="amount"
        inputMode="numeric"
        autoComplete="off"
        required
        defaultValue={defaultValue}
        placeholder="0"
        className="text-right !text-2xl font-bold"
        onChange={(e) =>
          e.target.setCustomValidity(
            e.target.value && parseAmount(e.target.value) === null
              ? `1〜${MAX_AMOUNT.toLocaleString("ja-JP")}の整数で入力してください`
              : "",
          )
        }
      />
    </label>
  );
}

export function CategoryPicker({ categories, defaultId }: { categories: Category[]; defaultId: string | null }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm text-sub">カテゴリ</legend>
      <div className="grid grid-cols-4 gap-2">
        {categories.map((c) => (
          <label key={c.id} className="chip flex-col py-2 text-xs">
            <input type="radio" name="category_id" value={c.id} required defaultChecked={c.id === defaultId} />
            <span aria-hidden className="text-xl leading-7">
              {c.icon}
            </span>
            <span className="line-clamp-2 max-w-full text-center leading-tight break-words">{c.name}</span>
          </label>
        ))}
      </div>
      {categories.length === 0 && <p className="text-sm text-sub">「設定」からカテゴリを追加してください。</p>}
    </fieldset>
  );
}

export function SelectField({
  label,
  name,
  options,
  defaultValue,
}: {
  label: string;
  name: string;
  options: string[];
  defaultValue: string;
}) {
  // 一覧にない値が保存されていても、編集で消えてしまわないようにする
  const all = options.includes(defaultValue) ? options : [defaultValue, ...options];
  return (
    <label className="field">
      {label}
      <select name={name} defaultValue={defaultValue}>
        {all.map((o) => (
          <option key={o} value={o}>
            {o || "未設定"}
          </option>
        ))}
      </select>
    </label>
  );
}
