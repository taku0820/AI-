import { describe, expect, it } from "vitest";
import { newItem, newPlace } from "../src/lib/actions";
import { capacity } from "../src/lib/capacity";
import { daysAgo, isStale, splitNames } from "../src/lib/names";
import { qrPath, tokenFrom } from "../src/lib/qr";
import { search } from "../src/lib/search";
import { placePath, subtreeIds, UNSET_PLACE } from "../src/lib/tree";
import type { Photo } from "../src/lib/types";
import { uuid } from "../src/lib/util";

const living = newPlace("リビング", null);
const tv = newPlace("テレビ台", living.id);
const top = newPlace("上段", tv.id);
const kitchen = newPlace("キッチン", null);
const places = [living, tv, top, kitchen];
const names = (q: string, items: ReturnType<typeof newItem>[]) => search(q, items, places).items.map((i) => i.name);

describe("検索", () => {
  const items = [newItem("キッチンばさみ", kitchen.id), newItem("ハサミ", top.id), newItem("単３電池", top.id, "予備 USB"), newItem("", tv.id)];
  it("ひらがな・カタカナ・濁点の違いがあっても見つけ、近い名前を先に出す", () => {
    expect(names("はさみ", items)).toEqual(["ハサミ", "キッチンばさみ"]);
  });
  it("全角半角・大文字小文字の違いを気にしない", () => {
    expect(names("単3", items)).toEqual(["単３電池"]);
    expect(names("ｕｓｂ", items)).toEqual(["単３電池"]);
  });
  it("場所の名前でも探せて、名前のない物も見つかる", () => {
    expect(names("テレビ台", items)).toHaveLength(3);
  });
  it("空白で区切ると絞り込む", () => {
    expect(names("上段　電池", items)).toEqual(["単３電池"]);
  });
  it("別の呼び方で登録した物も見つける", () => {
    const more = [newItem("鋏", null), newItem("乾電池", null), newItem("ホッチキス", null), newItem("傘", null)];
    expect(names("はさみ", more)).toEqual(["鋏"]);
    expect(names("でんち", more)).toEqual(["乾電池"]);
    expect(names("ステープラー", more)).toEqual(["ホッチキス"]);
    expect(names("つめきり", more)).toEqual([]);
  });
  it("自分で付けた呼び名とタグでも見つける", () => {
    const item = { ...newItem("裁縫箱", null), aliases: ["おばあちゃんの箱"], tags: ["手芸"] };
    expect(names("おばあちゃん", [item])).toEqual(["裁縫箱"]);
    expect(names("手芸", [item])).toEqual(["裁縫箱"]);
  });
  it("空白だけなら何も出さない", () => {
    expect(names("  ", items)).toEqual([]);
  });
});

describe("場所", () => {
  it("住所を上から順につなげる", () => {
    expect(placePath(places, top.id)).toBe("リビング ＞ テレビ台 ＞ 上段");
    expect(placePath(places, null)).toBe(UNSET_PLACE);
  });
  it("中にある場所をすべて集める", () => {
    expect(subtreeIds(places, living.id)).toEqual(new Set([living.id, tv.id, top.id]));
  });
  it("壊れたデータで輪になっていても止まる", () => {
    const a = newPlace("a", null);
    const b = newPlace("b", a.id);
    a.parent_id = b.id;
    expect(placePath([a, b], a.id)).toBe("b ＞ a");
  });
});

it("入っている物を区切って、重複をまとめる", () => {
  expect(splitNames("はさみ、 のり,電池，、はさみ")).toEqual(["はさみ", "のり", "電池"]);
});

it.each([
  [699, "ok"],
  [700, "notice"],
  [900, "warn"],
  [950, "stop"],
])("容量 %dMB は %s", (mb, level) => {
  expect(capacity([{ bytes: mb * 1e6 } as Photo]).level).toBe(level);
});

it("QRコードから番号を取り出し、ほかのURLは無視する", () => {
  const token = uuid();
  expect(tokenFrom(`https://old.example.com/q/${token}`)).toBe(token);
  expect(tokenFrom(`https://example.com/q/${token}/../../x`)).toBeNull();
  expect(tokenFrom("https://example.com/")).toBeNull();
  expect(qrPath(`https://example.com/q/${token}`).size).toBeGreaterThan(30);
});

it("最終確認日を短く表す", () => {
  const now = Date.parse("2026-12-30T00:00:00Z");
  expect(["2026-12-30", "2026-12-27", "2026-06-01", "2023-12-01"].map((d) => daysAgo(d, now))).toEqual(["今日", "3日前", "7か月前", "3年前"]);
  expect([isStale("2026-06-01", now), isStale("2026-08-01", now)]).toEqual([true, false]);
});

it("UUID v4 の形をしている", () => {
  expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
