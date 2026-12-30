import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { newItem, newPlace, purge, register, restore, trash, trashEntries, trashPlace, visible } from "../src/lib/actions";
import { createLocalBackend, type Backend } from "../src/lib/backend";
import { exportBackup, parseBackup, restoreBackup } from "../src/lib/backup";
import { openDb } from "../src/lib/idb";
import { uuid } from "../src/lib/util";

const image = (text = "写真") => ({
  full: new Blob([text], { type: "image/webp" }),
  thumb: new Blob(["小"], { type: "image/webp" }),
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

describe("バックアップ", () => {
  it("別の環境に、写真も含めて同じ内容で戻る。2回行っても増えない", async () => {
    await seed();
    const text = await (await exportBackup(b, await b.load(), true)).text();
    const other = await fresh();
    const backup = parseBackup(text);
    expect(await restoreBackup(other, await other.load(), backup)).toEqual({ places: 3, items: 1, photos: 1 });
    const s = await other.load();
    const byId = (x: { id: string }, y: { id: string }) => x.id.localeCompare(y.id);
    expect(s.places.toSorted(byId)).toEqual([room, shelf, box].toSorted(byId));
    expect(s.items).toEqual([pen]);
    const file = await other.files.get(s.photos[0]!.path);
    expect([file.type, await file.text()]).toEqual(["image/webp", "写真"]);
    expect(await restoreBackup(other, s, backup)).toEqual({ places: 0, items: 0, photos: 0 });
  });
  it("今ある物は上書きしない", async () => {
    await seed();
    const backup = parseBackup(await (await exportBackup(b, await b.load(), false)).text());
    await b.update("items", [pen.id], { name: "赤ペン" });
    await restoreBackup(b, await b.load(), backup);
    expect((await b.load()).items.map((i) => i.name)).toEqual(["赤ペン"]);
  });
  it("壊れたファイルや別のアプリのファイルは断る", async () => {
    await seed();
    const good = JSON.parse(await (await exportBackup(b, await b.load(), true)).text());
    const bad = (change: (d: typeof good) => void) => {
      const copy = structuredClone(good);
      change(copy);
      return () => parseBackup(JSON.stringify(copy));
    };
    expect(() => parseBackup("こんにちは")).toThrow("JSON");
    expect(bad((d) => (d.app = "kakeibo"))).toThrow("おうちMAPのバックアップではありません");
    expect(bad((d) => (d.version = 2))).toThrow("新しい版");
    expect(bad((d) => (d.places[0].parent_id = box.id))).toThrow("壊れている");
    expect(bad((d) => (d.items[0].place_id = uuid()))).toThrow("壊れている");
    expect(bad((d) => (d.items[0].id = "../x"))).toThrow("壊れている");
    expect(bad((d) => (d.photos[0].full = "data:text/html;base64,PGI+"))).toThrow("壊れている");
    expect(bad((d) => delete d.photos)).toThrow("壊れている");
  });
});
