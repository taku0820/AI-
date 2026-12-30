/** 印刷や一覧で使う「3日前」などの表し方 */
export function daysAgo(iso: string, now: number): string {
  const days = Math.floor((now - Date.parse(iso)) / 86_400_000);
  return days <= 0 ? "今日" : days < 60 ? `${days}日前` : days < 730 ? `${Math.floor(days / 30)}か月前` : `${Math.floor(days / 365)}年前`;
}

/** この日数を過ぎたら「しばらく確認していない」とする */
export const STALE_DAYS = 180;
export const isStale = (iso: string, now: number) => now - Date.parse(iso) > STALE_DAYS * 86_400_000;

/** 「はさみ、のり 、電池」を1つずつに分ける。同じ名前は1つにまとめる */
export const splitNames = (text: string): string[] => [
  ...new Set(
    text
      .split(/[、,，\n]/)
      .map((s) => s.trim().slice(0, 100))
      .filter(Boolean),
  ),
];
