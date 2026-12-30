import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Gallery } from "../components/Gallery";
import { useApp } from "../components/context";
import { MarkedPhoto } from "../components/MarkedPhoto";
import { Icon, ItemList, PlacePicker, Sheet } from "../components/ui";
import { confirmItems, itemMarker, moveItems, photosOf, trash } from "../lib/actions";
import { daysAgo, isStale, splitNames } from "../lib/names";
import { placePath } from "../lib/tree";

export function ItemPage() {
  const { id = "" } = useParams();
  const { backend, data, run, readOnly } = useApp();
  const navigate = useNavigate();
  const [now] = useState(() => Date.now());
  const [panel, setPanel] = useState<"edit" | "move" | null>(null);
  const item = data.items.find((i) => i.id === id);
  if (!item) return <p>この持ち物は見つかりません。消されたか、別の家の物です。</p>;

  const close = () => setPanel(null);
  const marked = itemMarker(data, item);
  const placePhoto = marked?.photo ?? (item.place_id ? photosOf(data.photos, "place_id", item.place_id)[0] : undefined);
  const together = item.place_id ? data.items.filter((i) => i.place_id === item.place_id && i.id !== id) : [];
  const path = placePath(data.places, item.place_id);

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <h1 className={`min-w-0 text-2xl font-bold break-words ${item.name ? "" : "text-sub"}`}>{item.name || "名前なし"}</h1>
        <button
          aria-label="お気に入り"
          aria-pressed={item.is_favorite}
          disabled={readOnly}
          className="grid size-11 shrink-0 place-items-center text-accent aria-pressed:[&_svg]:fill-current"
          onClick={() =>
            void run(
              () => backend.update("items", [id], { is_favorite: !item.is_favorite }),
              item.is_favorite ? "お気に入りから外しました" : "お気に入りに入れました",
            )
          }
        >
          <Icon name="star" />
        </button>
      </div>
      {item.place_id ? (
        <Link to={`/place/${item.place_id}`} className="my-3 block rounded-xl bg-tint p-4 text-lg font-bold">
          {path}
        </Link>
      ) : (
        <p className="my-3 rounded-xl bg-soft p-4">{path}</p>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <span className={isStale(item.checked_at, now) ? "font-bold" : "text-sub"}>
          最終確認：{daysAgo(item.checked_at, now)}
          {isStale(item.checked_at, now) && "（しばらく確認していません）"}
        </span>
        {item.place_id && !readOnly && (
          <button className="btn" onClick={() => void run(() => confirmItems(backend, [item]), "確認済みにしました")}>
            ここにあった
          </button>
        )}
      </div>
      <Gallery key={id} owner={{ item_id: id }} alt={item.name || "名前なしの物"} />
      {placePhoto && (
        <>
          <h2 className="heading">入っている場所</h2>
          <Link to={`/photo/${placePhoto.id}`} className="block rounded-xl bg-soft">
            <MarkedPhoto
              photo={placePhoto}
              alt={`${path}の写真`}
              ring
              pins={marked ? [{ ...marked.marker, label: item.name }] : []}
              imageClass="max-h-[46dvh]"
            />
            {!marked && !readOnly && (
              <span className="block p-2 text-center text-sm font-bold text-accent">押して、この物の位置に印を付ける</span>
            )}
          </Link>
        </>
      )}
      {item.note && (
        <>
          <h2 className="heading">メモ</h2>
          <p className="whitespace-pre-wrap">{item.note}</p>
        </>
      )}
      {(item.tags.length > 0 || item.aliases.length > 0) && (
        <div className="mt-4 space-y-2 text-sm">
          {item.tags.length > 0 && (
            <p className="flex flex-wrap gap-2">
              {item.tags.map((t) => (
                <Link key={t} to={`/items?tag=${encodeURIComponent(t)}`} className="chip">
                  #{t}
                </Link>
              ))}
            </p>
          )}
          {item.aliases.length > 0 && <p className="text-sub">別の呼び名：{item.aliases.join("、")}</p>}
        </div>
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
              const patch = { name: String(form.get("name")).trim(), note: String(form.get("note")).trim(), tags: splitNames(String(form.get("tags"))).slice(0, 20), aliases: splitNames(String(form.get("aliases"))).slice(0, 20) };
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
            <label className="block text-sm font-bold">
              タグ（「、」で区切る）
              <input className="input mt-1 font-normal" name="tags" defaultValue={item.tags.join("、")} placeholder="例：文房具、防災" maxLength={500} />
            </label>
            <label className="block text-sm font-bold">
              別の呼び名（検索で見つかるようになります）
              <input className="input mt-1 font-normal" name="aliases" defaultValue={item.aliases.join("、")} placeholder="例：ちょきちょき" maxLength={500} />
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
            close();
            if (to !== item.place_id) void run(() => moveItems(backend, [item], to), "移動しました");
          }}
        />
      )}
    </>
  );
}
