// 日付は時差によるズレを避けるため、すべて "YYYY-MM-DD" / "YYYY-MM" の文字列で扱う。

const pad = (n: number) => String(n).padStart(2, "0");

export function toDateString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const today = () => toDateString(new Date());
export const monthOf = (date: string) => date.slice(0, 7);

export function addMonths(month: string, diff: number): string {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + diff;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => `${month}-${pad(daysInMonth(month))}`;

/** 31日指定の固定費は、30日までの月なら30日に寄せる */
export function dateInMonth(month: string, day: number): string {
  return `${month}-${pad(Math.min(day, daysInMonth(month)))}`;
}

export function formatMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y}年${m}月`;
}

export function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const week = "日月火水木金土"[new Date(y, m - 1, d).getDay()];
  return `${m}月${d}日（${week}）`;
}
