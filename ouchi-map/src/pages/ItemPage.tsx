import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Gallery } from "../components/Gallery";
import { useApp } from "../components/context";
import { ItemList, Photo, PlacePicker, Sheet } from "../components/ui";
import { photosOf, trash } from "../lib/actions";
import { placePath } from "../lib/tree";

export function ItemPage() {
  const { id = "" } = useParams();
  const { backend, data, run, readOnly } = useApp();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<"edit" | "move" | null>(null);
  const item = data.items.find((i) => i.id === id);
  if (!item) return <p>この持ち物は見つかりません。消されたか、別の家の物です。</p>;

  const close = () => setPanel(null);
  const placePhoto = item.place_id ? photosOf(data.photos, "place_id", item.place_id)[0] : undefined;
  const together = item.place_id ? data.items.filter((i) => i.place_id === item.place_id && i.id !== id) : [];
  const path = placePath(data.places, item.place_id);

  return (
    <>
      <h1 className={`text-2xl font-bold ${item.name ? "" : "text-sub"}`}>{item.name || "名前なし"}</h1>
      {item.place_id ? (
        <Link to={`/place/${item.place_id}`} className="my-3 block rounded-xl bg-tint p-4 text-lg font-bold">
          {path}
        </Link>
      ) : (
        <p className="my-3 rounded-xl bg-soft p-4">{path}</p>
      )}
      <Gallery key={id} owner={{ item_id: id }} alt={item.name || "名前なしの物"} />
      {placePhoto && (
        <>
          <h2 className="heading">入っている場所</h2>
          <Link to={`/place/${item.place_id}`}>
            <Photo photo={placePhoto} size="full" alt={`${path}の写真`} className="max-h-[40dvh] min-h-40 w-full rounded-xl bg-soft object-contain" />
          </Link>
        </>
      )}
      {item.note && (
        <>
          <h2 className="heading">メモ</h2>
          <p className="whitespace-pre-wrap">{item.note}</p>
        </>
      )}
      {!readOnly && (
        <div className="mt-6 grid grid-cols-3 gap-2">
          <button className="btn" onClick={() => setPanel("edit")}>
            編集
          </button>
          <button className="btn" onClick={() => setPanel("move")}>
            移動
          </button>
          <button
            className="btn btn-danger"
            onClick={() =>
              void run(async () => {
                await trash(backend, "items", [id]);
                return () => backend.update("items", [id], { deleted_at: null });
              }, "ゴミ箱に入れました").then((ok) => ok && navigate(item.place_id ? `/place/${item.place_id}` : "/items", { replace: true }))
            }
          >
            消す
          </button>
        </div>
      )}
      {together.length > 0 && (
        <>
          <h2 className="heading">同じ場所にある物</h2>
          <ItemList items={together} hidePlace />
        </>
      )}
      {panel === "edit" && (
        <Sheet title="持ち物を編集" onClose={close}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const patch = { name: String(form.get("name")).trim(), note: String(form.get("note")).trim() };
              void run(() => backend.update("items", [id], patch), "保存しました").then((ok) => ok && close());
            }}
          >
            <label className="block text-sm font-bold">
              名前（なくても保存できます）
              <input className="input mt-1 font-normal" name="name" defaultValue={item.name} maxLength={100} />
            </label>
            <label className="block text-sm font-bold">
              メモ
              <textarea className="input mt-1 font-normal" name="note" rows={4} defaultValue={item.note} maxLength={2000} />
            </label>
            <button className="btn btn-main w-full">保存する</button>
          </form>
        </Sheet>
      )}
      {panel === "move" && (
        <PlacePicker
          title="移動先を選ぶ"
          initial={item.place_id}
          action="に移動する"
          onClose={close}
          onPick={(to) => {
            const from = item.place_id;
            close();
            if (to === from) return;
            void run(async () => {
              await backend.update("items", [id], { place_id: to });
              return () => backend.update("items", [id], { place_id: from });
            }, "移動しました");
          }}
        />
      )}
    </>
  );
}
