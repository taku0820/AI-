import { Link, Navigate, useSearchParams } from "react-router";
import { useApp } from "../components/context";
import { countItems, Icon, ItemList, ItemRow, PlaceRow } from "../components/ui";
import { inboxPhotos } from "../lib/actions";
import { search } from "../lib/search";
import { addRecentItem, getRecentItems, guideSkipped } from "../lib/settings";
import { childPlaces } from "../lib/tree";

export function HomePage() {
  const { data, readOnly } = useApp();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const inbox = inboxPhotos(data).length;
  const empty = !data.places.length && !data.items.length && !inbox;
  if (empty && !readOnly && !guideSkipped()) return <Navigate to="/guide" replace />;

  const recent = data.items.toSorted((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const favorites = data.items.filter((i) => i.is_favorite);
  const searched = getRecentItems()
    .flatMap((id) => data.items.find((i) => i.id === id) ?? [])
    .slice(0, 5);
  return (
    <>
      <h1 className="text-2xl font-bold">おうちMAP</h1>
      <div className="mt-3 flex gap-2">
      <form role="search" className="flex-1" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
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
        <Link to="/scan" className="btn min-h-14 shrink-0 flex-col gap-0 px-3 text-xs">
          <Icon name="qr" />
          QRを読む
        </Link>
      </div>
      {query.trim() ? (
        <Results query={query} />
      ) : (
        <>
          <p className="mt-3 text-sm text-sub">
            持ち物 {data.items.length}点・場所 {data.places.length}か所
          </p>
          {inbox > 0 && (
            <Link to="/inbox" className="mt-3 flex min-h-12 items-center justify-between rounded-xl bg-tint px-4 font-bold">
              未整理の写真が{inbox}枚あります
              <span aria-hidden="true">＞</span>
            </Link>
          )}
          {favorites.length > 0 && (
            <>
              <h2 className="heading">お気に入り</h2>
              <ul>
                {favorites.slice(0, 5).map((i) => (
                  <ItemRow key={i.id} item={i} />
                ))}
              </ul>
              {favorites.length > 5 && (
                <Link to="/items?filter=favorite" className="btn mt-3 w-full">
                  お気に入りをすべて見る（{favorites.length}点）
                </Link>
              )}
            </>
          )}
          {searched.length > 0 && (
            <>
              <h2 className="heading">最近探した物</h2>
              <ul>
                {searched.map((i) => (
                  <ItemRow key={i.id} item={i} />
                ))}
              </ul>
            </>
          )}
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
      <ItemList key={query} items={items} onOpen={(i) => addRecentItem(i.id)} />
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
