import { Link, Navigate, useSearchParams } from "react-router";
import { useApp } from "../components/context";
import { countItems, ItemList, ItemRow, PlaceRow } from "../components/ui";
import { search } from "../lib/search";
import { guideSkipped } from "../lib/settings";
import { childPlaces } from "../lib/tree";

export function HomePage() {
  const { data, readOnly } = useApp();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const empty = !data.places.length && !data.items.length;
  if (empty && !readOnly && !guideSkipped()) return <Navigate to="/guide" replace />;

  const recent = data.items.toSorted((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  return (
    <>
      <h1 className="text-2xl font-bold">おうちMAP</h1>
      <form role="search" className="mt-3" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
        <input
          type="search"
          enterKeyHint="search"
          className="input min-h-14 bg-soft"
          aria-label="物や場所を探す"
          placeholder="何を探していますか？"
          value={query}
          onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
        />
      </form>
      {query.trim() ? (
        <Results query={query} />
      ) : (
        <>
          <p className="mt-3 text-sm text-sub">
            持ち物 {data.items.length}点・場所 {data.places.length}か所
          </p>
          <h2 className="heading">部屋</h2>
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {childPlaces(data.places, null).map((p) => (
              <li key={p.id}>
                <Link to={`/place/${p.id}`} className="block rounded-xl bg-soft p-3">
                  <span className="block truncate font-bold">{p.name}</span>
                  <span className="text-sm text-sub">{countItems(data.places, data.items, p.id)}点</span>
                </Link>
              </li>
            ))}
          </ul>
          {!data.places.length && <Link to="/map" className="btn w-full">部屋を追加する</Link>}
          {recent.length > 0 && (
            <>
              <h2 className="heading">最近登録した物</h2>
              <ul>
                {recent.map((i) => (
                  <ItemRow key={i.id} item={i} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}

function Results({ query }: { query: string }) {
  const { data } = useApp();
  const { items, places } = search(query, data.items, data.places);
  const total = items.length + places.length;
  return (
    <div>
      <p role="status" className="heading">
        {total ? `${total}件見つかりました` : "見つかりませんでした"}
      </p>
      {!total && <p className="text-sub">短い言葉や、場所の名前でも探せます。まだ登録していない物は「撮影」から登録できます。</p>}
      <ItemList key={query} items={items} />
      {places.length > 0 && (
        <>
          <h2 className="heading">場所</h2>
          <ul>
            {places.map((p) => (
              <PlaceRow key={p.id} place={p} showPath />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
