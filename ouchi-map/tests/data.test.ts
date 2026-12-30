import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { openDB } from "idb";
import {
  addMarker, fileInboxPhoto, inboxPhotos, itemMarker, moveItems, newItem, newPlace, purge, register, restore, trash, trashEntries, trashPlace, visible,
} from "../src/lib/actions";
import { createLocalBackend, type Backend } from "../src/lib/backend";
import { exportCsv, exportJson, exportZip, parseBackup, restoreBackup } from "../src/lib/backup";
import { openDb } from "../src/lib/idb";
import { uuid } from "../src/lib/util";

/** 先頭だけ本物と同じ形の WebP */
const WEBP = "RIFF0000WEBP";
const image = (text = "写真") => ({
  full: new Blob([WEBP, text], { type: "image/webp" }),
  thumb: new Blob([WEBP, "小"], { type: "image/webp" }),
  hash: null,
});
const fresh = async () => createLocalBackend(await openDb(uuid()));
let b: Backend;
beforeEach(async () => void (b = await fresh()));

const room = newPlace("リビング", null);
const shelf = newPlace("棚", room.id);
const box = newPlace("箱", shelf.id);
const pen = newItem("ペン", shelf.id);

async function seed() {
  await b.insert("places", [room, shelf, box]);
  await register(b, await b.load(), { items: [pen], photo: { image: image(), owner: { item_id: pen.id } } });
}

describe("登録", () => {
  it("途中で失敗したら、持ち物も写真のファイルも残さない", async () => {
    const broken: Backend = {
      ...b,
      insert: (table, rows) => (table === "photos" ? Promise.reject(new Error("失敗")) : b.insert(table, rows)),
    };
    const item = newItem("", null);
    await expect(
      register(broken, await b.load(), { items: [item], photo: { image: image(), owner: { item_id: item.id } } }),
    ).rejects.toThrow("失敗");
    expect((await b.load()).items).toEqual([]);
    expect(await b.files.findOrphans("local", new Set())).toEqual([]);
  });
  it("容量が上限に近いときは写真だけ止め、文字は登録できる", async () => {
    await seed();
    const full = await b.load();
    full.photos[0]!.bytes = 960_000_000;
    await expect(register(b, full, { photo: { image: image(), owner: { place_id: room.id } } })).rejects.toThrow("上限");
    await register(b, full, { items: [newItem("のり", null)] });
    expect((await b.load()).items).toHaveLength(2);
  });
});

describe("ゴミ箱", () => {
  it("場所を消すと中身が移り、取り消すと元に戻る", async () => {
    await seed();
    const undo = await trashPlace(b, visible(await b.load()), shelf.id, room.id);
    let v = visible(await b.load());
    expect(v.items[0]!.place_id).toBe(room.id);
    expect(v.places.find((p) => p.id === box.id)!.parent_id).toBe(room.id);
    expect(v.places.map((p) => p.id)).not.toContain(shelf.id);
    await undo();
    v = visible(await b.load());
    expect(v.items[0]!.place_id).toBe(shelf.id);
    expect(v.places.find((p) => p.id === box.id)!.parent_id).toBe(shelf.id);
  });
  it("元の場所がなくなった物は「場所なし」で戻る", async () => {
    await seed();
    await trash(b, "items", [pen.id]);
    await trash(b, "places", [shelf.id]);
    await restore(b, await b.load(), "items", pen.id);
    expect((await b.load()).items[0]).toMatchObject({ deleted_at: null, place_id: null });
  });
  it("ほかの端末で場所が消えても、中の場所と物は見える", async () => {
    await seed();
    await trash(b, "places", [shelf.id]);
    const v = visible(await b.load());
    expect(v.places.find((p) => p.id === box.id)!.parent_id).toBeNull();
    expect(v.items[0]!.place_id).toBeNull();
  });
  it("完全に消すと、写真のファイルも消える", async () => {
    await seed();
    await trash(b, "items", [pen.id]);
    const s = await b.load();
    expect(trashEntries(s)).toHaveLength(1);
    await purge(b, s, "items", pen.id);
    const after = await b.load();
    expect([after.items, after.photos]).toEqual([[], []]);
    expect(await b.files.findOrphans("local", new Set())).toEqual([]);
  });
});

describe("まとめて移動", () => {
  it("取り消すと、それぞれ元の場所と確認日に戻る", async () => {
    await b.insert("places", [room, shelf, box]);
    const items = [newItem("a", room.id), newItem("b", shelf.id), newItem("c", null), newItem("d", box.id)];
    items[0]!.checked_at = "2026-01-01T00:00:00.000Z";
    await b.insert("items", items);
    const undo = await moveItems(b, items, box.id);
    expect((await b.load()).items.map((i) => i.place_id)).toEqual(Array(4).fill(box.id));
    await undo!();
    const after = new Map((await b.load()).items.map((i) => [i.id, i]));
    expect(items.map((i) => after.get(i.id))).toEqual(items);
  });
});

describe("印", () => {
  async function marked() {
    await b.insert("places", [room, shelf]);
    const photo = (await register(b, await b.load(), { photo: { image: image(), owner: { place_id: shelf.id } } }))!;
    await addMarker(b, photo, { x: 0.25, y: 0.75 }, { name: "のり" });
    return { photo, item: (await b.load()).items[0]! };
  }
  it("名前を付けると、その場所の持ち物として登録される", async () => {
    const { photo, item } = await marked();
    expect(item).toMatchObject({ name: "のり", place_id: shelf.id });
    expect(itemMarker(visible(await b.load()), item)).toMatchObject({ photo: { id: photo.id }, marker: { x: 0.25, y: 0.75 } });
  });
  it("別の場所へ移すと隠れ、戻すとまた出る", async () => {
    const { item } = await marked();
    const undo = await moveItems(b, [item], room.id);
    expect(visible(await b.load()).markers).toEqual([]);
    await undo!();
    expect(visible(await b.load()).markers).toHaveLength(1);
  });
  it("写真か物を完全に消すと、印も消える", async () => {
    const { photo, item } = await marked();
    await purge(b, await b.load(), "photos", photo.id);
    const s = await b.load();
    expect([s.markers, s.photos, s.items]).toEqual([[], [], [item]]);
  });
});

describe("未整理ボックス", () => {
  it("写真だけを入れておき、あとから持ち物にできる", async () => {
    const photo = (await register(b, await b.load(), { photo: { image: image(), owner: {} } }))!;
    expect(inboxPhotos(visible(await b.load()))).toHaveLength(1);
    const item = newItem("", null);
    await fileInboxPhoto(b, photo.id, [item], { item_id: item.id });
    const s = visible(await b.load());
    expect(inboxPhotos(s)).toEqual([]);
    expect(s.photos[0]!.item_id).toBe(item.id);
  });
  it("失敗したら、持ち物だけが残らないようにする", async () => {
    const item = newItem("x", null);
    await expect(fileInboxPhoto(b, uuid(), [item], { item_id: item.id })).rejects.toThrow();
    expect((await b.load()).items).toEqual([]);
  });
});

it("Phase 1 の端末内データに、足りない項目が補われる", async () => {
  const name = uuid();
  const old = await openDB(name, 1, {
    upgrade(db) {
      for (const s of ["places", "items", "photos"]) db.createObjectStore(s, { keyPath: "id" });
      db.createObjectStore("files", { keyPath: "path" }).createIndex("fullAt", "fullAt");
      db.createObjectStore("meta");
    },
  });
  const base = { created_at: "2026-12-30T00:00:00.000Z", deleted_at: null };
  await old.put("places", { id: "p", parent_id: null, name: "リビング", sort_order: 1, ...base });
  await old.put("items", { id: "i", place_id: "p", name: "はさみ", note: "", ...base });
  await old.put("meta", { userId: "u", savedAt: 1, snapshot: { householdId: "h", canWrite: true, places: [], items: [{ id: "i", ...base }], photos: [] } }, "snapshot");
  old.close();
  const db = await openDb(name);
  const s = await createLocalBackend(db).load();
  expect(s.places[0]!.qr_token).toMatch(/^[0-9a-f-]{36}$/);
  expect(s.items[0]).toMatchObject({ name: "はさみ", tags: [], aliases: [], is_favorite: false, checked_at: base.created_at });
  expect((await db.get("meta", "snapshot"))!.snapshot).toMatchObject({ markers: [], items: [{ tags: [] }] });
});

describe("バックアップ", () => {
  const byId = (x: { id: string }, y: { id: string }) => x.id.localeCompare(y.id);
  const json = (value: unknown) => new Blob([JSON.stringify(value)]);

  async function full() {
    await seed();
    await b.update("items", [pen.id], { tags: ["文房具"], aliases: ["筆"], is_favorite: true });
    const photo = (await register(b, await b.load(), { photo: { image: image("棚"), owner: { place_id: shelf.id } } }))!;
    await addMarker(b, photo, { x: 0.1, y: 0.2 }, { item: pen });
    await register(b, await b.load(), { photo: { image: image("未整理"), owner: {} } });
  }

  it("ZIPから別の環境に、写真も印もQRの番号も同じ内容で戻る。2回行っても増えない", async () => {
    await full();
    const before = await b.load();
    const other = await fresh();
    const backup = await parseBackup(await exportZip(b, before, () => {}));
    expect(await restoreBackup(other, await other.load(), backup)).toEqual({ places: 3, items: 1, photos: 3 });
    const s = await other.load();
    for (const t of ["places", "items", "photos", "markers"] as const)
      expect((s[t] as { id: string }[]).toSorted(byId)).toEqual((before[t] as { id: string }[]).toSorted(byId));
    const own = s.photos.find((p) => p.item_id)!;
    const file = await other.files.get(own.path);
    expect([file.type, await file.text()]).toEqual(["image/webp", await (await b.files.get(own.path)).text()]);
    expect(await restoreBackup(other, s, backup)).toEqual({ places: 0, items: 0, photos: 0 });
    expect((await other.load()).markers).toHaveLength(1);
  });
  it("今ある物は上書きしない", async () => {
    await seed();
    const backup = await parseBackup(exportJson(await b.load()));
    await b.update("items", [pen.id], { name: "赤ペン" });
    await restoreBackup(b, await b.load(), backup);
    expect((await b.load()).items.map((i) => i.name)).toEqual(["赤ペン"]);
  });
  it("Phase 1 のJSONバックアップも復元できる", async () => {
    const base = { created_at: "2026-12-30T00:00:00.000Z", deleted_at: null };
    const url = `data:image/webp;base64,${btoa(WEBP)}`;
    const backup = await parseBackup(
      json({
        app: "ouchi-map",
        version: 1,
        exported_at: base.created_at,
        places: [{ id: room.id, parent_id: null, name: "リビング", sort_order: 1, ...base }],
        items: [{ id: pen.id, place_id: room.id, name: "ペン", note: "", ...base }],
        photos: [{ id: shelf.id, place_id: null, item_id: pen.id, content_hash: null, is_cover: false, full: url, thumb: url, ...base }],
      }),
    );
    expect(await restoreBackup(b, await b.load(), backup)).toEqual({ places: 1, items: 1, photos: 1 });
    expect((await b.load()).items[0]).toMatchObject({ tags: [], checked_at: base.created_at });
  });
  it("壊れたファイルや別のアプリのファイルは断る", async () => {
    await full();
    const zip = unzipSync(new Uint8Array(await (await exportZip(b, await b.load())).arrayBuffer()));
    const good = JSON.parse(strFromU8(zip["data.json"]!));
    const bad = (change: (d: typeof good, files: typeof zip) => void) => {
      const data = structuredClone(good);
      const files = { ...zip };
      change(data, files);
      files["data.json"] = strToU8(JSON.stringify(data));
      return parseBackup(new Blob([zipSync(files, { level: 0 }) as BlobPart]));
    };
    await expect(bad(() => {})).resolves.toBeTruthy();
    await expect(parseBackup(new Blob(["こんにちは"]))).rejects.toThrow("読み込めません");
    await expect(parseBackup(new Blob(["PK壊れたzip"]))).rejects.toThrow("ZIP");
    await expect(parseBackup(new Blob([zipSync({ "a.txt": strToU8("x") }) as BlobPart]))).rejects.toThrow("おうちMAPのバックアップではありません");
    await expect(bad((d) => (d.app = "kakeibo"))).rejects.toThrow("おうちMAPのバックアップではありません");
    await expect(bad((d) => (d.version = 3))).rejects.toThrow("新しい版");
    const changes: ((d: typeof good, files: typeof zip) => void)[] = [
      (d) => (d.places.find((p: { id: string }) => p.id === room.id).parent_id = box.id),
      (d) => (d.items[0].place_id = uuid()),
      (d) => (d.items[0].id = "../x"),
      (d) => (d.items[0].tags = "x"),
      (d) => (d.markers[0].x = 1.5),
      (d) => (d.markers[0].photo_id = uuid()),
      (d) => (d.photos[0].full = "photos/ない.webp"),
      (d, files) => (files[d.photos[0].full] = strToU8("<script>alert(1)</script>")),
      (d) => delete d.photos,
    ];
    for (const change of changes) await expect(bad(change)).rejects.toThrow("壊れている");
  });
  it("一覧表では、数式として実行される文字を無害にする", async () => {
    await b.insert("items", [newItem('=HYPERLINK("x")', null)]);
    const text = await exportCsv(await b.load()).text();
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
