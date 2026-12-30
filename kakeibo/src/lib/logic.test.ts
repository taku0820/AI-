import { describe, expect, it } from "vitest";
import { transactionsToCsv } from "./csv";
import { addMonths, dateInMonth, monthEnd } from "./date";
import { DEFAULT_CATEGORIES } from "./defaults";
import { parseAmount, yen } from "./money";
import { createLocalStore, newId } from "./store";
import { breakdown, dailyAllowance, monthlyTrend, pendingFixedCosts, totals } from "./summary";
import type { Category, FixedCost, Transaction } from "./types";

const tx = (p: Partial<Transaction>): Transaction => ({
  id: newId(), date: "2026-12-01", amount: 1000, type: "expense", category_id: null, account_type: "household",
  memo: "", payment_method: "現金", source: "manual", fixed_cost_id: null, fixed_cost_month: null, created_at: "", ...p,
});
const fixed = (p: Partial<FixedCost>): FixedCost => ({
  id: "f1", name: "家賃", amount: 60000, category_id: null, account_type: "household",
  payment_method: "口座振替", day_of_month: 31, is_active: true, ...p,
});
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("日付", () => {
  it("年をまたいで月を移動できる", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-03", -5)).toBe("2025-10");
  });
  it("月末をうるう年も含めて扱える", () => {
    expect(monthEnd("2028-02")).toBe("2028-02-29");
    expect(dateInMonth("2026-02", 31)).toBe("2026-02-28");
    expect(dateInMonth("2026-04", 5)).toBe("2026-04-05");
  });
});

describe("金額", () => {
  it("カンマ・全角・円記号つきを読める", () => {
    expect(parseAmount("1,200円")).toBe(1200);
    expect(parseAmount("￥１２００")).toBe(1200);
  });
  it("不正な値は null", () => {
    for (const s of ["", "0", "-5", "1.5", "abc", "9999999999"]) expect(parseAmount(s)).toBeNull();
  });
  it("マイナス表示", () => expect(yen(-1500)).toBe("−¥1,500"));
});

describe("集計", () => {
  const t = totals([tx({ type: "income", amount: 300000 }), tx({ amount: 100000 })]);
  it("収支", () => expect(t).toEqual({ income: 300000, expense: 100000, balance: 200000 }));
  it("1日あたり：今日を含む残り日数で割る", () => {
    expect(dailyAllowance("2026-12", "2026-12-22", t, null)).toEqual({ perDay: 20000, daysLeft: 10 });
    expect(dailyAllowance("2026-12", "2026-12-31", t, 150000)).toEqual({ perDay: 50000, daysLeft: 1 });
    expect(dailyAllowance("2026-12", "2026-12-22", t, 50000)?.perDay).toBe(0);
    expect(dailyAllowance("2026-11", "2026-12-22", t, null)).toBeNull();
  });
  it("カテゴリ別：多い順、不明なカテゴリは未分類にまとめる", () => {
    const food = { ...DEFAULT_CATEGORIES.household[0], id: "food" } as Category;
    const r = breakdown(
      [tx({ category_id: "food", amount: 300 }), tx({ amount: 50 }), tx({ category_id: "消えた", amount: 50 }), tx({ type: "income" })],
      [food],
      "expense",
    );
    expect(r).toEqual([{ category: food, amount: 300, ratio: 0.75 }, { category: null, amount: 100, ratio: 0.25 }]);
  });
  it("推移は記録のない月も0で埋める", () => {
    const r = monthlyTrend([tx({ date: "2025-12-31" })], "2026-02");
    expect(r.map((x) => x.month)).toEqual(["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(r.map((x) => x.expense)).toEqual([0, 0, 0, 1000, 0, 0]);
  });
});

describe("固定費の反映", () => {
  it("停止中と反映済みを除き、日付は月末に寄せる", () => {
    const list = [fixed({}), fixed({ id: "f2" }), fixed({ id: "f3", is_active: false })];
    const r = pendingFixedCosts(list, [tx({ fixed_cost_id: "f2", fixed_cost_month: "2026-02" })], "2026-02");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ fixed_cost_id: "f1", date: "2026-02-28", amount: 60000, source: "fixed" });
  });
});

describe("按分", () => {
  const phone = fixed({ name: "スマホ代", amount: 7999, category_id: "h", business_percent: 20, business_category_id: "b" });
  it("家計分と副業分に分け、合計は元の金額と一致する", () => {
    const r = pendingFixedCosts([phone], [], "2026-12");
    expect(r.map((t) => [t.account_type, t.amount, t.category_id, t.memo])).toEqual([
      ["household", 6400, "h", "スマホ代"],
      ["business", 1599, "b", "スマホ代（¥7,999の20%）"],
    ]);
  });
  it("副業分が1円未満なら分けない", () => {
    expect(pendingFixedCosts([{ ...phone, amount: 4 }], [], "2026-12").map((t) => t.amount)).toEqual([4]);
  });
  it("全額を反映したあとに割合を決めても、その月には足さない", () => {
    expect(pendingFixedCosts([phone], [tx({ fixed_cost_id: "f1", fixed_cost_month: "2026-12" })], "2026-12")).toEqual([]);
  });
  it("2件とも保存でき、もう一度反映しても増えない", async () => {
    const s = createLocalStore(memory());
    const rows = pendingFixedCosts([phone], [], "2026-12");
    await s.insert("transactions", rows);
    await s.insert("transactions", rows);
    expect(await s.listTransactions("2026-12-01", "2026-12-31")).toHaveLength(2);
  });
});

describe("お試しモードの保存", () => {
  it("初期カテゴリや固定費を二重登録しない", async () => {
    const s = createLocalStore(memory());
    await s.insert("categories", DEFAULT_CATEGORIES.household);
    await s.insert("categories", DEFAULT_CATEGORIES.household);
    expect(await s.list("categories")).toHaveLength(13);
    await expect(s.insert("categories", [DEFAULT_CATEGORIES.household[0]], "reject")).rejects.toThrow("同じもの");
    const rows = pendingFixedCosts([fixed({})], [], "2026-02");
    await s.insert("transactions", rows);
    await s.insert("transactions", rows);
    expect(await s.listTransactions("2026-02-01", "2026-02-28")).toHaveLength(1);
  });
  it("カテゴリを消しても記録は残る", async () => {
    const s = createLocalStore(memory());
    await s.insert("categories", DEFAULT_CATEGORIES.household);
    const [c] = await s.list("categories");
    await s.insert("transactions", [tx({ category_id: c.id }), tx({})]);
    await s.remove("categories", c.id);
    const r = await s.listTransactions("2026-12-01", "2026-12-31");
    expect(r.map((t) => t.category_id)).toEqual([null, null]);
  });
});

describe("CSV出力", () => {
  it("古い順に並べ、記号を含む文字や数式を安全に書き出す", () => {
    const note = { ...DEFAULT_CATEGORIES.business[0], id: "note" } as Category;
    const csv = transactionsToCsv(
      [
        tx({ date: "2026-03-02", memo: "=1+1", amount: 500 }),
        tx({ date: "2026-03-01", memo: '記事"A",B', amount: 980, type: "income", category_id: "note", account_type: "business", payment_method: "銀行振込" }),
      ],
      [note],
    );
    expect(csv).toBe(
      "\uFEFF日付,区分,種別,カテゴリ,内容,支払い方法,収入金額,支出金額\r\n" +
        '2026/03/01,副業,売上,note,"記事""A"",B",銀行振込,980,\r\n' +
        "2026/03/02,家計,支出,未分類,'=1+1,現金,,500\r\n",
    );
  });
});
