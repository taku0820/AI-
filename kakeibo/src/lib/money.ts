export const MAX_AMOUNT = 999_999_999;

export function yen(n: number): string {
  return `${n < 0 ? "−" : ""}¥${Math.abs(n).toLocaleString("ja-JP")}`;
}

/** 「1,200円」「１２００」なども受け付ける。1円以上の整数でなければ null */
export function parseAmount(input: string): number | null {
  const s = input.normalize("NFKC").replace(/[,¥\\円\s]/g, "");
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= MAX_AMOUNT ? n : null;
}
