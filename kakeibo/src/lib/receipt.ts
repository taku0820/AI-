import { toDateString } from "./date";
import { MAX_AMOUNT } from "./money";
import type { AccountType } from "./types";

export type Receipt = {
  /** YYYY-MM-DD */
  date: string | null;
  amount: number | null;
  store: string | null;
  /** 店名から推測したカテゴリ名 */
  category: Partial<Record<AccountType, string>>;
  /** 合計を読み違えたときに選び直すための、ほかの金額 */
  otherAmounts: number[];
};

/**
 * 店名 → カテゴリ名の辞書。上にあるものほど優先する。
 * ここに足すだけで対応する店を増やせる。
 */
const STORES: { household: string; business?: string; names: string[] }[] = [
  {
    household: "食費",
    names: [
      "セブン-イレブン",
      "ファミリーマート",
      "ローソン",
      "ミニストップ",
      "デイリーヤマザキ",
      "セイコーマート",
      "イオン",
      "マックスバリュ",
      "イトーヨーカドー",
      "西友",
      "ライフ",
      "サミット",
      "マルエツ",
      "ヤオコー",
      "ベルク",
      "オーケー",
      "業務スーパー",
      "成城石井",
      "まいばすけっと",
      "コープ",
      "バロー",
      "平和堂",
      "万代",
      "ロピア",
      "トライアル",
      "ラ・ムー",
      "ハローズ",
      "エブリイ",
      "ゆめタウン",
      "サニー",
      "マルナカ",
      "フジ",
      "コストコ",
      "シャトレーゼ",
      "マクドナルド",
      "モスバーガー",
      "ケンタッキー",
      "すき家",
      "吉野家",
      "松屋",
      "なか卯",
      "丸亀製麺",
      "はなまるうどん",
      "サイゼリヤ",
      "ガスト",
      "ジョイフル",
      "ココス",
      "デニーズ",
      "くら寿司",
      "スシロー",
      "はま寿司",
      "餃子の王将",
      "日高屋",
      "スターバックス",
      "ドトール",
      "タリーズ",
      "コメダ珈琲",
      "ミスタードーナツ",
    ],
  },
  {
    household: "日用品",
    names: [
      "マツモトキヨシ",
      "ウエルシア",
      "ツルハドラッグ",
      "スギ薬局",
      "ココカラファイン",
      "サンドラッグ",
      "コスモス",
      "クリエイト",
      "カワチ薬品",
      "ダイソー",
      "セリア",
      "キャンドゥ",
      "ニトリ",
      "無印良品",
      "カインズ",
      "コメリ",
      "コーナン",
      "DCM",
      "ナフコ",
      "ビバホーム",
      "ドン・キホーテ",
      "東急ハンズ",
      "ロフト",
    ],
  },
  {
    household: "教育",
    business: "書籍",
    names: ["紀伊國屋書店", "丸善", "ジュンク堂", "TSUTAYA", "三省堂", "有隣堂", "ブックオフ", "未来屋書店"],
  },
  {
    household: "交通",
    names: [
      "ENEOS",
      "エネオス",
      "出光",
      "apollostation",
      "コスモ石油",
      "JR東日本",
      "JR東海",
      "JR西日本",
      "タイムズ",
      "三井のリパーク",
    ],
  },
  { household: "娯楽", names: ["TOHOシネマズ", "イオンシネマ", "ラウンドワン", "カラオケ", "ゲオ", "GEO"] },
  {
    household: "通信費",
    business: "通信費按分",
    names: ["ドコモショップ", "ソフトバンク", "auショップ", "楽天モバイル"],
  },
  // チェーン名で決まらないときの一般的な言葉
  { household: "医療", names: ["クリニック", "医院", "病院", "歯科", "調剤薬局", "薬局"] },
  { household: "教育", business: "書籍", names: ["書店", "ブックス"] },
  { household: "食費", names: ["スーパー", "食堂", "レストラン", "珈琲", "カフェ", "ベーカリー", "ラーメン", "弁当"] },
  { household: "日用品", names: ["ドラッグ", "ホームセンター"] },
  { household: "交通", names: ["駐車場", "パーキング", "タクシー"] },
];

/** STORES のうち、チェーン店の名前が並ぶ先頭からの数（残りは「弁当」などの一般的な言葉） */
const CHAINS = STORES.findIndex((s) => s.names.includes("クリニック"));

/** 表記の揺れを吸収する。数字どうしの間の空白は、日付と時刻の区切りなので残す */
const squash = (line: string) =>
  line
    .normalize("NFKC")
    .replace(/\\/g, "¥")
    .replace(/(?<!\d)\s+|\s+(?!\d)/g, "");

/** 照合用の文字列。銀行の明細は小さいカナを使わない（キユウヨ）ため、大きいカナにそろえる */
export const nameKey = (s: string) =>
  s
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[ァィゥェォッャュョヮ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 1))
    .replace(/[\s\-‐‑–—−ー・.,]/g, "");

/** 店名などを含む文字から、辞書でカテゴリ名を推測する */
export function guessCategory(text: string): Receipt["category"] | null {
  const key = nameKey(text);
  return STORES.find((s) => s.names.some((n) => key.includes(nameKey(n)))) ?? null;
}

/** text のどこかに word が含まれるか。読み違いを maxErrors 文字まで許す */
function includesFuzzy(text: string, word: string, maxErrors: number): boolean {
  if (text.includes(word)) return true;
  if (maxErrors === 0) return false;
  let prev = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (const ch of text) {
    const row = [0];
    for (let i = 1; i <= word.length; i++)
      row[i] = Math.min(prev[i - 1] + (word[i - 1] === ch ? 0 : 1), prev[i] + 1, row[i - 1] + 1);
    if (row[word.length] <= maxErrors) return true;
    prev = row;
  }
  return false;
}

function toDate(y: number, m: number, d: number, today: string): string | null {
  const date = new Date(y, m - 1, d);
  if (date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  const s = toDateString(date);
  // 未来の日付は読み違いか有効期限なので使わない
  return s >= "2000-01-01" && s <= today ? s : null;
}

function findDate(lines: string[], today: string): string | null {
  const patterns: [RegExp, (y: string) => number][] = [
    [/(20\d\d)[年/.-](\d{1,2})[月/.-](\d{1,2})/, Number],
    [/(?:令和|R)(\d{1,2}|元)[年/.-](\d{1,2})[月/.-](\d{1,2})/, (y) => 2018 + (y === "元" ? 1 : Number(y))],
    // 「26/10/14」。住所の「12-3-4」と紛らわしいのでハイフン区切りは対象外
    [/(?<!\d)'?(\d\d)[年/.](\d{1,2})[月/.](\d{1,2})/, (y) => 2000 + Number(y)],
  ];
  for (const [pattern, year] of patterns)
    for (const line of lines) {
      if (/期限|有効|まで/.test(line)) continue;
      const m = line.match(pattern);
      const date = m && toDate(year(m[1]), Number(m[2]), Number(m[3]), today);
      if (date) return date;
    }
  return null;
}

type Money = { value: number; marked: boolean };

/** 行に含まれる金額。marked は ¥ や桁区切りがあり、金額である確度が高いもの */
function moneyIn(line: string): Money[] {
  return [...line.matchAll(/([¥*]?)(\d{1,3}(?:[,.]\d{3})+|\d+)(?![\d%]|[点個コ枚])/g)]
    .map((m) => ({ value: Number(m[2].replace(/[,.]/g, "")), marked: m[1] !== "" || /[,.]/.test(m[2]) }))
    .filter((m) => m.value >= 1 && m.value <= MAX_AMOUNT);
}

/** 見出しに続く金額。同じ行になければ、金額だけの次の行を見る */
function amountAfter(lines: string[], label: RegExp, exclude: RegExp): number | null {
  for (const [i, line] of lines.entries()) {
    const m = line.match(label);
    if (!m || exclude.test(line)) continue;
    const found = moneyIn(line.slice(m.index! + m[0].length));
    const best = found.find((x) => x.marked) ?? found[0];
    if (best) return best.value;
    if (/^[¥*]?[\d,.]+円?$/.test(lines[i + 1] ?? "")) {
      const next = moneyIn(lines[i + 1])[0];
      if (next) return next.value;
    }
  }
  return null;
}

const TOTAL = /[合台含].?[計討訃]|総計/; // 「台計」「合討」はよくある読み違い
const NOT_TOTAL = /小計|消費税|税額|内税|外税|対象|点数|ポイント|値引|割引/;

/** 合計の行なのに、金額らしい金額（¥1,234 など）が読めていないか */
export function isTotalUnread(rawLine: string): boolean {
  const line = squash(rawLine);
  return TOTAL.test(line) && !NOT_TOTAL.test(line) && !moneyIn(line).some((m) => m.marked && m.value >= 100);
}

function findAmount(lines: string[]): number | null {
  const total =
    amountAfter(lines, TOTAL, NOT_TOTAL) ??
    amountAfter(lines, /請求(?:金)?額|支払(?:い)?(?:金)?額|領収(?:金)?額|現計/, NOT_TOTAL);
  // 小計よりずっと小さい合計は、点数などの読み違い。間違った金額を入れるより、空欄にして知らせる
  const subtotal = amountAfter(lines, /小計/, /対象/);
  // ただし、ほかの行（税率の対象額など）にも同じ金額があれば、読み違えたのは小計のほう
  const appears = (n: number) => lines.filter((l) => moneyIn(l).some((m) => m.marked && m.value === n)).length;
  const plausible = (n: number) => subtotal === null || n >= subtotal / 2 || (n >= 100 && appears(n) > 1);
  if (total !== null && plausible(total)) return total;
  const paid = amountAfter(lines, /預か?り?/, /残高/);
  const change = amountAfter(lines, /釣銭?り?/, /残高/);
  return paid !== null && change !== null && paid > change && plausible(paid - change) ? paid - change : null;
}

function findStore(rawLines: string[]): Pick<Receipt, "store" | "category"> {
  // 紙の外側のゴミは広い空白で離れているので、行の中で一番長いかたまりだけを見る
  const head = rawLines
    .slice(0, 10)
    .map((l) =>
      l
        .normalize("NFKC")
        .split(/\s{3,}/)
        .sort((a, b) => b.length - a.length)[0]
        .trim(),
    )
    .map((l) => l.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, ""))
    .filter((l) => !/^軽(?!井沢)/.test(l)); // 「軽」で始まるのは軽減税率の品名
  for (const { names, household, business } of STORES)
    for (const name of names) {
      const key = nameKey(name);
      for (const line of head) {
        const text = nameKey(line);
        const exact = text.includes(key);
        if (exact || includesFuzzy(text, key, key.length >= 6 ? 1 : 0))
          // 店名から始まる行なら支店名も残し、読み違いやロゴのゴミがあれば辞書の名前を使う
          return { store: text.startsWith(key) ? line : name, category: { household, business } };
      }
    }
  // ロゴが読めなくても、下のほうの案内文や自社商品の名前から分かることがある。短い店名は品名と紛らわしいので使わない
  const body = rawLines.map(nameKey);
  for (const { names, household, business } of STORES.slice(0, CHAINS))
    for (const name of names) {
      const key = nameKey(name);
      if (key.length >= 4 && body.some((l) => l.includes(key)))
        return { store: name, category: { household, business } };
    }
  const other = head.find(
    (l) =>
      (l.match(/\p{L}/gu)?.length ?? 0) >= 2 &&
      !/領収|レシート|いらっしゃ|ありがとう|毎度|電話|TEL|レジ|登録番号|〒|[都道府県市区町村].*\d|\d{2,}[-/年]\d/i.test(
        l,
      ),
  );
  return { store: other ?? null, category: {} };
}

export function parseReceipt(text: string, today: string): Receipt {
  const rawLines = text.split("\n").filter((l) => l.trim());
  const lines = rawLines.map(squash);
  const amount = findAmount(lines);
  const others = lines
    .filter((l) => !/電話|TEL|〒|登録番号/i.test(l))
    .flatMap(moneyIn)
    .filter((m) => m.marked && m.value !== amount)
    .map((m) => m.value);
  return {
    date: findDate(lines, today),
    amount,
    ...findStore(rawLines),
    otherAmounts: [...new Set(others)].sort((a, b) => b - a).slice(0, 6),
  };
}
