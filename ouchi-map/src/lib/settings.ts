import type { Quality } from "./image";

export type Theme = "auto" | "light" | "dark";

// 端末ごとの設定。家族で共有するデータには含めない
const read = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  const value = localStorage.getItem(`ouchi:${key}`);
  return allowed.includes(value as T) ? (value as T) : fallback;
};
const write = (key: string, value: string) => localStorage.setItem(`ouchi:${key}`, value);

export const getQuality = () => read<Quality>("quality", ["light", "standard", "high"], "standard");
export const setQuality = (q: Quality) => write("quality", q);

export const getTheme = () => read<Theme>("theme", ["auto", "light", "dark"], "auto");
export function setTheme(t: Theme) {
  write("theme", t);
  applyTheme();
}
export function applyTheme() {
  const theme = getTheme();
  const dark = theme === "dark" || (theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export const getLastPlace = () => localStorage.getItem("ouchi:last-place");
export const setLastPlace = (id: string | null) => (id ? write("last-place", id) : localStorage.removeItem("ouchi:last-place"));

export const guideSkipped = () => localStorage.getItem("ouchi:guide-skipped") === "1";
export const skipGuide = () => write("guide-skipped", "1");

export const getExportedAt = () => localStorage.getItem("ouchi:exported-at");
export const setExportedAt = () => write("exported-at", new Date().toISOString());
