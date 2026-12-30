import { expect, it } from "vitest";
import { searchTransactions } from "./search";
import type { Category, Transaction } from "./types";

const food = { id: "c1", name: "食費", type: "expense", account_type: "household" } as Category;
const row = (id: string, memo: string, amount: number, category_id: string | null = null, payment_method = "現金") =>
  ({ id, memo, amount, category_id, payment_method, account_type: "household" }) as Transaction;
const txs = [
  row("aeon", "ｲｵﾝ ﾏﾙｼｪ", 1200, "c1"),
  row("cafe", "ＳＴＡＲ Coffee", 500, null, "クレジットカード"),
  row("book", "本屋", 11200),
  row("route", "国道1200号の駐車場", 300),
];
const find = (query: string) => searchTransactions(txs, [food], query).map((t) => t.id);

it.each([
  ["イオン", ["aeon"]],
  ["いおん", ["aeon"]],
  ["star", ["cafe"]],
  ["食費", ["aeon"]],
  ["未分類", ["cafe", "book", "route"]],
  ["クレジット", ["cafe"]],
])("「%s」で、表記の違いによらず見つかる", (query, ids) => expect(find(query)).toEqual(ids));

it("金額は一致したものだけ（11200 は 1200 で出ない）", () => {
  expect(find("1200")).toEqual(["aeon", "route"]);
  expect(find("¥1,200")).toEqual(["aeon"]);
  expect(find("１２００円")).toEqual(["aeon"]);
});

it("空白で区切ると絞り込み、空なら何も返さない", () => {
  expect(find("いおん　1200")).toEqual(["aeon"]);
  expect(find("いおん 500")).toEqual([]);
  expect(find(" 　")).toEqual([]);
});
