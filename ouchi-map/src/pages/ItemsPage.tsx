import { useState } from "react";
import { useSearchParams } from "react-router";
import { useApp } from "../components/context";
import { ItemList } from "../components/ui";
import { isStale } from "../lib/names";
import type { Item } from "../lib/types";

const FILTERS: Record<string, { label: string; test: (i: Item, now: number) => boolean }> = {
  all: { label: "すべて", test: () => true },
  favorite: { label: "お気に入り", test: (i) => i.is_favorite },
  noname: { label: "名前なし", test: (i) => !i.name },
  noplace: { label: "場所なし", test: (i) => !i.place_id },
  stale: { label: "半年以上未確認", test: (i, now) => isStale(i.checked_at, now) },
};

export function ItemsPage() {
  const { data } = useApp();
  const [now] = useState(() => Date.now());
  const [params, setParams] = useSearchParams();
  const tag = params.get("tag");
  const key = params.get("filter") ?? "all";
  const filter = FILTERS[key] ?? FILTERS.all!;
  const counts = new Map<string, number>();
  for (const t of data.items.flatMap((i) => i.tags)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tags = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"));
  const items = data.items
    .filter((i) => (tag ? i.tags.includes(tag) : filter.test(i, now)))
    .toSorted((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <>
      <h1 className="mb-3 text-2xl font-bold">持ち物</h1>
      <div className="mb-3 flex flex-wrap gap-2">
        {Object.entries(FILTERS).map(([k, f]) => (
          <button
            key={k}
            className="chip"
            aria-pressed={!tag && f === filter}
            onClick={() => setParams(k === "all" ? {} : { filter: k }, { replace: true })}
          >
            {f.label}（{data.items.filter((i) => f.test(i, now)).length}）
          </button>
        ))}
      </div>
      {tags.length > 0 && (
        <div className="mb-3 flex max-h-40 flex-wrap gap-2 overflow-y-auto" role="group" aria-label="タグで絞り込む">
          {tags.map(([t, count]) => (
            <button key={t} className="chip" aria-pressed={t === tag} onClick={() => setParams(t === tag ? {} : { tag: t }, { replace: true })}>
              #{t}（{count}）
            </button>
          ))}
        </div>
      )}
      {items.length ? (
        <ItemList key={`${key}/${tag}`} items={items} selectable />
      ) : (
        <p className="mt-6 text-sub">当てはまる物はありません。</p>
      )}
    </>
  );
}
