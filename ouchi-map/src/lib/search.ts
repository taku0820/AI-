import { normalize } from "./normalize";
import { synonymsOf } from "./synonyms";
import { placePath } from "./tree";
import type { Item, Place } from "./types";

/** 「キッチンばさみ」を「はさみ」でも見つけられるよう、濁点・半濁点も外す */
const withoutDakuten = (s: string) => s.normalize("NFD").replace(/[\u3099\u309a]/g, "");

type Text = { name: string; aliases: string[]; rest: string };

/** 小さいほどよく合っている。合わなければ null */
function score(word: string, synonyms: string[], { name, aliases, rest }: Text): number | null {
  if (name.startsWith(word)) return 0;
  if (name.includes(word)) return 1;
  if (aliases.some((a) => a.includes(word))) return 2;
  if (synonyms.some((s) => name.includes(s) || aliases.includes(s))) return 3;
  if (rest.includes(word)) return 4;
  const loose = withoutDakuten(word);
  if ([name, ...aliases].some((t) => withoutDakuten(t).includes(loose))) return 5;
  if (withoutDakuten(rest).includes(loose)) return 6;
  return null;
}

function rank<T extends { name: string }>(rows: T[], query: string, text: (row: T) => Text): T[] {
  const words = query
    .split(/\s+/)
    .map(normalize)
    .filter(Boolean)
    .map((w) => [w, synonymsOf(w)] as const);
  if (!words.length) return [];
  return rows
    .flatMap((row) => {
      const target = text(row);
      let total = 0;
      for (const [word, synonyms] of words) {
        const s = score(word, synonyms, target);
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
    items: rank(items, query, (i) => ({
      name: normalize(i.name),
      aliases: i.aliases.map(normalize),
      rest: normalize([...i.tags, i.note, i.place_id ? placePath(places, i.place_id) : ""].join("\n")),
    })),
    places: rank(places, query, (p) => ({ name: normalize(p.name), aliases: [], rest: "" })),
  };
}
