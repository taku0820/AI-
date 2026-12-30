import { describe, expect, it } from "vitest";
import { EMPTY_DATA, mergeBackup, parseBackup, readAll, toBackup, type AllData } from "./backup";
import { DEFAULT_CATEGORIES } from "./defaults";
import { createLocalStore, newId } from "./store";
import { categoryBudgets, frequentCategories } from "./summary";
import type { Category, Transaction } from "./types";

const cat = (p: Partial<Category> = {}): Category => ({ ...DEFAULT_CATEGORIES.household[0], id: newId(), monthly_budget: null, ...p });
const tx = (p: Partial<Transaction> = {}): Transaction => ({
  id: newId(), date: "2026-12-01", amount: 100, type: "expense", category_id: null, account_type: "household", memo: "",
  payment_method: "現金", source: "manual", fixed_cost_id: null, fixed_cost_month: null, import_key: null,
  created_at: "2026-12-01T00:00:00.000Z", ...p,
});
function sample(): AllData {
  const c = cat();
  const f = { id: newId(), name: "家賃", amount: 60000, category_id: c.id, account_type: "household" as const, payment_method: "口座振替", day_of_month: 27, is_active: true, business_percent: 20, business_category_id: c.id };
  return {
    categories: [c], fixed_costs: [f],
    budgets: [{ id: newId(), year_month: "2026-12", amount: 200000, account_type: "household" }],
    import_rules: [{ id: newId(), keyword: "イオン", category_id: c.id }],
    transactions: [tx({ category_id: c.id }), tx({ fixed_cost_id: f.id, fixed_cost_month: "2026-12", source: "fixed" }), tx({ fixed_cost_id: f.id, fixed_cost_month: "2026-12", source: "fixed", account_type: "business" })],
  };
}

describe("バックアップ", () => {
  it("書き出して読み直すと同じ内容になり、user_id は含まない", () => {
    const data = sample();
    const text = toBackup({ ...data, budgets: data.budgets.map((b) => ({ ...b, user_id: "秘密" })) }, new Date());
    expect(parseBackup(text)).toEqual(data);
    expect(text).not.toContain("秘密");
  });
  it("別のファイルや壊れたファイルは、理由をつけて断る", () => {
    expect(() => parseBackup("日付,金額")).toThrow("読めません");
    expect(() => parseBackup("{}")).toThrow("この家計簿の");
    expect(() => parseBackup("null")).toThrow("この家計簿の");
    const bad = JSON.parse(toBackup(sample(), new Date()));
    bad.transactions[1].amount = -5;
    expect(() => parseBackup(JSON.stringify(bad))).toThrow("記録の2件目：amount");
  });
  it("同じバックアップを何度足しても増えない", () => {
    const data = sample();
    expect(mergeBackup(data, data)).toEqual(data);
    expect(mergeBackup(EMPTY_DATA, data)).toEqual(data);
  });
  it("別の端末のデータに足す：同名カテゴリはまとめ、参照先も付け替える", () => {
    const [now, old] = [sample(), sample()];
    const r = mergeBackup(now, old);
    expect(r.categories).toEqual(now.categories);
    expect(r.budgets).toEqual(now.budgets);
    expect(r.import_rules).toEqual(now.import_rules);
    expect(r.transactions).toHaveLength(6);
    expect(r.transactions[3].category_id).toBe(now.categories[0].id);
    expect(r.fixed_costs[1].business_category_id).toBe(now.categories[0].id);
    expect(r.transactions[4].fixed_cost_id).toBe(old.fixed_costs[0].id);
  });
  it("参照先のないカテゴリは未分類にし、ルールは捨てる", () => {
    const r = mergeBackup(EMPTY_DATA, { ...sample(), categories: [] });
    expect(r.transactions[0].category_id).toBeNull();
    expect(r.import_rules).toEqual([]);
  });
  it("予算のない古いバックアップも読め、足すときは未設定のカテゴリにだけ予算を引き継ぐ", () => {
    const old = JSON.parse(toBackup(sample(), new Date()));
    delete old.categories[0].monthly_budget;
    expect(parseBackup(JSON.stringify(old)).categories[0].monthly_budget).toBeNull();
    const data = (monthly_budget: number | null): AllData => ({ ...EMPTY_DATA, categories: [cat({ monthly_budget })] });
    const merged = (now: number | null, backup: number | null) =>
      mergeBackup(data(now), data(backup)).categories.map((c) => c.monthly_budget);
    expect(merged(null, 40000)).toEqual([40000]);
    expect(merged(30000, 40000)).toEqual([30000]);
    expect(merged(null, null)).toEqual([null]);
  });
  it("容量不足で失敗したら、元のデータに戻る", async () => {
    const m = new Map<string, string>();
    let limit = Infinity;
    const store = createLocalStore({
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => {
        if (v.length > limit) throw new Error("QuotaExceeded");
        m.set(k, v);
      },
    });
    const now = sample();
    await store.replaceAll(now);
    limit = 2000;
    await expect(store.replaceAll({ ...sample(), transactions: Array.from({ length: 50 }, () => tx()) })).rejects.toThrow("容量");
    limit = Infinity;
    expect(await readAll(store)).toEqual(now);
  });
});

it("よく使うカテゴリ：手で記録した回数の順、足りなければ並び順", () => {
  const cs = DEFAULT_CATEGORIES.household.map((c) => ({ ...c, id: c.type + c.name }));
  const use = (name: string, n: number, source: Transaction["source"] = "manual") =>
    Array.from({ length: n }, () => tx({ category_id: "expense" + name, source }));
  const r = frequentCategories([...use("娯楽", 2), ...use("交通", 3), ...use("住居", 9, "fixed")], cs, "household");
  expect(r.map((c) => c.name)).toEqual(["交通", "娯楽", "食費", "日用品"]);
});

it("カテゴリごとの予算：未使用は0円、副業・予算なしは含めない", () => {
  const food = cat({ monthly_budget: 40000 });
  const play = cat({ name: "娯楽", monthly_budget: 5000 });
  const work = cat({ account_type: "business", monthly_budget: 1000 });
  const txs = [tx({ category_id: food.id, amount: 300 }), tx({ category_id: food.id, amount: 200 }), tx({ category_id: work.id })];
  const r = categoryBudgets(txs, [food, play, work, cat({ name: "交通" })], "household");
  expect(r.map((x) => [x.category.name, x.spent, x.budget])).toEqual([["食費", 500, 40000], ["娯楽", 0, 5000]]);
});
