import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "./defaults";
import {
  categorize, decodeCsv, detectMapping, extractLines, judgeLines, parseCsv, parseDate, parseSigned, type StatementLine,
} from "./statement";
import type { Category, Transaction } from "./types";

const read = (csv: string) => {
  const rows = parseCsv(csv);
  const m = detectMapping(rows);
  return m ? { style: m.style, ...extractLines(rows, m) } : null;
};
const short = (csv: string) => read(csv)?.lines.map((l) => [l.date, l.type === "income" ? l.amount : -l.amount, l.text]);

describe("文字コードとCSV", () => {
  it("Shift_JIS・UTF-8（BOM付き）を見分ける", () => {
    expect(decodeCsv(new Uint8Array([0x93, 0xfa, 0x95, 0x74]))).toBe("日付");
    expect(decodeCsv(new TextEncoder().encode("\uFEFF日付"))).toBe("日付");
  });
  it("Excel や PDF は理由を伝える", () => {
    expect(() => decodeCsv(new Uint8Array([0x50, 0x4b, 3, 4]))).toThrow("Excel");
    expect(() => decodeCsv(new Uint8Array([0x89, 0x50, 0, 1]))).toThrow("CSV ファイルではない");
  });
  it("引用符の中のカンマ・改行・二重引用符", () => {
    expect(parseCsv('a,"1,000"\r\n"改\n行","x""y"\r\n,,\r\n')).toEqual([["a", "1,000"], ["改\n行", 'x"y']]);
  });
});

describe("日付と金額", () => {
  it.each([
    ["2026/12/5", "2026-12-05"], ["2026年1月5日", "2026-01-05"], ["20261205", "2026-12-05"], ["261205", "2026-12-05"],
    ["26/12/05", "2026-12-05"], ["2026/12/05 09:10:00", "2026-12-05"], ["2026/02/30", null], ["合計", null], ["", null],
  ])("%s", (s, d) => expect(parseDate([s])).toBe(d));
  it.each([["1,234", 1234], ["-500", -500], ["▲1,000", -1000], ["¥980", 980], ["１２０", 120], ["-", null], ["", null], ["店", null]])(
    "%s", (s, n) => expect(parseSigned(s)).toBe(n));
});

describe("列の自動判定", () => {
  it("三菱UFJ型（支払い金額・預かり金額）", () =>
    expect(short(`"日付","摘要","摘要内容","支払い金額","預かり金額","差引残高","メモ","未資金化区分","入払区分"
"2026/12/1","口座振替3","ﾄｳｷﾖｳﾃﾞﾝﾘﾖｸ","8,000","","92,000","","","振替支払い"
"2026/12/25","給料","ｶ)ﾃｽﾄ","","280,000","372,000","","","振込入金"`)).toEqual([
      ["2026-12-01", -8000, "口座振替3 トウキヨウデンリヨク"], ["2026-12-25", 280000, "給料 カ)テスト"]]));
  it("三井住友銀行型（お引出し・お預入れ）", () =>
    expect(short(`年月日,お引出し,お預入れ,お取り扱い内容,残高\n2026/12/3,1500,,V デビット,100\n2026/12/4,,10,利息,110`)).toEqual([
      ["2026-12-03", -1500, "V デビット"], ["2026-12-04", 10, "利息"]]));
  it("ゆうちょ型（説明行のあとに見出し、8桁の日付）", () =>
    expect(short(`お客さま口座情報\n記号,12345\n取引日,受入金額（円）,払出金額（円）,詳細１,詳細２,現在（貸付）高\n20261210,,3000,払込み,スイドウ,5000`)).toEqual([
      ["2026-12-10", -3000, "払込み スイドウ"]]));
  it("楽天銀行型（1列でマイナスが出金）", () =>
    expect(short(`取引日,入出金(円),取引後残高(円),入出金内容\n20261201,-1200,8800,テスト商店\n20261202,5000,13800,振込`)).toEqual([
      ["2026-12-01", -1200, "テスト商店"], ["2026-12-02", 5000, "振込"]]));
  it("PayPay銀行型（年・月・日が別の列）", () =>
    expect(short(`操作日(年),操作日(月),操作日(日),操作時刻(時),操作時刻(分),操作時刻(秒),取引順番号,摘要,お支払金額,お預り金額,残高,メモ\n2026,12,7,10,0,0,1,ﾃｽﾄ,500,,100,-`)).toEqual([
      ["2026-12-07", -500, "テスト"]]));
  it("楽天カード型（利用金額。手数料や残高と間違えない）", () =>
    expect(short(`"利用日","利用店名・商品名","利用者","支払方法","利用金額","支払手数料","支払総額","12月支払金額","1月繰越残高","新規サイン"
"2026/11/20","イオン新宿","本人","1回払い","2300","0","2300","2300","0","*"`)).toEqual([["2026-11-20", -2300, "イオン新宿"]]));
  it("三井住友カード型（見出しなし、名前と合計の行は除く）", () => {
    const r = read(`テスト　様,4980-****-****-****,カード\n2026/11/01,セブン－イレブン,350,１,１,350,\n2026/11/02,返品,-100,１,１,-100,\n,,,,,250,`)!;
    expect(r.lines.map((l) => [l.date, l.type, l.amount])).toEqual([["2026-11-01", "expense", 350], ["2026-11-02", "income", 100]]);
    expect(r.skipped).toHaveLength(2);
  });
  it("JCB型・エポス型", () => {
    expect(short(`今回のお支払日,2027/01/10\nご利用者,カテゴリ,ご利用日,ご利用先など,ご利用金額(￥),支払区分,今回回数,訂正サイン,お支払い金額(￥),国内／海外,摘要,備考\n本人,,2026/11/05,ＥＮＥＯＳ,"4,000",１回,,,"4,000",国内,,`)).toEqual([["2026-11-05", -4000, "ENEOS"]]);
    expect(short(`種別（ショッピング、キャッシング、その他）,ご利用年月日,ご利用場所,ご利用内容,ご利用金額（キャッシングでは元金になります）,支払区分\nショッピング,2026年11月6日,マルイ,－,900,1回`)?.[0].slice(0, 2)).toEqual(["2026-11-06", -900]);
  });
  it("明細でなければ見分けない", () => expect(read("名前,住所\n山田,東京")).toBeNull());
});

const line = (p: Partial<StatementLine> = {}): StatementLine => ({ date: "2026-12-01", type: "expense", amount: 100, text: "テスト商店", ...p });
const tx = (p: Partial<Transaction>): Transaction => ({
  id: "t", date: "2026-12-01", amount: 100, type: "expense", category_id: null, account_type: "household", memo: "", payment_method: "",
  source: "csv", fixed_cost_id: null, fixed_cost_month: null, created_at: "", ...p,
});

describe("重複の判定", () => {
  it("登録済み（メモを直していても、表記が揺れても分かる）", () => {
    expect(judgeLines([line({ text: "ﾃｽﾄ商店" })], [tx({ memo: "直した", import_key: "テスト商店" })], false)).toEqual(["registered"]);
  });
  it("ファイル内の同じ行は2つ目を外し、2件登録済みなら両方登録済みにする", () => {
    const existing = tx({ import_key: "テスト商店" });
    expect(judgeLines([line(), line()], [], false)).toEqual(["new", "repeated"]);
    expect(judgeLines([line(), line()], [existing], false)).toEqual(["registered", "repeated"]);
    expect(judgeLines([line(), line()], [existing, existing], false)).toEqual(["registered", "registered"]);
  });
  it("レシートで入力済みの買い物を知らせる。別のCSVの同額は別物とみなす", () => {
    expect(judgeLines([line()], [tx({ source: "receipt", memo: "別の書き方" })], false)).toEqual(["similar"]);
    expect(judgeLines([line()], [tx({ import_key: "別の店" })], false)).toEqual(["new"]);
  });
  it("按分した固定費は、2件の合計が明細の金額と同じなら知らせる", () => {
    const part = (amount: number) => tx({ amount, source: "fixed", fixed_cost_id: "f", fixed_cost_month: "2026-12", memo: "スマホ代" });
    const rows = [part(line().amount - 200), part(200)];
    expect(judgeLines([line()], rows, false)).toEqual(["similar"]);
    expect(judgeLines([line({ amount: 200 })], rows, false)).toEqual(["new"]);
  });
  it("銀行のカード引き落とし・ATMだけを振替とみなす", () => {
    const t = ["ラクテンカードサービス", "ATM", "デビットカード 商店", "口座振替 デンキ"].map((text) => line({ text }));
    expect(judgeLines(t, [], true)).toEqual(["transfer", "transfer", "new", "new"]);
    expect(judgeLines([line({ text: "カードケース店" })], [], false)).toEqual(["new"]);
  });
});

describe("カテゴリの自動判定", () => {
  const categories = [...DEFAULT_CATEGORIES.household, ...DEFAULT_CATEGORIES.business].map((c, i) => ({ ...c, id: String(i) }) as Category);
  const id = (name: string, type: string, account = "household") => categories.find((c) => c.name === name && c.type === type && c.account_type === account)!.id;
  const name = (l: Partial<StatementLine>, rules: [string, string][] = []) =>
    categorize(line(l), rules.map(([keyword, category_id], i) => ({ id: String(i), keyword, category_id })), categories)?.name;
  it("辞書とよくある言葉（銀行特有の大きいカナも）", () => {
    expect(name({ text: "セブン-イレブン 渋谷" })).toBe("食費");
    expect(name({ text: "トウキヨウデンリヨク" })).toBe("光熱費");
    expect(name({ text: "ガスト" })).toBe("食費");
    expect(name({ text: "キユウヨ", type: "income" })).toBe("給与");
    expect(name({ text: "なぞの店" })).toBeUndefined();
  });
  it("ルールが辞書より優先、長いキーワードが優先、種類が違えば使わない", () => {
    const rules: [string, string][] = [["セブン", id("その他", "expense")], ["セブンイレブン", id("ツール代", "expense", "business")]];
    expect(name({ text: "ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ" }, rules)).toBe("ツール代");
    expect(name({ text: "セブン銀行" }, rules)).toBe("その他");
    expect(name({ text: "セブン銀行", type: "income" }, rules)).toBeUndefined();
  });
});
