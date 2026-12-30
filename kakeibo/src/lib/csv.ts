import { LABELS, VIEW_NAMES } from "./labels";
import type { Category, Transaction } from "./types";

function cell(value: string | number): string {
  let s = String(value);
  // 「=」などで始まる文字が、Excel で数式として実行されるのを防ぐ
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** 日付の古い順の明細CSV。Excel で文字化けしないよう BOM 付き UTF-8 にする */
export function transactionsToCsv(txs: Transaction[], categories: Category[]): string {
  const byId = new Map(categories.map((c) => [c.id, c.name]));
  const rows = [...txs]
    .sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at))
    .map((t) => [
      t.date.replaceAll("-", "/"),
      VIEW_NAMES[t.account_type],
      LABELS[t.account_type][t.type],
      (t.category_id && byId.get(t.category_id)) || "未分類",
      t.memo,
      t.payment_method,
      t.type === "income" ? t.amount : "",
      t.type === "expense" ? t.amount : "",
    ]);
  const header = ["日付", "区分", "種別", "カテゴリ", "内容", "支払い方法", "収入金額", "支出金額"];
  return "\uFEFF" + [header, ...rows].map((r) => r.map(cell).join(",") + "\r\n").join("");
}

export async function downloadFile(name: string, content: string, type: string): Promise<void> {
  // ホーム画面から開いた iPhone / iPad ではダウンロードが不安定なので、共有メニューの「"ファイル"に保存」を使う
  if ((navigator as { standalone?: boolean }).standalone) {
    const files = [new File([content], name, { type })];
    try {
      if (navigator.canShare?.({ files })) return await navigator.share({ files });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") throw new Error("書き出しを取りやめました");
    }
  }
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  // すぐ破棄すると Safari で保存に失敗することがある
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
