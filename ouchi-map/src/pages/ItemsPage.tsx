import { useSearchParams } from "react-router";
import { useApp } from "../components/context";
import { ItemList } from "../components/ui";
import type { Item } from "../lib/types";

const FILTERS: Record<string, { label: string; test: (i: Item) => boolean }> = {
  all: { label: "すべて", test: () => true },
  noname: { label: "名前なし", test: (i) => !i.name },
  noplace: { label: "場所なし", test: (i) => !i.place_id },
};

export function ItemsPage() {
  const { data } = useApp();
  const [params, setParams] = useSearchParams();
  const key = params.get("filter") ?? "all";
  const filter = FILTERS[key] ?? FILTERS.all!;
  const items = data.items.filter(filter.test).toSorted((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <>
      <h1 className="mb-3 text-2xl font-bold">持ち物</h1>
      <div className="mb-3 flex flex-wrap gap-2">
        {Object.entries(FILTERS).map(([k, f]) => (
          <button
            key={k}
            className="chip"
            aria-pressed={f === filter}
            onClick={() => setParams(k === "all" ? {} : { filter: k }, { replace: true })}
          >
            {f.label}（{data.items.filter(f.test).length}）
          </button>
        ))}
      </div>
      {items.length ? <ItemList key={key} items={items} /> : <p className="mt-6 text-sub">当てはまる物はありません。</p>}
    </>
  );
}
