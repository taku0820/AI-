import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Gallery } from "../components/Gallery";
import { useApp } from "../components/context";
import { AddPlace, Breadcrumbs, Icon, ItemList, PlacePicker, PlaceRow, Sheet } from "../components/ui";
import { confirmItems, trashPlace } from "../lib/actions";
import { daysAgo } from "../lib/names";
import { childPlaces, subtreeIds } from "../lib/tree";

export function PlacePage() {
  const { id = "" } = useParams();
  const { backend, data, run, readOnly } = useApp();
  const navigate = useNavigate();
  const [now] = useState(() => Date.now());
  const [panel, setPanel] = useState<"name" | "move" | "empty" | null>(null);
  const place = data.places.find((p) => p.id === id);
  if (!place) return <p>この場所は見つかりません。消されたか、別の家の場所です。</p>;

  const children = childPlaces(data.places, id);
  const items = data.items.filter((i) => i.place_id === id);
  const close = () => setPanel(null);

  async function remove(moveTo: string | null) {
    close();
    const ok = await run(() => trashPlace(backend, data, id, moveTo), `「${place!.name}」をゴミ箱に入れました`);
    if (ok) void navigate(place!.parent_id ? `/place/${place!.parent_id}` : "/map", { replace: true });
  }

  return (
    <>
      <Breadcrumbs id={place.parent_id} />
      <h1 className="mb-3 text-2xl font-bold">{place.name}</h1>
      <Gallery key={id} owner={{ place_id: id }} alt={place.name} />

      <h2 className="heading">入っている物（{items.length}点）</h2>
      {items.length > 0 && !readOnly && (
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <button className="btn" onClick={() => void run(() => confirmItems(backend, items), "中身を確認済みにしました")}>
            中身を確認した
          </button>
          <span className="text-sm text-sub">
            いちばん古い確認：{daysAgo(items.reduce((a, i) => (i.checked_at < a ? i.checked_at : a), items[0]!.checked_at), now)}
          </span>
        </div>
      )}
      {items.length ? <ItemList key={`items-${id}`} items={items} hidePlace selectable /> : <p className="text-sm text-sub">まだありません。「撮影」から登録できます。</p>}

      <h2 className="heading">中の場所</h2>
      <ul className="mb-3">
        {children.map((p) => (
          <PlaceRow key={p.id} place={p} />
        ))}
      </ul>
      <AddPlace key={`add-${id}`} parentId={id} />

      <Link to={`/qr?place=${id}`} className="btn mt-8 w-full">
        <Icon name="qr" />
        QRコードを印刷
      </Link>
      {!readOnly && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button className="btn px-2" onClick={() => setPanel("name")}>
            名前を変更
          </button>
          <button className="btn px-2" onClick={() => setPanel("move")}>
            移動
          </button>
          <button className="btn btn-danger px-2" onClick={() => (items.length + children.length ? setPanel("empty") : void remove(null))}>
            消す
          </button>
        </div>
      )}

      {panel === "name" && (
        <Sheet title="場所の名前を変更" onClose={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get("name")).trim();
              if (name) void run(() => backend.update("places", [id], { name }), "名前を変更しました").then((ok) => ok && close());
            }}
          >
            <input className="input" name="name" aria-label="場所の名前" defaultValue={place.name} maxLength={50} required />
            <button className="btn btn-main mt-4 w-full">保存する</button>
          </form>
        </Sheet>
      )}
      {panel === "move" && (
        <PlacePicker
          title={`「${place.name}」の移動先`}
          initial={place.parent_id}
          exclude={subtreeIds(data.places, id)}
          rootLabel="部屋として、いちばん上に置く"
          action="に移動する"
          onClose={close}
          onPick={(to) => {
            const from = place.parent_id;
            close();
            if (to === from) return;
            void run(async () => {
              await backend.update("places", [id], { parent_id: to });
              return () => backend.update("places", [id], { parent_id: from });
            }, "中身ごと移動しました");
          }}
        />
      )}
      {panel === "empty" && (
        <PlacePicker
          title="中身の移動先を選んでください"
          initial={place.parent_id}
          exclude={subtreeIds(data.places, id)}
          rootLabel="中身の場所を決めずに消す"
          action="に中身を移して消す"
          onClose={close}
          onPick={(to) => void remove(to)}
        />
      )}
    </>
  );
}
