import type { Backend } from "./backend";
import { capacity } from "./capacity";
import type { Prepared } from "./image";
import type { Item, Marker, Photo, Place, Snapshot, Table } from "./types";
import { uuid } from "./util";

/** 画面に出すデータ。ゴミ箱の物を除き、消えた場所を指しているものは「場所なし」にする */
export function visible(s: Snapshot): Snapshot {
  const places = s.places.filter((p) => !p.deleted_at);
  const placeIds = new Set(places.map((p) => p.id));
  const known = (id: string | null) => (id && placeIds.has(id) ? id : null);
  const items = s.items.filter((i) => !i.deleted_at).map((i) => ({ ...i, place_id: known(i.place_id) }));
  const photos = s.photos.filter((p) => !p.deleted_at);
  const itemPlace = new Map(items.map((i) => [i.id, i.place_id]));
  const photoPlace = new Map(photos.map((p) => [p.id, p.place_id]));
  return {
    ...s,
    places: places.map((p) => ({ ...p, parent_id: known(p.parent_id) })),
    items,
    photos,
    // 別の場所へ移した物の印は隠す。元の場所に戻せば、また出る
    markers: s.markers.filter((m) => itemPlace.get(m.item_id) && itemPlace.get(m.item_id) === photoPlace.get(m.photo_id)),
  };
}

export const photosOf = (photos: Photo[], key: "place_id" | "item_id", id: string) =>
  photos
    .filter((p) => p[key] === id)
    .sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || b.created_at.localeCompare(a.created_at));

/** 持ち物の写真がなければ、入っている場所の写真で代用する */
export const itemCover = (photos: Photo[], item: Item): Photo | undefined =>
  photosOf(photos, "item_id", item.id)[0] ?? (item.place_id ? photosOf(photos, "place_id", item.place_id)[0] : undefined);

/** 収納の写真の中で、その物に付けた印。代表の写真を優先する */
export function itemMarker(s: Snapshot, item: Item): { photo: Photo; marker: Marker } | undefined {
  if (!item.place_id) return undefined;
  for (const photo of photosOf(s.photos, "place_id", item.place_id)) {
    const marker = s.markers.find((m) => m.photo_id === photo.id && m.item_id === item.id);
    if (marker) return { photo, marker };
  }
  return undefined;
}

/** どこにも付けていない写真 */
export const inboxPhotos = (s: Snapshot) =>
  s.photos.filter((p) => !p.place_id && !p.item_id).sort((a, b) => a.created_at.localeCompare(b.created_at));

const now = () => new Date().toISOString();

export const newPlace = (name: string, parentId: string | null, order = 0): Place => ({
  id: uuid(),
  parent_id: parentId,
  name: name.trim(),
  sort_order: order,
  qr_token: uuid(),
  created_at: now(),
  deleted_at: null,
});

export const newItem = (name: string, placeId: string | null, note = ""): Item => ({
  id: uuid(),
  place_id: placeId,
  name: name.trim(),
  note: note.trim(),
  is_favorite: false,
  aliases: [],
  tags: [],
  checked_at: now(),
  created_at: now(),
  deleted_at: null,
});

export const photoPaths = (householdId: string, id: string) => ({
  path: `${householdId}/${id}/full`,
  thumb_path: `${householdId}/${id}/thumb`,
});

/** どちらもなければ「未整理ボックス」に入る */
export type Owner = { place_id?: string; item_id?: string };

/** 写真を送ってから、持ち物と写真を記録する。途中で失敗したら送った分を片付ける */
export async function register(
  backend: Backend,
  snapshot: Snapshot,
  { items = [], photo }: { items?: Item[]; photo?: { image: Prepared; owner: Owner } },
): Promise<Photo | null> {
  if (photo && capacity(snapshot.photos).level === "stop")
    throw new Error("写真の容量が上限に近いため保存できません。設定のゴミ箱を空にするか、不要な写真を消してください");
  const row: Photo | null = photo
    ? {
        id: uuid(),
        place_id: null,
        item_id: null,
        path: "",
        thumb_path: "",
        bytes: photo.image.full.size + photo.image.thumb.size,
        content_hash: photo.image.hash,
        is_cover: false,
        created_at: now(),
        deleted_at: null,
        ...photo.owner,
      }
    : null;
  if (row) Object.assign(row, photoPaths(snapshot.householdId, row.id));
  let itemsSaved = false;
  try {
    if (row && photo) {
      await backend.files.put(row.path, photo.image.full);
      await backend.files.put(row.thumb_path, photo.image.thumb);
    }
    if (items.length) {
      await backend.insert("items", items);
      itemsSaved = true;
    }
    if (row) await backend.insert("photos", [row]);
    return row;
  } catch (e) {
    if (itemsSaved) await backend.remove("items", items.map((i) => i.id)).catch(() => {});
    if (row) await backend.files.remove([row.path, row.thumb_path]).catch(() => {});
    throw e;
  }
}

export const trash = (backend: Backend, table: Table, ids: string[]) => backend.update(table, ids, { deleted_at: now() });

export async function restore(backend: Backend, snapshot: Snapshot, table: Table, id: string) {
  // 元の場所がもうなければ「場所なし」で戻す
  const alive = new Set(visible(snapshot).places.map((p) => p.id));
  if (table === "items") {
    const item = snapshot.items.find((i) => i.id === id)!;
    const place_id = item.place_id && alive.has(item.place_id) ? item.place_id : null;
    return backend.update("items", [id], { deleted_at: null, place_id });
  }
  if (table === "places") {
    const place = snapshot.places.find((p) => p.id === id)!;
    const parent_id = place.parent_id && alive.has(place.parent_id) ? place.parent_id : null;
    return backend.update("places", [id], { deleted_at: null, parent_id });
  }
  return backend.update(table, [id], { deleted_at: null });
}

/** まとめて移動する。戻り値は、それぞれを元の場所へ戻す処理 */
export async function moveItems(backend: Backend, items: Item[], to: string | null) {
  const moving = items.filter((i) => i.place_id !== to);
  if (!moving.length) return;
  await backend.update("items", moving.map((i) => i.id), { place_id: to, checked_at: now() });
  return async () => {
    // 元の場所と確認日が同じ物は、1回の通信でまとめて戻す
    const groups = new Map<string, Item[]>();
    for (const i of moving) {
      const key = `${i.place_id}|${i.checked_at}`;
      groups.set(key, [...(groups.get(key) ?? []), i]);
    }
    await Promise.all(
      [...groups.values()].map((g) =>
        backend.update("items", g.map((i) => i.id), { place_id: g[0]!.place_id, checked_at: g[0]!.checked_at }),
      ),
    );
  };
}

export const confirmItems = (backend: Backend, items: Item[]) =>
  backend.update("items", items.map((i) => i.id), { checked_at: now() });

/** 未整理の写真を、持ち物か場所に付ける */
export async function fileInboxPhoto(backend: Backend, photoId: string, items: Item[], owner: Owner) {
  if (items.length) await backend.insert("items", items);
  try {
    await backend.update("photos", [photoId], owner);
  } catch (e) {
    if (items.length) await backend.remove("items", items.map((i) => i.id)).catch(() => {});
    throw e;
  }
}

/** 写真に印を付ける。名前だけなら、その場所の持ち物として新しく登録する */
export async function addMarker(
  backend: Backend,
  photo: Photo,
  at: { x: number; y: number },
  target: { item: Item } | { name: string },
) {
  const item = "item" in target ? target.item : newItem(target.name, photo.place_id);
  const isNew = !("item" in target);
  if (isNew) await backend.insert("items", [item]);
  try {
    await backend.insert("markers", [{ id: uuid(), photo_id: photo.id, item_id: item.id, ...at, created_at: now() }]);
  } catch (e) {
    // 印だけ失敗したとき、押し直して同じ物が二重にできないようにする
    if (isNew) await backend.remove("items", [item.id]).catch(() => {});
    throw e;
  }
}

/** 場所の中身を別の場所へ移してから、場所をゴミ箱に入れる。戻り値は取り消し用の処理 */
export async function trashPlace(backend: Backend, shown: Snapshot, id: string, moveTo: string | null) {
  const items = shown.items.filter((i) => i.place_id === id).map((i) => i.id);
  const children = shown.places.filter((p) => p.parent_id === id).map((p) => p.id);
  if (items.length) await backend.update("items", items, { place_id: moveTo });
  if (children.length) await backend.update("places", children, { parent_id: moveTo });
  await trash(backend, "places", [id]);
  return async () => {
    await backend.update("places", [id], { deleted_at: null });
    if (items.length) await backend.update("items", items, { place_id: id });
    if (children.length) await backend.update("places", children, { parent_id: id });
  };
}

/** 完全に消す。写真の実体を先に消し、成功してから記録を消す */
export async function purge(backend: Backend, snapshot: Snapshot, table: Table, id: string) {
  const photos = snapshot.photos.filter((p) =>
    table === "photos" ? p.id === id : table === "items" ? p.item_id === id : p.place_id === id,
  );
  const photoIds = new Set(photos.map((p) => p.id));
  const markers = snapshot.markers.filter((m) => photoIds.has(m.photo_id) || (table === "items" && m.item_id === id));
  if (markers.length) await backend.remove("markers", markers.map((m) => m.id));
  if (photos.length) {
    await backend.files.remove(photos.flatMap((p) => [p.path, p.thumb_path]));
    await backend.remove("photos", photos.map((p) => p.id));
  }
  if (table !== "photos") await backend.remove(table, [id]);
}

export type TrashEntry = { table: Table; id: string; label: string; deletedAt: string };

export function trashEntries(s: Snapshot): TrashEntry[] {
  const entries: TrashEntry[] = [];
  const gone = new Set<string>();
  for (const p of s.places)
    if (p.deleted_at) {
      gone.add(p.id);
      entries.push({ table: "places", id: p.id, label: `場所：${p.name}`, deletedAt: p.deleted_at });
    }
  for (const i of s.items)
    if (i.deleted_at) {
      gone.add(i.id);
      entries.push({ table: "items", id: i.id, label: i.name || "名前なし", deletedAt: i.deleted_at });
    }
  // 持ち主ごとゴミ箱にある写真は、持ち主と一緒に扱う
  for (const p of s.photos)
    if (p.deleted_at && !gone.has(p.item_id ?? p.place_id ?? "")) {
      const owner = s.items.find((i) => i.id === p.item_id)?.name || s.places.find((x) => x.id === p.place_id)?.name;
      entries.push({ table: "photos", id: p.id, label: `写真：${owner || (p.item_id ? "名前なし" : "未整理")}`, deletedAt: p.deleted_at });
    }
  return entries.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}
