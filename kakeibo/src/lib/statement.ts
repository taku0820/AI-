import { toDateString } from "./date";
import { MAX_AMOUNT } from "./money";
import { guessCategory, nameKey } from "./receipt";
import type { Category, EntryType, ImportRule, Transaction } from "./types";

// ---------- ファイルを表にする ----------

export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b)
    throw new Error("Excel ファイルのようです。CSV 形式で保存し直してください");
  if (bytes[0] === 0x25 && bytes[1] === 0x50) throw new Error("PDF は読み込めません。CSV 形式の明細を選んでください");
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes.includes(0)) throw new Error("CSV ファイルではないようです。明細の CSV を選んでください");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("shift_jis").decode(bytes); // 日本の銀行・カードで最も多い
  }
}

export function parseCsv(text: string): string[][] {
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const separator = firstLine.split("\t").length > firstLine.split(",").length ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (c === separator) {
      row.push(cell.trim());
      cell = "";
    } else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  endRow();
  return rows;
}

// ---------- 列の見分け ----------

/** separate: 出金と入金が別の列 / signed: 1列でマイナスが出金 / expense: 1列で利用額（カード） */
export type AmountStyle = "separate" | "signed" | "expense";

export type Mapping = {
  /** 1列、または年・月・日の3列 */
  date: number[];
  text: number[];
  style: AmountStyle;
  /** separate では出金の列、それ以外では金額の列 */
  amount: number;
  /** separate のときだけ使う入金の列 */
  income: number;
};

const norm = (s: string) => s.normalize("NFKC").replace(/\s/g, "");

export function parseDate(cells: string[]): string | null {
  const s = cells.length === 3 ? cells.map(norm).join("/") : norm(cells[0] ?? "");
  const m =
    s.match(/^(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})(?!\d)/) ??
    s.match(/^(\d{4})[年/.-](\d{1,2})[月/.-](\d{2})\d{1,2}:/) ?? // 空白を除いて日と時刻がつながった場合
    s.match(/^(\d{4})(\d{2})(\d{2})$/) ??
    s.match(/^(\d{2})[年/.-](\d{1,2})[月/.-](\d{1,2})(?!\d)/) ??
    s.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]) + (m[1].length === 2 ? 2000 : 0);
  const date = new Date(y, Number(m[2]) - 1, Number(m[3]));
  if (y < 2000 || y > 2100 || date.getMonth() !== Number(m[2]) - 1 || date.getDate() !== Number(m[3])) return null;
  return toDateString(date);
}

/** 「1,234」「-500」「▲500」「(500)」を整数にする。空欄や「-」は null */
export function parseSigned(cell: string): number | null {
  const s = norm(cell).replace(/[,¥\\円]/g, "");
  const m = s.match(/^([-−▲△(+]?)(\d+)(?:\.0+)?\)?$/);
  if (!m) return null;
  const n = Number(m[2]);
  return n > MAX_AMOUNT ? null : /[-−▲△(]/.test(m[1]) ? -n : n;
}

function fromHeader(header: string[]): Mapping | null {
  const h = header.map(norm);
  const all = (p: RegExp, not?: RegExp) => h.flatMap((c, i) => (p.test(c) && !not?.test(c) ? [i] : []));
  const dateWord = /利用日|利用年月日|取引日|取扱日|取り扱い日|操作日|日付|^年月日|^日時/;
  const parts = [/日.*\(年\)|^年$/, /日.*\(月\)|^月$/, /日.*\(日\)|^日$/].map((p) => h.findIndex((c) => p.test(c)));
  const date = parts.every((i) => i >= 0) ? parts : all(dateWord).slice(0, 1);
  const text = all(/利用店|利用先|利用場所|内容|摘要|取引先|詳細|店名|商品名/, /金額|利用日/);
  if (!date.length || !text.length) return null;

  const notAmount = /残高|海外|手数料|繰越|内容|先|区分|回数/;
  const signed = all(/入出金|出入金/, notAmount)[0];
  if (signed !== undefined) return { date, text, style: "signed", amount: signed, income: -1 };
  const out = all(/出金|引き?出し?|払い?出し?|支払い?金額|支出/, notAmount)[0];
  const income = all(/入金|預け?入れ?|預か?り|受け?入れ?|収入/, notAmount)[0];
  if (out !== undefined && income !== undefined) return { date, text, style: "separate", amount: out, income };
  const amount = all(/利用金?額/, notAmount)[0] ?? all(/金額|支払総額/, notAmount)[0];
  return amount === undefined ? null : { date, text, style: "expense", amount, income: -1 };
}

/** 見出しのない明細（三井住友カードなど）は、中身から列を推測する */
function fromContent(rows: string[][]): Mapping | null {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const count = (test: (cell: string) => boolean) =>
    Array.from({ length: width }, (_, i) => rows.filter((r) => test(r[i] ?? "")).length);
  const dates = count((c) => parseDate([c]) !== null && /[年/.-]/.test(c));
  const date = dates.indexOf(Math.max(...dates));
  if (!dates[date]) return null;
  const body = rows.filter((r) => parseDate([r[date] ?? ""]));
  const text = Array.from({ length: width }, (_, i) => i).find(
    (i) => i !== date && body.filter((r) => /\p{L}{2}/u.test(r[i] ?? "")).length > body.length / 2,
  );
  if (text === undefined) return null;
  const amount = Array.from({ length: width }, (_, i) => i).find(
    (i) => i > text && body.filter((r) => parseSigned(r[i] ?? "") !== null).length > body.length / 2,
  );
  return amount === undefined ? null : { date: [date], text: [text], style: "expense", amount, income: -1 };
}

export function detectMapping(rows: string[][]): Mapping | null {
  for (const row of rows.slice(0, 30)) {
    const mapping = fromHeader(row);
    if (mapping) return mapping;
  }
  return fromContent(rows);
}

// ---------- 明細を取り出す ----------

export type StatementLine = { date: string; type: EntryType; amount: number; text: string };

export function extractLines(rows: string[][], m: Mapping): { lines: StatementLine[]; skipped: string[][] } {
  const lines: StatementLine[] = [];
  const skipped: string[][] = [];
  for (const row of rows) {
    const date = parseDate(m.date.map((i) => row[i] ?? ""));
    const main = parseSigned(row[m.amount] ?? "") ?? 0;
    // 支出を正、収入を負にそろえる
    const spent =
      m.style === "separate" ? main - (parseSigned(row[m.income] ?? "") ?? 0) : m.style === "signed" ? -main : main;
    if (!date || spent === 0) {
      skipped.push(row);
      continue;
    }
    const words = m.text.map((i) => (row[i] ?? "").normalize("NFKC").replace(/\s+/g, " ").trim());
    const text = [...new Set(words.filter((w) => w && w !== "-"))].join(" ").slice(0, 200);
    lines.push({ date, type: spent > 0 ? "expense" : "income", amount: Math.abs(spent), text });
  }
  return { lines, skipped };
}

// ---------- 重複・カテゴリの判定 ----------

/**
 * new: 取り込む / registered: 同じ日付・金額・内容が登録済み / repeated: ファイル内に同じ行がある
 * similar: 手入力やレシートで同じ日・同じ金額の記録がある / transfer: カード引き落としや現金引き出しなど
 */
export type LineStatus = "new" | "registered" | "repeated" | "similar" | "transfer";

const lineKey = (date: string, type: string, amount: number, text: string) =>
  `${date}|${type}|${amount}|${nameKey(text)}`;

export function judgeLines(lines: StatementLine[], existing: Transaction[], isBank: boolean): LineStatus[] {
  const registered = new Map<string, number>();
  const others = new Map<string, number>();
  /** 按分した固定費は、明細には分ける前の金額で載るので合計して比べる */
  const fixed = new Map<string, Transaction>();
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  const take = (map: Map<string, number>, key: string) => {
    const n = map.get(key) ?? 0;
    if (n) map.set(key, n - 1);
    return n > 0;
  };
  for (const t of existing) {
    // 取り込み後にメモを直しても重複と分かるよう、元の摘要（import_key）で比べる
    add(registered, lineKey(t.date, t.type, t.amount, t.import_key ?? t.memo));
    if (t.source === "csv") continue;
    if (t.fixed_cost_id && t.fixed_cost_month) {
      const id = `${t.fixed_cost_id}|${t.fixed_cost_month}`;
      const first = fixed.get(id);
      fixed.set(id, first ? { ...first, amount: first.amount + t.amount } : t);
    } else add(others, lineKey(t.date, t.type, t.amount, ""));
  }
  for (const t of fixed.values()) add(others, lineKey(t.date, t.type, t.amount, ""));
  const seen = new Set<string>();
  return lines.map((l) => {
    const key = lineKey(l.date, l.type, l.amount, l.text);
    const repeated = seen.has(key);
    seen.add(key);
    if (take(registered, key)) return "registered";
    if (repeated) return "repeated";
    if (take(others, lineKey(l.date, l.type, l.amount, ""))) return "similar";
    const text = l.text.toUpperCase();
    if (
      isBank &&
      !/デビ[ツッ]ト/.test(text) &&
      /カ-?ー?ド|ATM|現金|引き?出し?|チャ[ージ-]*ジ|VISA|JCB|AMEX|ニコス|セゾン/.test(text)
    )
      return "transfer";
    return "new";
  });
}

/** 明細でよく見る言葉（店名の辞書で決まらなかったとき） */
const WORDS: [EntryType, string, string[]][] = [
  ["income", "給与", ["給与", "給料", "キュウヨ", "キュウリョウ"]],
  ["income", "賞与", ["賞与", "ショウヨ", "ボーナス"]],
  ["expense", "光熱費", ["電力", "デンリョク", "電気", "ガス", "水道", "スイドウ"]],
  ["expense", "通信費", ["NTT", "ドコモ", "DOCOMO", "KDDI", "ソフトバンク", "インターネット"]],
  ["expense", "住居", ["家賃", "ヤチン"]],
  ["expense", "娯楽", ["NETFLIX", "SPOTIFY", "HULU", "NINTENDO", "PLAYSTATION"]],
];

/** 利用者のルール（長いキーワードを優先）→ 店名の辞書 → よく見る言葉、の順で決める */
export function categorize(line: StatementLine, rules: ImportRule[], categories: Category[]): Category | null {
  const key = nameKey(line.text);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const matched = rules
    .filter(
      (r) => nameKey(r.keyword) && key.includes(nameKey(r.keyword)) && byId.get(r.category_id)?.type === line.type,
    )
    .sort((a, b) => nameKey(b.keyword).length - nameKey(a.keyword).length)[0];
  if (matched) return byId.get(matched.category_id)!;
  const name =
    (line.type === "expense" && guessCategory(line.text)?.household) ||
    WORDS.find(([type, , words]) => type === line.type && words.some((w) => key.includes(nameKey(w))))?.[1];
  return categories.find((c) => c.account_type === "household" && c.type === line.type && c.name === name) ?? null;
}
