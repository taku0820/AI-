import { addMonths, dateInMonth, daysInMonth, monthOf } from "./date";
import type { AccountType, Category, EntryType, FixedCost, NewRow, Transaction } from "./types";

export type Totals = { income: number; expense: number; balance: number };

export function totals(txs: Transaction[]): Totals {
  let income = 0;
  let expense = 0;
  for (const t of txs) {
    if (t.type === "income") income += t.amount;
    else expense += t.amount;
  }
  return { income, expense, balance: income - expense };
}

/**
 * 1日あたり使える額。予算があれば「予算−支出」、なければ「収入−支出」を、
 * 今日を含む残り日数で割る。過去の月には意味がないので null。
 */
export function dailyAllowance(
  month: string,
  today: string,
  t: Totals,
  budget: number | null,
): { perDay: number; daysLeft: number } | null {
  const current = monthOf(today);
  if (month < current) return null;
  const days = daysInMonth(month);
  const daysLeft = month === current ? days - Number(today.slice(8)) + 1 : days;
  const left = budget === null ? t.balance : budget - t.expense;
  return { perDay: Math.max(0, Math.floor(left / daysLeft)), daysLeft };
}

export type CategorySlice = { category: Category | null; amount: number; ratio: number };

export function breakdown(txs: Transaction[], categories: Category[], type: EntryType): CategorySlice[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const sums = new Map<Category | null, number>();
  let total = 0;
  for (const t of txs) {
    if (t.type !== type) continue;
    const c = (t.category_id && byId.get(t.category_id)) || null;
    sums.set(c, (sums.get(c) ?? 0) + t.amount);
    total += t.amount;
  }
  return [...sums]
    .map(([category, amount]) => ({ category, amount, ratio: amount / total }))
    .sort((a, b) => b.amount - a.amount);
}

/** 予算を決めたカテゴリと、その使用額。使っていないカテゴリも 0 円で含める */
export function categoryBudgets(txs: Transaction[], categories: Category[], account: AccountType) {
  return categories.flatMap((category) => {
    const budget = category.monthly_budget;
    if (!budget || category.type !== "expense" || category.account_type !== account) return [];
    const spent = txs.reduce((s, t) => (t.type === "expense" && t.category_id === category.id ? s + t.amount : s), 0);
    return [{ category, budget, spent }];
  });
}

export function monthlyTrend(txs: Transaction[], lastMonth: string, count = 6) {
  return Array.from({ length: count }, (_, i) => {
    const month = addMonths(lastMonth, i - count + 1);
    return { month, ...totals(txs.filter((t) => monthOf(t.date) === month)) };
  });
}

/** 支出のカテゴリを、手で記録した回数の多い順に返す。足りない分は並び順で補う */
export function frequentCategories(txs: Transaction[], categories: Category[], account: AccountType, count = 4) {
  const used = new Map<string, number>();
  for (const t of txs)
    if (t.category_id && (t.source === "manual" || t.source === "receipt"))
      used.set(t.category_id, (used.get(t.category_id) ?? 0) + 1);
  return categories
    .filter((c) => c.account_type === account && c.type === "expense")
    .sort((a, b) => (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) || a.sort_order - b.sort_order)
    .slice(0, count);
}

/** 有効な固定費のうち、その月にまだ反映していないものを記録の形にして返す */
export function pendingFixedCosts(fixed: FixedCost[], txs: Transaction[], month: string): NewRow<"transactions">[] {
  const done = new Set(txs.filter((t) => t.fixed_cost_month === month).map((t) => t.fixed_cost_id));
  return fixed
    .filter((f) => f.is_active && !done.has(f.id))
    .map((f) => ({
      date: dateInMonth(month, f.day_of_month),
      amount: f.amount,
      type: "expense",
      category_id: f.category_id,
      account_type: f.account_type,
      memo: f.name,
      payment_method: f.payment_method,
      source: "fixed",
      fixed_cost_id: f.id,
      fixed_cost_month: month,
    }));
}
