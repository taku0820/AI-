import type { AccountType, EntryType, NewRow } from "./types";

export const COLORS = ["blue", "orange", "aqua", "yellow", "magenta", "green", "violet", "red", "gray"] as const;

export const colorVar = (color: string | undefined) =>
  `var(--c-${(COLORS as readonly string[]).includes(color ?? "") ? color : "gray"})`;

export const PAYMENT_METHODS = ["現金", "クレジットカード", "電子マネー・QR", "口座振替", "銀行振込", "その他"];

const household: [EntryType, string, string, (typeof COLORS)[number]][] = [
  ["expense", "食費", "🍚", "orange"],
  ["expense", "日用品", "🧻", "aqua"],
  ["expense", "住居", "🏠", "blue"],
  ["expense", "光熱費", "💡", "yellow"],
  ["expense", "通信費", "📱", "violet"],
  ["expense", "交通", "🚃", "green"],
  ["expense", "医療", "🏥", "red"],
  ["expense", "娯楽", "🎮", "magenta"],
  ["expense", "教育", "📚", "aqua"],
  ["expense", "その他", "📦", "gray"],
  ["income", "給与", "💰", "blue"],
  ["income", "賞与", "🎉", "orange"],
  ["income", "その他", "🪙", "gray"],
];

const business: typeof household = [
  ["income", "note", "📝", "green"],
  ["income", "LINEスタンプ", "💬", "aqua"],
  ["income", "アフィリエイト", "🔗", "violet"],
  ["income", "その他", "🪙", "gray"],
  ["expense", "ツール代", "🛠️", "blue"],
  ["expense", "書籍", "📚", "orange"],
  ["expense", "通信費按分", "📶", "violet"],
  ["expense", "その他", "📦", "gray"],
];

const toRows = (account_type: AccountType, rows: typeof household): NewRow<"categories">[] =>
  rows.map(([type, name, icon, color], i) => ({
    type,
    name,
    icon,
    color,
    account_type,
    sort_order: i,
  }));

export const DEFAULT_CATEGORIES: Record<AccountType, NewRow<"categories">[]> = {
  household: toRows("household", household),
  business: toRows("business", business),
};
