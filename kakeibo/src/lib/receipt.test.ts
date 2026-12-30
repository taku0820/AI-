import { describe, expect, it } from "vitest";
import { isTotalUnread, parseReceipt } from "./receipt";

const read = (text: string) => parseReceipt(text, "2026-12-30");

describe("レシートの解析（Tesseract が実際に出力した文字）", () => {
  it("スーパー：小計・お預りではなく合計を選び、紙の外のゴミを無視する", () => {
    const r = read(`0                イオン 新宿店                 】
東京都新宿区西新宿1-2-3     4
                 電話 03-1234-5678
』          2026年12月28日(月) 18:42
計 牛乳                                       \\238
肝 小計                                  \\1,206
有き 外科 8%                                \\96 藤
合計                                  \\1,302 蘭
盲 (内消費税等           \\96) 胃
計 お預り                                  \\2,000
庫 お釣り                                   \\698 藤
3       お買上点数 4点`);
    expect(r).toMatchObject({ date: "2026-12-28", amount: 1302, store: "イオン 新宿店" });
    expect(r.category.household).toBe("食費");
    expect(r.otherAmounts).toEqual([2000, 1206, 698, 238, 96]);
  });
  it("ドラッグストア：店名を1文字読み違えても辞書で直す", () => {
    const r = read(`|      マツモトキヨンシ 池袋店      |
』                     TEL 03-9876-5432
       2026/11/30 20:11 No.4412
小計              2,558
誠 内税額                                            232 監
お買上合計                                           \\2, 558 甘`);
    expect(r).toMatchObject({ date: "2026-11-30", amount: 2558, store: "マツモトキヨシ" });
    expect(r.category.household).toBe("日用品");
  });
  it("書店：2桁の年を読み、家計と副業で別のカテゴリを薦める", () => {
    const r = read(`      紀伊國屋書店 新宿本店
J   〒1690-0922 東京都新宿区新宿3-17-7
            26/10/14 12:30           !
当 合計                    \\2, 640 和則
ヨ (内税10%                   \\240)`);
    expect(r).toMatchObject({ date: "2026-10-14", amount: 2640, category: { household: "教育", business: "書籍" } });
  });
});

describe("レシートの解析（書式の違い）", () => {
  it("和暦", () => {
    expect(read("令和8年 1月 5日").date).toBe("2026-01-05");
    expect(read("R8.12.3 10:00").date).toBe("2026-12-03");
  });
  it("未来の日付・有効期限・ありえない日付は使わない", () => {
    expect(read("ポイント有効期限 2026/01/31\n2027/01/31\n2026/02/30").date).toBeNull();
  });
  it("日と時刻がくっつかない", () => expect(read("2026/11/3 20:11").date).toBe("2026-11-03"));
  it("合計の金額が次の行にある", () => expect(read("合計\n¥3,480").amount).toBe(3480));
  it("点数や税率を金額と間違えない", () => {
    expect(read("合計 3点 ¥980").amount).toBe(980);
    expect(read("8%対象合計 ¥500\n消費税合計 ¥40\n合計 ¥540").amount).toBe(540);
  });
  it("合計が読めなければ お預り − お釣り で求める", () => {
    expect(read("お預り ¥2,000\nお釣り ¥698").amount).toBe(1302);
  });
  it("辞書にない店は最初のそれらしい行を使い、カテゴリは決めつけない", () => {
    expect(read("領収書\n山田商店\n電話 03-1111-2222")).toMatchObject({ store: "山田商店", category: {} });
  });
  it("何も読めないとき", () => {
    expect(read("|| ~ 、\n")).toEqual({ date: null, amount: null, store: null, category: {}, otherAmounts: [] });
  });
});

describe("実物のレシートで見つかった読み違い", () => {
  const read = (text: string) => parseReceipt(text, "2026-12-30");
  const items = "2026年12月30日(水)09:58 ウ\n軽★大きなふり塩銀鮭弁当 598\n軽シロ Mタマ";
  it("ロゴのゴミがついた店名は辞書の名前にし、品名の「弁当」を店名にしない", () => {
    expect(read(`3pヴ2ウェエブリイ\n松永店     TEL 084-939-6161\n${items}`)).toMatchObject({
      store: "エブリイ",
      date: "2026-12-30",
      category: { household: "食費" },
    });
    expect(read(`ーー 等v\n${items}`).store).not.toContain("弁当");
  });
  it("ロゴが読めなくても、自社商品の名前から店が分かる", () => {
    expect(read(`mmm\n${items}\n軽エブリイ木綿とうふ`).store).toBe("エブリイ");
  });
  it("小計よりずっと小さい金額は合計にしない", () => {
    expect(read("小計 ¥3,452\n合計 ¥10")).toMatchObject({ amount: null, otherAmounts: [3452, 10] });
    expect(read("小計 ¥3,452\n合計 ¥3,728").amount).toBe(3728);
    expect(read("小計 ¥3,000\n割引 ¥500\n合計 ¥2,500").amount).toBe(2500);
  });
  it("小計のほうを読み違えていれば、2か所にある合計を信じる", () => {
    expect(read("小計 ¥9,452\n8%対象 ¥3,728\n内8%税 ¥276\n合計 ¥3,728").amount).toBe(3728);
  });
  it("合計の行の金額が読めていないことに気づく", () => {
    for (const l of ["合計/ 18点    ギ\\3. アグ8", "含計/ 18点          \\3. アブ8", "合計"])
      expect(isTotalUnread(l)).toBe(true);
    for (const l of ["合計/ 18点  \\3, 728", "お買上合計 ￥2,558", "小計", "合計点数", "お預り"])
      expect(isTotalUnread(l)).toBe(false);
  });
});
