import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { confirmItems, itemCover, itemMarker, moveItems, newPlace, photosOf, trash } from "../lib/actions";
import { childPlaces, placeChain, placePath, subtreeIds } from "../lib/tree";
import type { Item, Photo as PhotoRow, Place } from "../lib/types";
import { useApp } from "./context";

const PATHS = {
  home: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
  map: "M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z",
  camera: "M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z",
  box: "M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  place: "M12 21s7-6.3 7-11.5a7 7 0 1 0-14 0C5 14.700 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z",
  close: "M6 6l12 12M18 6 6 18",
  star: "M12 4l2.4 5.1 5.6.7-4.1 3.9 1.1 5.6-5-2.8-5 2.8 1.1-5.6L4 9.8l5.6-.7z",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2",
};
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-6 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth={name === "more" ? 3 : 1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={PATHS[name]} />
  </svg>
);

export function Photo({
  photo,
  size,
  alt,
  className = "",
  crop,
}: {
  photo: PhotoRow;
  size: "full" | "thumb";
  alt: string;
  className?: string;
  /** この位置（0〜1）のまわりだけを、正方形に切り抜いて見せる */
  crop?: { x: number; y: number };
}) {
  const { backend } = useApp();
  const path = size === "full" ? photo.path : photo.thumb_path;
  const [loaded, setLoaded] = useState<{ path: string; url: string | null } | null>(null);
  const [ratio, setRatio] = useState(1);
  useEffect(() => {
    let url: string | null = null;
    let stopped = false;
    backend.files
      .get(path)
      .then((blob) => {
        if (stopped) return;
        url = URL.createObjectURL(blob);
        setLoaded({ path, url });
      })
      .catch(() => !stopped && setLoaded({ path, url: null }));
    return () => {
      stopped = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [backend, path]);

  const current = loaded?.path === path ? loaded : null;
  if (current?.url && crop) {
    // 短い辺の約4割が枠いっぱいになる大きさにし、端では写真の外が見えないようにずらす
    const w = 2.5 * Math.max(1, ratio);
    const h = 2.5 * Math.max(1, 1 / ratio);
    const shift = (at: number, length: number) => `${Math.min(0, Math.max(1 - length, 0.5 - at * length)) * 100}%`;
    return (
      <span className={`relative block overflow-hidden ${className}`}>
        <img
          src={current.url}
          alt={alt}
          onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
          className="absolute max-w-none"
          style={{ width: `${w * 100}%`, height: `${h * 100}%`, left: shift(crop.x, w), top: shift(crop.y, h) }}
        />
      </span>
    );
  }
  if (current?.url) return <img src={current.url} alt={alt} className={className} />;
  return (
    <span className={`grid place-items-center bg-soft text-xs text-sub ${className}`}>
      {current ? (size === "full" ? "写真を読み込めません" : "×") : size === "full" ? "読み込み中…" : ""}
    </span>
  );
}

function Thumb({ photo, icon, crop }: { photo: PhotoRow | undefined; icon: IconName; crop?: { x: number; y: number } }) {
  const box = "size-14 shrink-0 rounded-lg";
  return photo ? (
    <Photo photo={photo} size="thumb" alt="" crop={crop} className={`${box} object-cover`} />
  ) : (
    <span className={`${box} grid place-items-center bg-tint text-accent`}>
      <Icon name={icon} />
    </span>
  );
}

const ROW = "flex items-center gap-3 border-b border-line py-2";

export function ItemThumb({ item }: { item: Item }) {
  const { data } = useApp();
  const own = photosOf(data.photos, "item_id", item.id)[0];
  // 物の写真がなければ、収納の写真から印のまわりを切り抜く
  const marked = own ? undefined : itemMarker(data, item);
  return <Thumb photo={own ?? marked?.photo ?? itemCover(data.photos, item)} crop={marked?.marker} icon="box" />;
}

function ItemText({ item, hidePlace }: { item: Item; hidePlace?: boolean }) {
  const { data } = useApp();
  return (
    <span className="min-w-0 flex-1">
      <span className={`block truncate ${item.name ? "" : "text-sub"}`}>{item.name || "名前なし"}</span>
      {!hidePlace && <span className="block text-sm text-sub">{placePath(data.places, item.place_id)}</span>}
    </span>
  );
}

export function ItemRow({ item, hidePlace, onOpen }: { item: Item; hidePlace?: boolean; onOpen?: () => void }) {
  return (
    <li>
      <Link to={`/item/${item.id}`} className={ROW} onClick={onOpen}>
        <ItemThumb item={item} />
        <ItemText item={item} hidePlace={hidePlace} />
        {item.is_favorite && (
          <span role="img" aria-label="お気に入り" className="text-accent">
            ★
          </span>
        )}
      </Link>
    </li>
  );
}

export function countItems(places: Place[], items: Item[], id: string): number {
  const ids = subtreeIds(places, id);
  return items.filter((i) => i.place_id && ids.has(i.place_id)).length;
}

export function PlaceRow({ place, showPath }: { place: Place; showPath?: boolean }) {
  const { data } = useApp();
  return (
    <li>
      <Link to={`/place/${place.id}`} className={ROW}>
        <Thumb photo={photosOf(data.photos, "place_id", place.id)[0]} icon="place" />
        <span className="min-w-0">
          <span className="block truncate font-bold">{place.name}</span>
          <span className="block text-sm text-sub">
            {showPath && place.parent_id ? `${placePath(data.places, place.parent_id)}の中・` : ""}
            {countItems(data.places, data.items, place.id)}点
          </span>
        </span>
      </Link>
    </li>
  );
}

const STEP = 60;
/** 数が多いときは分けて表示する。写真の読み込みも表示した分だけになる */
export function ItemList({
  items,
  hidePlace,
  selectable,
  onOpen,
}: {
  items: Item[];
  hidePlace?: boolean;
  /** 選んでまとめて操作できるようにする */
  selectable?: boolean;
  onOpen?: (item: Item) => void;
}) {
  const { backend, run, readOnly } = useApp();
  const [limit, setLimit] = useState(STEP);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [moving, setMoving] = useState(false);
  const chosen = selected ? items.filter((i) => selected.has(i.id)) : [];
  const finish = (ok: boolean) => ok && setSelected(null);

  return (
    <>
      {selectable && !readOnly && items.length > 0 && (
        <div className="mb-1 flex flex-wrap gap-2">
          <button className="btn" onClick={() => setSelected(selected ? null : new Set())}>
            {selected ? "選ぶのをやめる" : "選んでまとめて操作"}
          </button>
          {selected && (
            <button
              className="btn"
              onClick={() => setSelected(chosen.length === items.length ? new Set() : new Set(items.map((i) => i.id)))}
            >
              {chosen.length === items.length ? "すべて外す" : `すべて選ぶ（${items.length}点）`}
            </button>
          )}
        </div>
      )}
      <ul>
        {items.slice(0, limit).map((i) =>
          selected ? (
            <li key={i.id}>
              <label className={ROW}>
                <input
                  type="checkbox"
                  className="size-6 shrink-0 accent-accent"
                  checked={selected.has(i.id)}
                  onChange={() => {
                    const next = new Set(selected);
                    if (!next.delete(i.id)) next.add(i.id);
                    setSelected(next);
                  }}
                />
                <ItemThumb item={i} />
                <ItemText item={i} hidePlace={hidePlace} />
              </label>
            </li>
          ) : (
            <ItemRow key={i.id} item={i} hidePlace={hidePlace} onOpen={onOpen && (() => onOpen(i))} />
          ),
        )}
      </ul>
      {items.length > limit && (
        <button className="btn mt-4 w-full" onClick={() => setLimit(limit + STEP)}>
          もっと見る（残り{items.length - limit}点）
        </button>
      )}
      {chosen.length > 0 && (
        <div
          role="group"
          aria-label="選んだ物の操作"
          className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] mt-3 rounded-xl border border-line bg-page p-3 shadow-lg md:bottom-4"
        >
          <p className="mb-2 text-sm font-bold">{chosen.length}点を選んでいます</p>
          <div className="grid grid-cols-3 gap-2">
            <button className="btn px-1" onClick={() => setMoving(true)}>
              移動
            </button>
            <button
              className="btn px-1"
              onClick={() => void run(() => confirmItems(backend, chosen), `${chosen.length}点を確認済みにしました`).then(finish)}
            >
              確認した
            </button>
            <button
              className="btn btn-danger px-1"
              onClick={() => {
                const ids = chosen.map((i) => i.id);
                void run(async () => {
                  await trash(backend, "items", ids);
                  return () => backend.update("items", ids, { deleted_at: null });
                }, `${ids.length}点をゴミ箱に入れました`).then(finish);
              }}
            >
              消す
            </button>
          </div>
        </div>
      )}
      {moving && (
        <PlacePicker
          title={`${chosen.length}点の移動先を選ぶ`}
          initial={chosen[0]?.place_id ?? null}
          action="に移動する"
          onClose={() => setMoving(false)}
          onPick={(to) => {
            setMoving(false);
            void run(() => moveItems(backend, chosen, to), `${chosen.length}点を移動しました`).then(finish);
          }}
        />
      )}
    </>
  );
}

/** 開いている間だけ描画する。Esc キーと背景のタップで閉じる */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="mx-auto mt-auto mb-0 max-h-[88dvh] w-full max-w-lg rounded-t-2xl bg-page text-ink md:my-auto md:rounded-2xl"
    >
      <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button aria-label="閉じる" className="grid size-11 place-items-center" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Breadcrumbs({ id }: { id: string | null }) {
  const { data } = useApp();
  return (
    <nav aria-label="場所の階層" className="mb-1 flex flex-wrap items-center gap-x-2 text-sm">
      <Link to="/map" className="py-2 text-accent underline">
        家
      </Link>
      {placeChain(data.places, id).map((p) => (
        <span key={p.id}>
          ＞{" "}
          <Link to={`/place/${p.id}`} className="py-2 text-accent underline">
            {p.name}
          </Link>
        </span>
      ))}
    </nav>
  );
}

/** 階層をたどって場所を選ぶ。その場で新しい場所も作れる */
export function PlacePicker({
  title = "場所を選ぶ",
  initial,
  exclude,
  rootLabel = "場所を決めない",
  action = "にする",
  onPick,
  onClose,
}: {
  title?: string;
  initial: string | null;
  /** 選べない場所（移動中の場所と、その中） */
  exclude?: Set<string>;
  rootLabel?: string;
  action?: string;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const { data } = useApp();
  const places = data.places.filter((p) => !exclude?.has(p.id));
  const [at, setAt] = useState<string | null>(places.some((p) => p.id === initial) ? initial : null);
  const here = placeChain(places, at);
  const children = childPlaces(places, at);
  const current = here.at(-1);
  return (
    <Sheet title={title} onClose={onClose}>
      <p className="rounded-xl bg-tint p-3 font-bold">{current ? placePath(places, at) : "家（部屋を選んでください）"}</p>
      <ul className="my-3 max-h-[36dvh] overflow-y-auto">
        {current && (
          <li>
            <button className="min-h-12 w-full border-b border-line text-left text-accent" onClick={() => setAt(current.parent_id)}>
              ← 1つ上に戻る
            </button>
          </li>
        )}
        {children.map((p) => (
          <li key={p.id}>
            <button className="flex min-h-12 w-full items-center justify-between border-b border-line text-left" onClick={() => setAt(p.id)}>
              {p.name}
              <span aria-hidden="true" className="text-sub">
                ＞
              </span>
            </button>
          </li>
        ))}
      </ul>
      <AddPlace key={at} parentId={at} suggest={!children.length} onAdded={setAt} />
      <button className="btn btn-main mt-4 w-full" onClick={() => onPick(at)}>
        {current ? `「${current.name}」${action}` : rootLabel}
      </button>
    </Sheet>
  );
}

const ROOMS = ["リビング", "キッチン", "洗面所", "寝室", "玄関", "子ども部屋", "押し入れ", "車"];
const STORAGE = ["引き出し", "棚", "上段", "下段", "箱", "クローゼット"];

export function AddPlace({
  parentId,
  suggest,
  onAdded,
}: {
  parentId: string | null;
  /** よくある名前の候補を出す */
  suggest?: boolean;
  onAdded?: (id: string) => void;
}) {
  const { backend, data, run, readOnly } = useApp();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const siblings = childPlaces(data.places, parentId);

  async function add(value: string) {
    const trimmed = value.trim();
    if (!trimmed || busy) return;
    const same = siblings.find((p) => p.name === trimmed);
    if (same && onAdded) return onAdded(same.id);
    setBusy(true);
    const place = newPlace(trimmed, parentId, (siblings.at(-1)?.sort_order ?? 0) + 1);
    const ok = await run(() => backend.insert("places", [place]), `「${trimmed}」を追加しました`);
    setBusy(false);
    if (!ok) return;
    setName("");
    onAdded?.(place.id);
  }

  if (readOnly) return null;
  const names = (parentId ? STORAGE : ROOMS).filter((n) => !siblings.some((p) => p.name === n));
  return (
    <div>
      {suggest && (
        <div className="mb-3 flex flex-wrap gap-2">
          {names.map((n) => (
            <button key={n} type="button" className="chip" disabled={busy} onClick={() => void add(n)}>
              ＋ {n}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add(name);
        }}
      >
        <input
          className="input"
          aria-label={parentId ? "新しい場所の名前" : "新しい部屋の名前"}
          placeholder={parentId ? "新しい場所（例：テレビ台）" : "新しい部屋（例：書斎）"}
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn shrink-0" disabled={busy || !name.trim()}>
          追加
        </button>
      </form>
    </div>
  );
}
