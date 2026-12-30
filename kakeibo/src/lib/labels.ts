import type { AccountType, Category } from "./types";

/** 画面上部のタブ。all は家計と副業の合計 */
export type View = AccountType | "all";

export const VIEW_NAMES: Record<View, string> = { household: "家計", business: "副業", all: "合計" };

/** 副業では会計の言葉（売上・経費・利益）で表示する */
export const LABELS: Record<View, { income: string; expense: string; balance: string }> = {
  household: { income: "収入", expense: "支出", balance: "残り" },
  business: { income: "売上", expense: "経費", balance: "利益" },
  all: { income: "収入", expense: "支出", balance: "残り" },
};

/** 合計表示では家計と副業に同じ名前のカテゴリ（その他など）があるため、副業のものを区別する */
export function categoryName(c: Category | null | undefined, view: View): string {
  if (!c) return "未分類";
  return view === "all" && c.account_type === "business" ? `${c.name}（副業）` : c.name;
}
