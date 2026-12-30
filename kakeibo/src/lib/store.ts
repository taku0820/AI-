import type { SupabaseClient } from "@supabase/supabase-js";
import type { AllData } from "./backup";
import type { NewRow, TableName, Tables, Transaction } from "./types";

/** 保存先の共通インターフェース。Supabase と、お試し用のブラウザ内保存の2種類がある。 */
export interface Store {
  list<T extends Exclude<TableName, "transactions">>(table: T): Promise<Tables[T][]>;
  /** from 以上 to 以下（YYYY-MM-DD）の記録を新しい順で返す */
  listTransactions(from: string, to: string): Promise<Transaction[]>;
  /** 一意キーが重複する行は追加せず飛ばす（reject 指定時はエラー） */
  insert<T extends TableName>(table: T, rows: NewRow<T>[], onDuplicate?: "skip" | "reject"): Promise<void>;
  update<T extends TableName>(table: T, id: string, patch: Partial<NewRow<T>>): Promise<void>;
  remove(table: TableName, id: string): Promise<void>;
  /** 全データを一度に入れ替える（バックアップの復元用）。失敗したときは元のまま */
  replaceAll(data: AllData): Promise<void>;
}

/** 同じ値の行を二重に作らないための列（schema.sql の unique 制約と一致させる） */
const UNIQUE_KEYS: Record<TableName, string[] | null> = {
  categories: ["account_type", "type", "name"],
  fixed_costs: null,
  transactions: ["fixed_cost_id", "fixed_cost_month", "account_type"],
  budgets: ["account_type", "year_month"],
  import_rules: ["keyword"],
};

export const OFFLINE_MESSAGE = "サーバーに接続できません。通信環境を確認してください";
export const DUPLICATE_MESSAGE = "同じものがすでに登録されています";

// ---------- Supabase ----------

const PAGE = 1000; // Supabase が1回に返す行数の上限

function check(error: { code?: string; message: string } | null) {
  if (!error) return;
  if (error.code === "23505") throw new Error(DUPLICATE_MESSAGE);
  // 列・関数・一意制約が、アプリの想定と違う（schema.sql が古い）
  if (["PGRST204", "PGRST202", "42703", "42P10"].includes(error.code ?? ""))
    throw new Error(
      "データベースの更新が必要です。最新の supabase/schema.sql を SQL Editor でもう一度実行してください",
    );
  if (error.code === "PGRST205" || error.code === "42P01")
    throw new Error("テーブルが見つかりません。supabase/schema.sql を SQL Editor で実行してください");
  if (/fetch|network|load failed/i.test(error.message)) throw new Error(OFFLINE_MESSAGE);
  throw new Error(error.message);
}

export function createSupabaseStore(db: SupabaseClient): Store {
  return {
    async list(table) {
      const { data, error } = await db.from(table).select("*").order("created_at").order("id");
      check(error);
      return data ?? [];
    },
    async listTransactions(from, to) {
      const all: Transaction[] = [];
      for (let start = 0; ; start += PAGE) {
        const { data, error } = await db
          .from("transactions")
          .select("*")
          .gte("date", from)
          .lte("date", to)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .order("id")
          .range(start, start + PAGE - 1);
        check(error);
        all.push(...((data ?? []) as Transaction[]));
        if ((data?.length ?? 0) < PAGE) return all;
      }
    },
    async insert(table, rows, onDuplicate = "skip") {
      const keys = UNIQUE_KEYS[table];
      // supabase-js は「どれか1つのテーブル」という型を解釈できないため、ここだけ型検査を外す（呼び出し側は検査される）
      const values = rows as never;
      const { error } =
        keys && onDuplicate === "skip"
          ? await db.from(table).upsert(values, { onConflict: ["user_id", ...keys].join(","), ignoreDuplicates: true })
          : await db.from(table).insert(values);
      check(error);
    },
    async update(table, id, patch) {
      const { data, error } = await db
        .from(table)
        .update(patch as never)
        .eq("id", id)
        .select("id");
      check(error);
      if (!data?.length) throw new Error("対象が見つかりません。別の端末で削除された可能性があります");
    },
    async remove(table, id) {
      const { error } = await db.from(table).delete().eq("id", id);
      check(error);
    },
    async replaceAll(data) {
      const { error } = await db.rpc("replace_all_data", { data });
      check(error);
    },
  };
}

// ---------- お試しモード（ブラウザ内保存） ----------

type Row = Record<string, unknown> & { id: string };

/** crypto.randomUUID は http（スマホからのLAN接続）では使えないため自前で作る */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function createLocalStore(storage: Pick<Storage, "getItem" | "setItem">): Store {
  const read = (t: TableName): Row[] => JSON.parse(storage.getItem(`kakeibo:${t}`) ?? "[]");
  const write = (t: TableName, rows: Row[]) => storage.setItem(`kakeibo:${t}`, JSON.stringify(rows));
  const clearRef = (t: TableName, column: string, id: string) =>
    write(
      t,
      read(t).map((r) => (r[column] === id ? { ...r, [column]: null } : r)),
    );
  const isDuplicate = (t: TableName, rows: Row[], row: Record<string, unknown>) =>
    !!UNIQUE_KEYS[t]?.every((k) => row[k] != null) &&
    rows.some((r) => r.id !== row.id && UNIQUE_KEYS[t]!.every((k) => r[k] === row[k]));

  return {
    async list(table) {
      return read(table) as unknown as Tables[typeof table][];
    },
    async listTransactions(from, to) {
      return (read("transactions") as unknown as Transaction[])
        .filter((t) => t.date >= from && t.date <= to)
        .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
    },
    async insert(table, newRows, onDuplicate = "skip") {
      const rows = read(table);
      for (const row of newRows) {
        if (isDuplicate(table, rows, row)) {
          if (onDuplicate === "reject") throw new Error(DUPLICATE_MESSAGE);
          continue;
        }
        rows.push({ ...row, id: newId(), created_at: new Date().toISOString() });
      }
      write(table, rows);
    },
    async update(table, id, patch) {
      const rows = read(table);
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) throw new Error("対象が見つかりません");
      const next = { ...rows[i], ...patch, id };
      if (isDuplicate(table, rows, next)) throw new Error(DUPLICATE_MESSAGE);
      rows[i] = next;
      write(table, rows);
    },
    async remove(table, id) {
      write(
        table,
        read(table).filter((r) => r.id !== id),
      );
      if (table === "categories") {
        clearRef("transactions", "category_id", id);
        clearRef("fixed_costs", "category_id", id);
        clearRef("fixed_costs", "business_category_id", id);
        write(
          "import_rules",
          read("import_rules").filter((r) => r.category_id !== id),
        );
      }
      if (table === "fixed_costs") clearRef("transactions", "fixed_cost_id", id);
    },
    async replaceAll(data) {
      const tables = Object.keys(data) as TableName[];
      const before = tables.map((t) => [t, read(t)] as const);
      try {
        for (const t of tables) write(t, data[t] as unknown as Row[]);
      } catch {
        for (const [t, rows] of before) write(t, rows);
        throw new Error("ブラウザの保存容量が足りないため、復元できませんでした");
      }
    },
  };
}
