"use client";

import Link from "next/link";
import { useState, type ChangeEvent } from "react";
import { EMPTY_DATA, mergeBackup, parseBackup, readAll, toBackup, type AllData } from "@/lib/backup";
import { downloadFile } from "@/lib/csv";
import { today } from "@/lib/date";
import { useApp } from "./AppProvider";

export function BackupCard() {
  const { store, notify, mutate } = useApp();
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState<{ name: string; data: AllData } | null>(null);
  const fail = (e: unknown) => notify(e instanceof Error ? e.message : "処理に失敗しました", true);

  async function save() {
    setBusy(true);
    try {
      const data = await readAll(store);
      await downloadFile(`家計簿バックアップ_${today()}.json`, toBackup(data, new Date()), "application/json");
      notify(`記録${data.transactions.length}件を書き出しました`);
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  }

  async function open(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setBackup({ name: file.name, data: parseBackup(await file.text()) });
    } catch (e) {
      setBackup(null);
      fail(e);
    }
  }

  async function restore(replace: boolean) {
    if (!backup) return;
    if (
      replace &&
      !confirm("今あるデータをすべて消して、バックアップの内容に入れ替えます。元に戻せません。続けますか？")
    )
      return;
    setBusy(true);
    let added = 0;
    const ok = await mutate(async () => {
      const current = replace ? EMPTY_DATA : await readAll(store);
      const next = mergeBackup(current, backup.data);
      added = next.transactions.length - current.transactions.length;
      await store.replaceAll(next);
    }, "復元しました");
    if (ok) {
      notify(replace ? `入れ替えました（記録${added}件）` : `記録を${added}件追加しました`);
      setBackup(null);
    }
    setBusy(false);
  }

  return (
    <section className="card mt-3 space-y-2">
      <h2 className="card-title">バックアップ</h2>
      <button className="btn-secondary w-full" disabled={busy} onClick={() => void save()}>
        すべてのデータを書き出す（JSON）
      </button>
      <label className="chip min-h-11 text-accent">
        <input type="file" accept=".json,application/json" onChange={open} disabled={busy} />
        バックアップから復元する
      </label>
      {backup && (
        <div className="space-y-2 rounded-xl bg-notice p-3 text-sm">
          <p className="break-all">
            {backup.name}：記録 {backup.data.transactions.length}件、カテゴリ {backup.data.categories.length}件、固定費{" "}
            {backup.data.fixed_costs.length}件
          </p>
          <button className="btn-primary w-full" disabled={busy} onClick={() => void restore(false)}>
            今のデータに足す
          </button>
          <p className="text-xs">足りないものだけを追加します。今ある記録は消えず、書き換わりません。</p>
          <button className="btn-danger w-full bg-surface" disabled={busy} onClick={() => void restore(true)}>
            今のデータを消して入れ替える
          </button>
        </div>
      )}
      <p className="text-xs text-sub">
        月に1回ほどの書き出しがおすすめです。表計算用のCSVは
        <Link href="/report" className="text-accent underline">
          集計
        </Link>
        から書き出せます。
      </p>
    </section>
  );
}
