"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useApp } from "@/components/AppProvider";
import { CategoryOptions, RuleSheet } from "@/components/RuleSheet";
import { formatDay, monthOf } from "@/lib/date";
import { PAYMENT_METHODS } from "@/lib/defaults";
import { yen } from "@/lib/money";
import {
  categorize,
  decodeCsv,
  detectMapping,
  extractLines,
  judgeLines,
  parseCsv,
  type AmountStyle,
  type LineStatus,
  type Mapping,
  type StatementLine,
} from "@/lib/statement";
import type { NewRow, Transaction } from "@/lib/types";

type Source = { id: number; name: string; rows: string[][]; detected: boolean };

const EMPTY: Mapping = { date: [0], text: [1], style: "expense", amount: 2, income: 3 };

export default function ImportPage() {
  const [source, setSource] = useState<Source | null>(null);
  const [mapping, setMapping] = useState<Mapping>(EMPTY);
  const { notify } = useApp();

  async function open(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error("ファイルが大きすぎます（5MBまで）");
      const rows = parseCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
      if (rows.length === 0) throw new Error("ファイルの中身が空です");
      const found = detectMapping(rows);
      setMapping(found ?? EMPTY);
      setSource({ id: Date.now(), name: file.name, rows, detected: found !== null });
    } catch (e) {
      notify(e instanceof Error ? e.message : "ファイルを読み込めませんでした", true);
    }
  }

  return (
    <>
      <h1 className="mb-4 text-center text-lg font-bold">明細CSVの取り込み</h1>
      <section className="card">
        <label className="chip min-h-12 text-accent">
          <input type="file" accept=".csv,.txt,text/csv,text/plain,text/comma-separated-values" onChange={open} />
          📄 {source ? "別のCSVを選ぶ" : "CSVファイルを選ぶ"}
        </label>
        <p className="mt-2 text-xs text-sub">
          {source
            ? `選択中：${source.name}`
            : "銀行やカード会社のサイトからダウンロードした明細を選んでください。確認してから登録するので、選んだだけでは保存されません。"}
        </p>
      </section>
      {source && (
        <>
          <MappingForm source={source} mapping={mapping} onChange={setMapping} />
          {/* 列の指定を変えたら、選択や修正は最初からやり直す */}
          <Preview
            key={`${source.id}-${JSON.stringify(mapping)}`}
            rows={source.rows}
            mapping={mapping}
            // 完了の直後に次のファイルを選んでいたら、それは消さない
            onDone={() => setSource((now) => (now?.id === source.id ? null : now))}
          />
        </>
      )}
    </>
  );
}

function MappingForm({
  source,
  mapping,
  onChange,
}: {
  source: Source;
  mapping: Mapping;
  onChange: (m: Mapping) => void;
}) {
  // 列数が最も多い行を見本として、選択肢に中身を表示する
  const sample = source.rows.reduce((a, b) => (b.length > a.length ? b : a));
  const last = source.rows.findLast((r) => r.length === sample.length) ?? sample;
  const column = (label: string, value: number, set: (i: number) => void) => (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => set(Number(e.target.value))}>
        {sample.map((cell, i) => (
          <option key={i} value={i}>
            {i + 1}列目：{[cell, last !== sample && last[i]].filter(Boolean).join(" / ").slice(0, 30) || "（空）"}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <details className="card mt-3" open={!source.detected}>
      <summary className="cursor-pointer text-sm">
        {source.detected
          ? "✓ 列を自動で見分けました（違うときはここで直せます）"
          : "⚠️ 列を見分けられませんでした。指定してください"}
      </summary>
      <div className="mt-3 space-y-3">
        {mapping.date.length === 1 && column("日付", mapping.date[0], (i) => onChange({ ...mapping, date: [i] }))}
        {column("内容（店名・摘要）", mapping.text[0], (i) => onChange({ ...mapping, text: [i] }))}
        <label className="field">
          金額の書かれ方
          <select
            value={mapping.style}
            onChange={(e) => {
              const style = e.target.value as AmountStyle;
              const income = mapping.income >= 0 ? mapping.income : Math.min(mapping.amount + 1, sample.length - 1);
              onChange({ ...mapping, style, income });
            }}
          >
            <option value="expense">利用額だけ（カードの明細）</option>
            <option value="separate">出金と入金が別の列（銀行の明細）</option>
            <option value="signed">1つの列で、マイナスが出金</option>
          </select>
        </label>
        {column(mapping.style === "separate" ? "出金" : "金額", mapping.amount, (i) =>
          onChange({ ...mapping, amount: i }),
        )}
        {mapping.style === "separate" && column("入金", mapping.income, (i) => onChange({ ...mapping, income: i }))}
      </div>
    </details>
  );
}

const STATUS_TEXT: Record<Exclude<LineStatus, "new">, string> = {
  registered: "登録済み",
  repeated: "ファイル内に同じ行あり",
  similar: "同じ日・同じ金額の記録あり",
  transfer: "カード引き落とし・現金の出し入れかも",
};

type Edit = { include?: boolean; categoryId?: string; memo?: string };

function Preview({ rows, mapping, onDone }: { rows: string[][]; mapping: Mapping; onDone: () => void }) {
  const { lines, skipped } = useMemo(() => extractLines(rows, mapping), [rows, mapping]);
  const { store, allTransactions } = useApp();
  const [existing, setExisting] = useState<Transaction[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (lines.length === 0) return;
    let stale = false;
    const dates = lines.map((l) => l.date).sort();
    store.listTransactions(dates[0], dates[dates.length - 1]).then(
      (found) => {
        if (stale) return;
        setExisting(found);
        setError("");
      },
      (e: Error) => !stale && setError(e.message),
    );
    return () => {
      stale = true;
    };
  }, [store, lines, allTransactions]);

  if (lines.length === 0)
    return (
      <p role="alert" className="card mt-3 text-sm">
        ⚠️ この列の指定では明細が見つかりません。上の指定を確認してください。
      </p>
    );
  // 重複チェックができないまま登録させない
  if (error)
    return (
      <p role="alert" className="card mt-3 text-sm">
        ⚠️ 登録済みの記録を確認できませんでした：{error}
      </p>
    );
  if (!existing) return <p className="card mt-3 text-sm text-sub">重複を確認中…</p>;
  return (
    <Lines lines={lines} skipped={skipped} existing={existing} isBank={mapping.style !== "expense"} onDone={onDone} />
  );
}

function Lines({
  lines,
  skipped,
  existing,
  isBank,
  onDone,
}: {
  lines: StatementLine[];
  skipped: string[][];
  existing: Transaction[];
  isBank: boolean;
  onDone: () => void;
}) {
  const { categories, rules, store, mutate, account, setMonth } = useApp();
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const [method, setMethod] = useState(isBank ? "口座振替" : "クレジットカード");
  const [rule, setRule] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const statuses = useMemo(() => judgeLines(lines, existing, isBank), [lines, existing, isBank]);
  const guesses = useMemo(
    () => lines.map((l) => categorize(l, rules, categories)?.id ?? ""),
    [lines, rules, categories],
  );

  const items = lines.map((line, i) => ({
    line,
    status: statuses[i],
    include: edits[i]?.include ?? statuses[i] === "new",
    categoryId: edits[i]?.categoryId ?? guesses[i],
    memo: edits[i]?.memo ?? line.text,
  }));
  const chosen = items.filter((x) => x.include);
  const total = (type: string) => chosen.filter((x) => x.line.type === type).reduce((s, x) => s + x.line.amount, 0);
  const excluded = (Object.keys(STATUS_TEXT) as (keyof typeof STATUS_TEXT)[])
    .map((s) => [STATUS_TEXT[s], items.filter((x) => x.status === s).length] as const)
    .filter(([, n]) => n > 0);
  const edit = (i: number, patch: Edit) => setEdits((all) => ({ ...all, [i]: { ...all[i], ...patch } }));

  async function save() {
    setBusy(true);
    const records = chosen.map((x): NewRow<"transactions"> => ({
      date: x.line.date,
      amount: x.line.amount,
      type: x.line.type,
      category_id: x.categoryId || null,
      account_type: categories.find((c) => c.id === x.categoryId)?.account_type ?? account,
      memo: x.memo.trim(),
      payment_method: method,
      source: "csv",
      fixed_cost_id: null,
      fixed_cost_month: null,
      import_key: x.line.text,
    }));
    const ok = await mutate(async () => {
      for (let i = 0; i < records.length; i += 500) await store.insert("transactions", records.slice(i, i + 500));
    }, `${records.length}件を取り込みました`);
    setBusy(false);
    if (!ok) return;
    // 取り込んだ中で一番新しい月を、次に開く画面で見られるようにする
    setMonth(
      monthOf(
        records
          .map((r) => r.date)
          .sort()
          .at(-1)!,
      ),
    );
    onDone();
  }

  return (
    <>
      <section className="card mt-3">
        <h2 className="card-title">取り込む内容の確認</h2>
        <p className="text-2xl font-bold">
          {chosen.length}件<span className="text-sm font-normal text-sub"> / 全{items.length}件</span>
        </p>
        <p className="text-sm">
          支出 {yen(total("expense"))}・収入 {yen(total("income"))}
        </p>
        {excluded.length > 0 && (
          <div className="mt-2 rounded-xl bg-notice p-3 text-sm">
            <p>二重に数えないよう、次の明細は外してあります。必要なものだけチェックを入れてください。</p>
            <ul className="mt-1 list-disc pl-5">
              {excluded.map(([text, n]) => (
                <li key={text}>
                  {text}：{n}件
                </li>
              ))}
            </ul>
          </div>
        )}
        <label className="field mt-3">
          支払い方法（すべてに共通）
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <Link href="/rules" className="mt-3 inline-block text-sm text-accent underline">
          自動判定ルールを見る
        </Link>
      </section>

      <ul className="mt-3 space-y-2">
        {items.map((x, i) => (
          <li key={i} className="card !p-3">
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                className="size-6 shrink-0 accent-accent"
                checked={x.include}
                onChange={(e) => edit(i, { include: e.target.checked })}
                aria-label={`${x.line.text}を取り込む`}
              />
              <span className={`min-w-0 flex-1 text-sm ${x.include ? "" : "text-sub"}`}>
                {formatDay(x.line.date)}
                {x.status !== "new" && <span className="block text-xs">⚠️ {STATUS_TEXT[x.status]}</span>}
              </span>
              <span className="tabular-nums">
                {x.line.type === "income" ? "+" : "−"}
                {yen(x.line.amount)}
              </span>
            </label>
            {x.include ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="field">
                  <span className="sr-only">内容</span>
                  <input value={x.memo} maxLength={200} onChange={(e) => edit(i, { memo: e.target.value })} />
                </label>
                <label className="field">
                  <span className="sr-only">カテゴリ</span>
                  <select value={x.categoryId} onChange={(e) => edit(i, { categoryId: e.target.value })}>
                    <option value="">❔ 未分類</option>
                    <CategoryOptions categories={categories} type={x.line.type} />
                  </select>
                </label>
                {x.categoryId && x.categoryId !== guesses[i] && (
                  <button className="col-span-2 text-left text-sm text-accent underline" onClick={() => setRule(i)}>
                    次回からも自動でこのカテゴリにする
                  </button>
                )}
              </div>
            ) : (
              <p className="mt-1 truncate pl-9 text-sm text-sub">{x.line.text}</p>
            )}
          </li>
        ))}
      </ul>

      {skipped.length > 0 && (
        <details className="card mt-3 text-sm">
          <summary className="cursor-pointer text-sub">明細ではないと判断した行（{skipped.length}行）</summary>
          <ul className="mt-2 space-y-1 text-xs break-all">
            {skipped.slice(0, 50).map((r, i) => (
              <li key={i}>{r.join(", ")}</li>
            ))}
          </ul>
        </details>
      )}
      <button className="btn-primary mt-4 w-full" disabled={busy || chosen.length === 0} onClick={() => void save()}>
        {busy ? "取り込み中…" : `${chosen.length}件を取り込む`}
      </button>
      {rule !== null && (
        <RuleSheet
          draft={{ keyword: items[rule].line.text, category_id: items[rule].categoryId }}
          type={items[rule].line.type}
          onClose={() => setRule(null)}
        />
      )}
    </>
  );
}
