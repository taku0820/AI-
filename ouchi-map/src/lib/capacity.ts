import type { Photo } from "./types";

/** Supabase 無料枠のストレージ */
export const LIMIT_BYTES = 1_000_000_000;

export type Level = "ok" | "notice" | "warn" | "stop";

export function capacity(photos: Photo[]) {
  // ゴミ箱の写真も、完全に消すまでは容量を使っている
  const used = photos.reduce((sum, p) => sum + p.bytes, 0);
  const percent = (used / LIMIT_BYTES) * 100;
  const level: Level = percent >= 95 ? "stop" : percent >= 90 ? "warn" : percent >= 70 ? "notice" : "ok";
  return { used, percent, level };
}
