import type { Backend } from "./backend";
import { capacity } from "./capacity";
import type { Prepared } from "./image";
import type { Item, Photo, Place, Snapshot, Table } from "./types";
import { uuid } from "./util";

/** 画面に出すデータ。ゴミ箱の物を除き、消えた場所を指しているものは「場所なし」にする */
export function visible(s: Snapshot): Snapshot {
  const places = s.places.filter((p) => !p.deleted_at);
  const placeIds = new Set(places.map((p) => p.id));
  const known = (id: string | null) => (id && placeIds.has(id) ? id : null);
  return {
    ...s,
    places: places.map((p) => ({ ...p, parent_id: known(p.parent_id) })),
    items: s.items.filter((i) => !i.deleted_at).map((i) => ({ ...i, place_id: known(i.place_id) })),
    photos: s.photos.filter((p) => !p.deleted_at),
  };
}

export const photosOf = (photos: Photo[], key: "place_id" | "item_id", id: string) =>
  photos
    .filter((p) => p[key] === id)
    .sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || b.created_at.localeCompare(a.created_at));

/** 持ち物の写真がなければ、入っている場所の写真で代用する */
export const itemCover = (photos: Photo[], item: Item): Photo | undefined =>
  photosOf(photos, "item_id", item.id)[0] ?? (item.place_id ? photosOf(photos, "place_id", item.place_id)[0] : undefined);

const now = () => new Date().toISOString();

export const newPlace = (name: string, parentId: string | null, order = 0): Place => ({
  id: uuid(),
  parent_id: parentId,
  name: name.trim(),
  sort_order: order,
  created_at: now(),
  deleted_at: null,
});

export const newItem = (name: string, placeId: string | null, note = ""): Item => ({
  id: uuid(),
  place_id: placeId,
  name: name.trim(),
  note: note.trim(),
  created_at: now(),
  deleted_at: null,
});

export const photoPaths = (householdId: string, id: string) => ({
  path: `${householdId}/${id}/full`,
  thumb_path: `${householdId}/${id}/thumb`,
});

type Owner = { place_id: string } | { item_id: string };

/** 写真を送ってから、持ち物と写真を記録する。途中で失敗したら送った分を片付ける */
export async function register(
  backend: Backend,
  snapshot: Snapshot,
  { items = [], photo }: { items?: Item[]; photo?: { image: Prepared; owner: Owner } },
): Promise<void> {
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
      entries.push({ table: "photos", id: p.id, label: `写真：${owner || "名前なし"}`, deletedAt: p.deleted_at });
    }
  return entries.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}
