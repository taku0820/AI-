import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Item, Photo, Place, Snapshot } from "./types";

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
  files: { key: string; value: StoredFile; indexes: { fullAt: number } };
  meta: { key: string; value: { userId: string; savedAt: number; snapshot: Snapshot } };
}
export type Db = IDBPDatabase<Schema>;

export const openDb = (name: string): Promise<Db> =>
  openDB<Schema>(name, 1, {
    upgrade(db) {
      db.createObjectStore("places", { keyPath: "id" });
      db.createObjectStore("items", { keyPath: "id" });
      db.createObjectStore("photos", { keyPath: "id" });
      db.createObjectStore("files", { keyPath: "path" }).createIndex("fullAt", "fullAt");
      db.createObjectStore("meta");
    },
  });

export async function writeFile(db: Db, path: string, blob: Blob) {
  const data = await blob.arrayBuffer();
  await db.put("files", { path, data, type: blob.type, ...(path.endsWith("/full") && { fullAt: Date.now() }) });
}

export async function readFile(db: Db, path: string): Promise<Blob | null> {
  const file = await db.get("files", path);
  return file ? new Blob([file.data], { type: file.type }) : null;
}
