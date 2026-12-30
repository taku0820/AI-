import { categoryName } from "./labels";
import { parseAmount } from "./money";
import type { Category, Transaction } from "./types";

/** 全角・半角、大文字・小文字、ひらがな・カタカナの違いをなくす（明細CSVの「ｲｵﾝ」も「いおん」で見つかる） */
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/**
 * メモ（店名）・カテゴリ名・支払い方法に含まれるか、金額が一致する記録を返す。
 * 空白で区切ると、すべての言葉に当てはまるものだけに絞る。
 */
export function searchTransactions(txs: Transaction[], categories: Category[], query: string): Transaction[] {
  const words = normalize(query)
    .split(/\s+/)
    .filter(Boolean)
    .map((text) => ({ text, amount: parseAmount(text) }));
  if (!words.length) return [];
  const names = new Map(categories.map((c) => [c.id, c]));
  return txs.filter((t) => {
    const category = categoryName(t.category_id ? names.get(t.category_id) : null, t.account_type);
    // 項目をまたいで一致しないよう、改行で区切る
    const target = normalize([t.memo, category, t.payment_method].join("\n"));
    return words.every((w) => target.includes(w.text) || w.amount === t.amount);
  });
}
