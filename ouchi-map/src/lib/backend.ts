import type { SupabaseClient } from "@supabase/supabase-js";
import { readFile, writeFile, type Db } from "./idb";
import type { Item, Marker, Photo, Place, Snapshot, Table, Tables } from "./types";

export const OFFLINE_MESSAGE = "通信できないため保存できません。つながってからもう一度試してください";
export class OfflineError extends Error {
  constructor() {
    super(OFFLINE_MESSAGE);
  }
}

/** 写真の置き場。Cloudflare R2 などへ移すときは、これを満たすものを作って差し替える */
export interface PhotoStorage {
  put(path: string, blob: Blob): Promise<void>;
  get(path: string): Promise<Blob>;
  remove(paths: string[]): Promise<void>;
  /** 保存の途中で失敗して、記録のないまま残ったファイルを探す */
  findOrphans(householdId: string, known: Set<string>): Promise<string[]>;
}

export interface Backend {
  files: PhotoStorage;
  load(): Promise<Snapshot>;
  insert<T extends Table>(table: T, rows: Tables[T][]): Promise<void>;
  update<T extends Table>(table: T, ids: string[], patch: Partial<Tables[T]>): Promise<void>;
  remove(table: Table, ids: string[]): Promise<void>;
}

type AnyRow = Place & Item & Photo & Marker;
const MISSING = "ほかの端末で消されたか、変更する権限がありません。画面を開き直してください";

// ===== お試しモード（この端末の中だけ） =====

export function createLocalBackend(db: Db): Backend {
  return {
    files: {
      put: (path, blob) => writeFile(db, path, blob),
      async get(path) {
        const blob = await readFile(db, path);
        if (!blob) throw new Error("写真が見つかりません");
        return blob;
      },
      async remove(paths) {
        const tx = db.transaction("files", "readwrite");
        await Promise.all([...paths.map((p) => tx.store.delete(p)), tx.done]);
      },
      async findOrphans(_householdId, known) {
        return (await db.getAllKeys("files")).filter((path) => !known.has(path));
      },
    },
    async load() {
      const [places, items, photos, markers] = await Promise.all([
        db.getAll("places"),
        db.getAll("items"),
        db.getAll("photos"),
        db.getAll("markers"),
      ]);
      return { householdId: "local", canWrite: true, places, items, photos, markers };
    },
    async insert(table, rows) {
      const tx = db.transaction(table, "readwrite");
      await Promise.all([...rows.map((r) => tx.store.add(r as AnyRow)), tx.done]);
    },
    async update(table, ids, patch) {
      const tx = db.transaction(table, "readwrite");
      for (const id of ids) {
        const row = await tx.store.get(id);
        if (!row) {
          tx.abort();
          await tx.done.catch(() => {});
          throw new Error(MISSING);
        }
        await tx.store.put({ ...row, ...patch } as AnyRow);
      }
      await tx.done;
    },
    async remove(table, ids) {
      const tx = db.transaction(table, "readwrite");
      await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
    },
  };
}

// ===== Supabase =====

const BUCKET = "ouchi-photos";
const PAGE = 1000;
/** 端末に残しておく大きい写真の枚数。縮小版はすべて残す */
const KEEP_FULL = 200;
const COLUMNS = {
  places: "id,parent_id,name,sort_order,qr_token,created_at,deleted_at",
  items: "id,place_id,name,note,is_favorite,aliases,tags,checked_at,created_at,deleted_at",
  photos: "id,place_id,item_id,path,thumb_path,bytes,content_hash,is_cover,created_at,deleted_at",
  markers: "id,photo_id,item_id,x,y,created_at",
} as const;

type ApiError = { message: string; code?: string; name?: string };

function toError(e: ApiError): Error {
  if (!navigator.onLine || /failed to fetch|load failed|networkerror|fetch failed|network request failed/i.test(e.message))
    return new OfflineError();
  if (e.code === "42501" || /row-level security/i.test(e.message)) return new Error("変更する権限がありません");
  if (["42P01", "42703", "PGRST202", "PGRST204", "PGRST205"].includes(e.code ?? "") || /bucket not found/i.test(e.message))
    return new Error("Supabase の準備が終わっていません。supabase/migrations のSQLを、番号の順にすべて実行してください");
  // P0001 は、SQL の中で用意した日本語の説明
  return new Error(e.code === "P0001" ? e.message : `保存先でエラーが起きました：${e.message}`);
}

const chunk = <T>(rows: T[], size: number) =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));

export function createCloudBackend(client: SupabaseClient, cache: Db): Backend {
  let householdId = "";

  async function all<T extends Table>(table: T): Promise<Tables[T][]> {
    const rows: Tables[T][] = [];
    for (;;) {
      const { data, error } = await client
        .from(table)
        .select(COLUMNS[table])
        .eq("household_id", householdId)
        .order("id")
        .range(rows.length, rows.length + PAGE - 1);
      if (error) throw toError(error);
      rows.push(...(data as unknown as Tables[T][]));
      if (data.length < PAGE) return rows;
    }
  }

  async function keep(path: string, blob: Blob) {
    await writeFile(cache, path, blob);
    const full = await cache.getAllKeysFromIndex("files", "fullAt");
    for (const old of full.slice(0, Math.max(0, full.length - KEEP_FULL))) await cache.delete("files", old);
  }

  return {
    files: {
      async put(path, blob) {
        const { error } = await client.storage
          .from(BUCKET)
          .upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
        // 前回の途中で送信済みだった場合。パスは写真ごとに固有なので中身は同じ
        if (error && !/already exists/i.test(error.message)) throw toError(error);
        await keep(path, blob).catch(() => {});
      },
      async get(path) {
        const kept = await readFile(cache, path).catch(() => null);
        if (kept) return kept;
        const { data, error } = await client.storage.from(BUCKET).download(path);
        if (error) throw toError(error);
        await keep(path, data).catch(() => {});
        return data;
      },
      async remove(paths) {
        for (const part of chunk(paths, 500)) {
          const { error } = await client.storage.from(BUCKET).remove(part);
          if (error) throw toError(error);
          for (const p of part) await cache.delete("files", p).catch(() => {});
        }
      },
      async findOrphans(household, known) {
        const bucket = client.storage.from(BUCKET);
        const folders: string[] = [];
        for (;;) {
          const { data, error } = await bucket.list(household, { limit: PAGE, offset: folders.length });
          if (error) throw toError(error);
          folders.push(...data.map((f) => f.name));
          if (data.length < PAGE) break;
        }
        const dayAgo = Date.now() - 86_400_000;
        const orphans: string[] = [];
        for (const folder of folders) {
          if (known.has(`${household}/${folder}/full`)) continue;
          const { data, error } = await bucket.list(`${household}/${folder}`);
          if (error) throw toError(error);
          // ほかの端末が今まさに送っている写真を消さないよう、1日以上前のものだけにする
          for (const f of data)
            if (f.created_at && Date.parse(f.created_at) < dayAgo) orphans.push(`${household}/${folder}/${f.name}`);
        }
        return orphans;
      },
    },
    async load() {
      const { data, error } = await client.rpc("ensure_household");
      if (error) throw toError(error);
      householdId = data as string;
      const session = await client.auth.getSession();
      const [members, places, items, photos, markers] = await Promise.all([
        client
          .from("household_members")
          .select("role")
          .eq("household_id", householdId)
          .eq("user_id", session.data.session?.user.id ?? ""),
        all("places"),
        all("items"),
        all("photos"),
        all("markers"),
      ]);
      if (members.error) throw toError(members.error);
      const role = members.data[0]?.role;
      return { householdId, canWrite: role === "admin" || role === "member", places, items, photos, markers };
    },
    async insert(table, rows) {
      for (const part of chunk(rows, 500)) {
        const { error } = await client.from(table).insert(part.map((r) => ({ ...r, household_id: householdId })));
        if (error) throw toError(error);
      }
    },
    async update(table, ids, patch) {
      for (const part of chunk(ids, 100)) {
        const { data, error } = await client
          .from(table)
          .update(patch as never)
          .eq("household_id", householdId)
          .in("id", part)
          .select("id");
        if (error) throw toError(error);
        if (data.length !== part.length) throw new Error(MISSING);
      }
    },
    async remove(table, ids) {
      for (const part of chunk(ids, 100)) {
        const { error } = await client.from(table).delete().eq("household_id", householdId).in("id", part);
        if (error) throw toError(error);
      }
    },
  };
}
