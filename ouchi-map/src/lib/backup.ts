import { photoPaths, visible } from "./actions";
import type { Backend } from "./backend";
import { LIMIT_BYTES } from "./capacity";
import type { Item, Photo, Place, Snapshot } from "./types";

const APP = "ouchi-map";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_FILE = 1_048_576;

export type Backup = {
  places: Place[];
  items: Item[];
  photos: { row: Photo; full: Blob; thumb: Blob }[];
  exportedAt: string;
};

async function toDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  // 一度に渡せる数に上限があるため、分けて変換する
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(binary)}`;
}

/** ゴミ箱を除くすべてを1つのJSONにする。1つにつなげた文字列を作らず、メモリを節約する */
export async function exportBackup(
  backend: Backend,
  snapshot: Snapshot,
  withPhotos: boolean,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<Blob> {
  const { places, items, photos } = visible(snapshot);
  const head = JSON.stringify({ app: APP, version: 1, exported_at: new Date().toISOString(), places, items });
  const parts: string[] = [head.slice(0, -1), ',"photos":['];
  // 持ち主がゴミ箱にある写真は、復元先で宙に浮くので含めない
  const owners = new Set([...places, ...items].map((r) => r.id));
  const targets = withPhotos ? photos.filter((p) => owners.has(p.item_id ?? p.place_id ?? "")) : [];
  for (const [i, photo] of targets.entries()) {
    const [full, thumb] = await Promise.all([backend.files.get(photo.path), backend.files.get(photo.thumb_path)]);
    parts.push((i ? "," : "") + JSON.stringify({ ...photo, full: await toDataUrl(full), thumb: await toDataUrl(thumb) }));
    onProgress(i + 1, targets.length);
  }
  parts.push("]}");
  return new Blob(parts, { type: "application/json" });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function broken(): never {
  throw new Error("バックアップの中身が壊れているため、復元できません。何も変更していません");
}

function image(value: unknown): Blob {
  const match = typeof value === "string" ? /^data:(image\/(?:webp|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(value) : null;
  if (!match) return broken();
  const bytes = Uint8Array.from(atob(match[2]!), (c) => c.charCodeAt(0));
  if (bytes.length > MAX_FILE) return broken();
  return new Blob([bytes], { type: match[1]! });
}

/** ファイルの中身を1つずつ確かめる。おかしな点があれば、何も書き込まずに止める */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("JSONファイルとして読み込めませんでした");
  }
  if (!isRecord(data) || data.app !== APP) throw new Error("おうちMAPのバックアップではありません");
  if (data.version !== 1) throw new Error("新しい版のバックアップです。アプリを更新してから試してください");

  const rows = (v: unknown) => (Array.isArray(v) && v.every(isRecord) ? v : broken());
  const id = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : broken());
  const ref = (v: unknown) => (v === null ? null : id(v));
  const text1 = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : broken());
  const date = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : broken());

  const places = rows(data.places).map((r): Place => ({
    id: id(r.id),
    parent_id: ref(r.parent_id),
    name: text1(r.name, 50) || broken(),
    sort_order: Number.isInteger(r.sort_order) ? (r.sort_order as number) : 0,
    created_at: date(r.created_at),
    deleted_at: null,
  }));
  const items = rows(data.items).map((r): Item => ({
    id: id(r.id),
    place_id: ref(r.place_id),
    name: text1(r.name, 100),
    note: text1(r.note, 2000),
    created_at: date(r.created_at),
    deleted_at: null,
  }));
  const photos = rows(data.photos).map((r) => {
    const full = image(r.full);
    const thumb = image(r.thumb);
    const row: Photo = {
      id: id(r.id),
      place_id: ref(r.place_id),
      item_id: ref(r.item_id),
      path: "",
      thumb_path: "",
      bytes: full.size + thumb.size,
      content_hash: typeof r.content_hash === "string" && /^[0-9a-f]{64}$/.test(r.content_hash) ? r.content_hash : null,
      is_cover: r.is_cover === true,
      created_at: date(r.created_at),
      deleted_at: null,
    };
    return { row, full, thumb };
  });

  const ids = [...places, ...items].map((r) => r.id);
  if (new Set(ids).size !== ids.length) broken();
  const placeIds = new Set(places.map((p) => p.id));
  const itemIds = new Set(items.map((i) => i.id));
  if (places.some((p) => p.parent_id && !placeIds.has(p.parent_id))) broken();
  if (items.some((i) => i.place_id && !placeIds.has(i.place_id))) broken();
  if (new Set(photos.map((p) => p.row.id)).size !== photos.length) broken();
  for (const { row } of photos)
    if (Boolean(row.place_id) === Boolean(row.item_id) || (row.place_id ? !placeIds.has(row.place_id) : !itemIds.has(row.item_id!)))
      broken();
  return { places: parentsFirst(places), items, photos, exportedAt: date(data.exported_at) };
}

function parentsFirst(places: Place[]): Place[] {
  const sorted: Place[] = [];
  const done = new Set<string>();
  let rest = places;
  while (rest.length) {
    const next = rest.filter((p) => !p.parent_id || done.has(p.parent_id));
    if (!next.length) broken(); // 場所が輪になっている
    for (const p of next) done.add(p.id);
    sorted.push(...next);
    rest = rest.filter((p) => !done.has(p.id));
  }
  return sorted;
}

/** 足りない物だけを足す。今ある物（ゴミ箱の物を含む）は変えない。途中で止まっても、もう一度行えば続きから足せる */
export async function restoreBackup(
  backend: Backend,
  current: Snapshot,
  backup: Backup,
  onProgress: (done: number, total: number) => void = () => {},
) {
  const missing = <T extends { id: string }>(rows: T[], existing: { id: string }[]) => {
    const ids = new Set(existing.map((r) => r.id));
    return rows.filter((r) => !ids.has(r.id));
  };
  const places = missing(backup.places, current.places);
  const items = missing(backup.items, current.items);
  const photoIds = new Set(current.photos.map((p) => p.id));
  const photos = backup.photos.filter((p) => !photoIds.has(p.row.id));
  const used = [...current.photos, ...photos.map((p) => p.row)].reduce((sum, p) => sum + p.bytes, 0);
  if (photos.length && used > LIMIT_BYTES * 0.95) throw new Error("写真の容量が足りないため復元できません。何も変更していません");

  if (places.length) await backend.insert("places", places);
  if (items.length) await backend.insert("items", items);
  for (const [i, { row, full, thumb }] of photos.entries()) {
    const paths = photoPaths(current.householdId, row.id);
    await backend.files.put(paths.path, full);
    await backend.files.put(paths.thumb_path, thumb);
    await backend.insert("photos", [{ ...row, ...paths }]);
    onProgress(i + 1, photos.length);
  }
  return { places: places.length, items: items.length, photos: photos.length };
}
