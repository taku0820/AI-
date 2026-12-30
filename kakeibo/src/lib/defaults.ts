import type { EntryType, NewRow } from "./types";

export const COLORS = ["blue", "orange", "aqua", "yellow", "magenta", "green", "violet", "red", "gray"] as const;

export const colorVar = (color: string | undefined) =>
  `var(--c-${(COLORS as readonly string[]).includes(color ?? "") ? color : "gray"})`;

export const PAYMENT_METHODS = ["現金", "クレジットカード", "電子マネー・QR", "口座振替", "銀行振込", "その他"];

const rows: [EntryType, string, string, (typeof COLORS)[number]][] = [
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

export const DEFAULT_CATEGORIES: NewRow<"categories">[] = rows.map(([type, name, icon, color], i) => ({
  type,
  name,
  icon,
  color,
  account_type: "household",
  sort_order: i,
}));
