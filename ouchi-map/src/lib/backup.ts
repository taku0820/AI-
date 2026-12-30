import { strFromU8, strToU8, unzipSync, Zip, ZipPassThrough } from "fflate";
import { photoPaths, visible } from "./actions";
import type { Backend } from "./backend";
import { LIMIT_BYTES } from "./capacity";
import { placePath } from "./tree";
import type { Item, Marker, Photo, Place, Snapshot } from "./types";
import { uuid } from "./util";

const APP = "ouchi-map";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_FILE = 1_048_576;
const MAX_TEXT = 50_000_000;
const EXTENSIONS: Record<string, string> = { "image/webp": "webp", "image/jpeg": "jpg" };

export type Backup = {
  places: Place[];
  items: Item[];
  photos: { row: Photo; full: Blob; thumb: Blob }[];
  markers: Marker[];
  exportedAt: string;
};

const dataJson = (places: Place[], items: Item[], photos: unknown[], markers: Marker[]) =>
  JSON.stringify({ app: APP, version: 2, exported_at: new Date().toISOString(), places, items, photos, markers });

/** ゴミ箱を除く文字だけのデータ。写真の中の印は、写真がないと使えないので含めない */
export function exportJson(snapshot: Snapshot): Blob {
  const { places, items } = visible(snapshot);
  return new Blob([dataJson(places, items, [], [])], { type: "application/json" });
}

/** 表計算ソフトで見るための一覧。復元には使えない */
export function exportCsv(snapshot: Snapshot): Blob {
  const { places, items } = visible(snapshot);
  const cell = (value: string) => {
    // 「=」などで始まる文字を、数式として実行させない
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const day = (iso: string) => new Date(iso).toLocaleDateString("sv-SE");
  const rows = [
    ["名前", "場所", "メモ", "タグ", "別の呼び名", "お気に入り", "最終確認日", "登録日"],
    ...items.map((i) => [
      i.name,
      i.place_id ? placePath(places, i.place_id) : "",
      i.note,
      i.tags.join("、"),
      i.aliases.join("、"),
      i.is_favorite ? "○" : "",
      day(i.checked_at),
      day(i.created_at),
    ]),
  ];
  // Excel が文字化けしないよう、先頭に BOM を付ける
  return new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"], { type: "text/csv" });
}

/** 写真も含めたZIP。1枚ずつ足していき、全部を一度にメモリに広げない */
export async function exportZip(
  backend: Backend,
  snapshot: Snapshot,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<Blob> {
  const { places, items, photos, markers } = visible(snapshot);
  // 持ち主がゴミ箱にある写真は、復元先で宙に浮くので含めない
  const owners = new Set([...places, ...items].map((r) => r.id));
  const targets = photos.filter((p) => {
    const owner = p.item_id ?? p.place_id;
    return !owner || owners.has(owner);
  });
  const parts: Blob[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else parts.push(new Blob([chunk as BlobPart]));
  });
  // 写真はすでに圧縮済みなので、そのまま入れる
  const add = (name: string, bytes: Uint8Array) => {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(bytes, true);
  };
  const rows: unknown[] = [];
  for (const [i, photo] of targets.entries()) {
    const [full, thumb] = await Promise.all([backend.files.get(photo.path), backend.files.get(photo.thumb_path)]);
    const names = {
      full: `photos/${photo.id}-full.${EXTENSIONS[full.type] ?? "jpg"}`,
      thumb: `photos/${photo.id}-thumb.${EXTENSIONS[thumb.type] ?? "jpg"}`,
    };
    add(names.full, new Uint8Array(await full.arrayBuffer()));
    add(names.thumb, new Uint8Array(await thumb.arrayBuffer()));
    rows.push({ ...photo, ...names });
    onProgress(i + 1, targets.length);
  }
  const ids = new Set(targets.map((p) => p.id));
  add("data.json", strToU8(dataJson(places, items, rows, markers.filter((m) => ids.has(m.photo_id)))));
  add("items.csv", new Uint8Array(await exportCsv(snapshot).arrayBuffer()));
  zip.end();
  if (failure) throw failure;
  return new Blob(parts, { type: "application/zip" });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function broken(): never {
  throw new Error("バックアップの中身が壊れているため、復元できません。何も変更していません");
}

/** 写真の実体が、本当に WebP か JPEG かを先頭の文字で確かめる */
function imageBlob(bytes: Uint8Array | undefined): Blob {
  if (!bytes || bytes.length > MAX_FILE) return broken();
  const head = strFromU8(bytes.subarray(0, 12), true);
  const type = head.startsWith("RIFF") && head.endsWith("WEBP") ? "image/webp" : head.startsWith("\xff\xd8\xff") ? "image/jpeg" : null;
  return type ? new Blob([bytes as BlobPart], { type }) : broken();
}

/** Phase 1 のバックアップ（JSONの中に写真を文字で入れた形） */
function fromDataUrl(value: string): Uint8Array {
  const match = /^data:image\/(?:webp|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  return match ? Uint8Array.from(atob(match[1]!), (c) => c.charCodeAt(0)) : broken();
}

/** ファイルの中身を1つずつ確かめる。おかしな点があれば、何も書き込まずに止める */
export async function parseBackup(file: Blob): Promise<Backup> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return parseData(new TextDecoder().decode(bytes), {});
  let files: Record<string, Uint8Array>;
  try {
    // 必要なファイルだけを、決めた大きさまで取り出す
    files = unzipSync(bytes, {
      filter: (f) =>
        f.name === "data.json" ? f.originalSize <= MAX_TEXT : /^photos\/[\w-]+\.(webp|jpg)$/.test(f.name) && f.originalSize <= MAX_FILE,
    });
  } catch {
    throw new Error("ZIPファイルとして読み込めませんでした");
  }
  if (!files["data.json"]) throw new Error("おうちMAPのバックアップではありません");
  return parseData(new TextDecoder().decode(files["data.json"]), files);
}

function parseData(json: string, files: Record<string, Uint8Array>): Backup {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("バックアップのファイルとして読み込めませんでした");
  }
  if (!isRecord(data) || data.app !== APP) throw new Error("おうちMAPのバックアップではありません");
  if (data.version !== 1 && data.version !== 2) throw new Error("新しい版のバックアップです。アプリを更新してから試してください");
  const v1 = data.version === 1;

  const rows = (v: unknown) => (Array.isArray(v) && v.every(isRecord) ? v : broken());
  const id = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : broken());
  const ref = (v: unknown) => (v === null ? null : id(v));
  const text = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : broken());
  const date = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : broken());
  const words = (v: unknown) =>
    Array.isArray(v) && v.length <= 20 && v.every((w) => typeof w === "string") && v.join("").length <= 1000 ? (v as string[]) : broken();
  const ratio = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 1 ? v : broken());

  const places = rows(data.places).map((r): Place => ({
    id: id(r.id),
    parent_id: ref(r.parent_id),
    name: text(r.name, 50) || broken(),
    sort_order: Number.isInteger(r.sort_order) ? (r.sort_order as number) : 0,
    qr_token: v1 ? uuid() : id(r.qr_token),
    created_at: date(r.created_at),
    deleted_at: null,
  }));
  const items = rows(data.items).map((r): Item => ({
    id: id(r.id),
    place_id: ref(r.place_id),
    name: text(r.name, 100),
    note: text(r.note, 2000),
    is_favorite: r.is_favorite === true,
    aliases: v1 ? [] : words(r.aliases),
    tags: v1 ? [] : words(r.tags),
    checked_at: date(v1 ? r.created_at : r.checked_at),
    created_at: date(r.created_at),
    deleted_at: null,
  }));
  const photos = rows(data.photos).map((r) => {
    const read = (v: unknown) => (typeof v !== "string" ? broken() : imageBlob(v1 ? fromDataUrl(v) : files[v]));
    const full = read(r.full);
    const thumb = read(r.thumb);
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
  const markers = rows(v1 ? [] : data.markers).map((r): Marker => ({
    id: id(r.id),
    photo_id: id(r.photo_id),
    item_id: id(r.item_id),
    x: ratio(r.x),
    y: ratio(r.y),
    created_at: date(r.created_at),
  }));

  const unique = (values: string[]) => new Set(values).size === values.length || broken();
  unique([...places, ...items].map((r) => r.id));
  unique(places.map((p) => p.qr_token));
  unique(photos.map((p) => p.row.id));
  unique(markers.map((m) => m.id));
  unique(markers.map((m) => m.photo_id + m.item_id));
  const placeIds = new Set(places.map((p) => p.id));
  const itemIds = new Set(items.map((i) => i.id));
  const photoIds = new Set(photos.map((p) => p.row.id));
  const known = (ids: Set<string>, value: string | null) => value === null || ids.has(value) || broken();
  for (const p of places) known(placeIds, p.parent_id);
  for (const i of items) known(placeIds, i.place_id);
  for (const { row } of photos) {
    known(placeIds, row.place_id);
    known(itemIds, row.item_id);
    if (row.place_id && row.item_id) broken();
  }
  for (const m of markers) {
    known(photoIds, m.photo_id);
    known(itemIds, m.item_id);
  }
  return { places: parentsFirst(places), items, photos, markers, exportedAt: date(data.exported_at) };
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
  const tokens = new Set(current.places.map((p) => p.qr_token));
  const places = missing(backup.places, current.places).map((p) => (tokens.has(p.qr_token) ? { ...p, qr_token: uuid() } : p));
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
  // 前回の復元が途中で止まっていても続きから足せるよう、写真とは別に、足りない印を調べる
  const pairs = new Set(current.markers.map((m) => m.photo_id + m.item_id));
  const markers = missing(backup.markers, current.markers).filter((m) => !pairs.has(m.photo_id + m.item_id));
  if (markers.length) await backend.insert("markers", markers);
  return { places: places.length, items: items.length, photos: photos.length };
}
