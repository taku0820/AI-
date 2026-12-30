import { placePath } from "./tree";
import type { Item, Place } from "./types";

/** 全角半角・大文字小文字・ひらがなカタカナ・空白の違いをなくす */
export const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s+/g, "");

/** 「キッチンばさみ」を「はさみ」でも見つけられるよう、濁点・半濁点も外す */
const withoutDakuten = (s: string) => s.normalize("NFD").replace(/[\u3099\u309a]/g, "");

/** 小さいほどよく合っている。合わなければ null */
function score(word: string, name: string, rest: string): number | null {
  const n = normalize(name);
  if (n.startsWith(word)) return 0;
  if (n.includes(word)) return 1;
  if (normalize(rest).includes(word)) return 2;
  const loose = withoutDakuten(word);
  if (withoutDakuten(n).includes(loose)) return 3;
  if (withoutDakuten(normalize(rest)).includes(loose)) return 4;
  return null;
}

function rank<T extends { name: string }>(rows: T[], query: string, rest: (row: T) => string): T[] {
  const words = query.split(/\s+/).map(normalize).filter(Boolean);
  if (!words.length) return [];
  return rows
    .flatMap((row) => {
      let total = 0;
      for (const w of words) {
        const s = score(w, row.name, rest(row));
        if (s === null) return [];
        total += s;
      }
      return [{ row, total }];
    })
    .sort((a, b) => a.total - b.total || a.row.name.localeCompare(b.row.name, "ja"))
    .map((r) => r.row);
}

export function search(query: string, items: Item[], places: Place[]) {
  return {
    items: rank(items, query, (i) => `${i.note}\n${i.place_id ? placePath(places, i.place_id) : ""}`),
    places: rank(places, query, () => ""),
  };
}
