import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Item, Marker, Photo, Place, Snapshot } from "./types";
import { uuid } from "./util";

type StoredFile = {
  path: string;
  /** iPhone では Blob のままだと読めなくなることがあるため、中身だけを保存する */
  data: ArrayBuffer;
  type: string;
  /** 大きい写真だけに付ける。控えを古い順に消すため */
  fullAt?: number;
};

interface Schema extends DBSchema {
  places: { key: string; value: Place };
  items: { key: string; value: Item };
  photos: { key: string; value: Photo };
  markers: { key: string; value: Marker };
  files: { key: string; value: StoredFile; indexes: { fullAt: number } };
  meta: { key: string; value: { userId: string; savedAt: number; snapshot: Snapshot } };
}
export type Db = IDBPDatabase<Schema>;

export function openDb(name: string): Promise<Db> {
  return new Promise((resolve, reject) => {
    openDB<Schema>(name, 2, {
      async upgrade(db, from, _to, tx) {
        if (from < 1) {
          db.createObjectStore("places", { keyPath: "id" });
          db.createObjectStore("items", { keyPath: "id" });
          db.createObjectStore("photos", { keyPath: "id" });
          db.createObjectStore("files", { keyPath: "path" }).createIndex("fullAt", "fullAt");
          db.createObjectStore("meta");
        }
        if (from < 2) {
          db.createObjectStore("markers", { keyPath: "id" });
          // Phase 1 で登録した物に、足りない項目を補う
          for (const place of await tx.objectStore("places").getAll())
            await tx.objectStore("places").put({ ...place, qr_token: place.qr_token ?? uuid() });
          for (const item of await tx.objectStore("items").getAll()) await tx.objectStore("items").put(fillItem(item));
          const kept = await tx.objectStore("meta").get("snapshot");
          if (kept) await tx.objectStore("meta").put({ ...kept, snapshot: fillSnapshot(kept.snapshot) }, "snapshot");
        }
      },
      // 新しい版に切り替わるとき、古い画面が邪魔をしないよう閉じる
      blocking: (_current, _blocked, event) => (event.target as IDBDatabase).close(),
      blocked: () => reject(new Error("おうちMAPを開いているほかのタブを閉じてから、開き直してください")),
    }).then(resolve, reject);
  });
}

const fillItem = (item: Item): Item => ({
  ...item,
  is_favorite: item.is_favorite ?? false,
  aliases: item.aliases ?? [],
  tags: item.tags ?? [],
  checked_at: item.checked_at ?? item.created_at,
});

const fillSnapshot = (s: Snapshot): Snapshot => ({
  ...s,
  places: s.places.map((p) => ({ ...p, qr_token: p.qr_token ?? "" })),
  items: s.items.map(fillItem),
  markers: s.markers ?? [],
});

export async function writeFile(db: Db, path: string, blob: Blob) {
  const data = await blob.arrayBuffer();
  await db.put("files", { path, data, type: blob.type, ...(path.endsWith("/full") && { fullAt: Date.now() }) });
}

export async function readFile(db: Db, path: string): Promise<Blob | null> {
  const file = await db.get("files", path);
  return file ? new Blob([file.data], { type: file.type }) : null;
}
