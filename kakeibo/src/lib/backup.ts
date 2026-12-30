import type { Store } from "./store";
import type { Tables } from "./types";

/** 全テーブルの中身。replaceAll で一度に入れ替える単位 */
export type AllData = { [T in keyof Tables]: Tables[T][] };

const FORMAT = "kakeibo-backup";
const VERSION = 1;

export async function readAll(store: Store): Promise<AllData> {
  const [categories, fixed_costs, budgets, import_rules, transactions] = await Promise.all([
    store.list("categories"),
    store.list("fixed_costs"),
    store.list("budgets"),
    store.list("import_rules"),
    store.listTransactions("1900-01-01", "9999-12-31"),
  ]);
  return { categories, fixed_costs, budgets, import_rules, transactions };
}

export function toBackup(data: AllData, now: Date): string {
  // clean で user_id など、復元に不要な項目を落とす
  return JSON.stringify({ format: FORMAT, version: VERSION, exported_at: now.toISOString(), ...clean(data) }, null, 1);
}

export function parseBackup(text: string): AllData {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("バックアップファイルとして読めません。書き出した JSON ファイルを選んでください");
  }
  if (json?.format !== FORMAT) throw new Error("この家計簿のバックアップファイルではありません");
  if (json.version !== VERSION) throw new Error("新しい版のアプリで作られたバックアップです。アプリを更新してください");
  return clean(json);
}

type Row = Record<string, unknown>;

/** 必要な項目だけを取り出し、形がおかしければ復元を始める前に止める */
function clean(json: Row): AllData {
  const table = <T>(name: keyof Tables, label: string, convert: (get: Reader) => T): T[] => {
    const rows = json[name];
    if (!Array.isArray(rows)) throw new Error(`バックアップが壊れています（${label}がありません）`);
    return rows.map((row: Row, i) =>
      convert((key, test) => {
        const value = row?.[key] ?? null;
        if (!test(value)) throw new Error(`バックアップが壊れています（${label}の${i + 1}件目：${key}）`);
        return value as never;
      }),
    );
  };
  type Reader = <V>(key: string, test: (v: unknown) => boolean) => V;

  const id = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  const orNull = (test: (v: unknown) => boolean) => (v: unknown) => v === null || test(v);
  const string = (v: unknown) => typeof v === "string";
  const name = (v: unknown) => typeof v === "string" && v !== "";
  const amount = (v: unknown) => Number.isInteger(v) && (v as number) > 0;
  const month = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}$/.test(v);
  const date = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
  const oneOf =
    (...list: unknown[]) =>
    (v: unknown) =>
      list.includes(v);
  const type = oneOf("income", "expense");
  const account = oneOf("household", "business");

  return {
    categories: table("categories", "カテゴリ", (get) => ({
      id: get("id", id),
      name: get("name", name),
      type: get("type", type),
      account_type: get("account_type", account),
      icon: get("icon", string),
      color: get("color", string),
      sort_order: get("sort_order", Number.isInteger),
      monthly_budget: get("monthly_budget", orNull(amount)), // 古いバックアップにはない
    })),
    fixed_costs: table("fixed_costs", "固定費", (get) => ({
      id: get("id", id),
      name: get("name", name),
      amount: get("amount", amount),
      category_id: get("category_id", orNull(id)),
      account_type: get("account_type", account),
      payment_method: get("payment_method", string),
      day_of_month: get("day_of_month", (v) => amount(v) && (v as number) <= 31),
      is_active: get("is_active", (v) => typeof v === "boolean"),
      // 按分は後から加わったので、古いバックアップにはない
      business_percent: get(
        "business_percent",
        orNull((v) => amount(v) && (v as number) <= 99),
      ),
      business_category_id: get("business_category_id", orNull(id)),
    })),
    budgets: table("budgets", "予算", (get) => ({
      id: get("id", id),
      year_month: get("year_month", month),
      amount: get("amount", amount),
      account_type: get("account_type", account),
    })),
    import_rules: table("import_rules", "自動判定ルール", (get) => ({
      id: get("id", id),
      keyword: get("keyword", name),
      category_id: get("category_id", id),
    })),
    transactions: table("transactions", "記録", (get) => ({
      id: get("id", id),
      date: get("date", date),
      amount: get("amount", amount),
      type: get("type", type),
      category_id: get("category_id", orNull(id)),
      account_type: get("account_type", account),
      memo: get("memo", string),
      payment_method: get("payment_method", string),
      source: get("source", oneOf("manual", "receipt", "csv", "fixed")),
      fixed_cost_id: get("fixed_cost_id", orNull(id)),
      fixed_cost_month: get("fixed_cost_month", orNull(month)),
      import_key: get("import_key", orNull(string)),
      created_at: get("created_at", (v) => typeof v === "string" && !isNaN(Date.parse(v))),
    })),
  };
}

export const EMPTY_DATA: AllData = { categories: [], fixed_costs: [], budgets: [], import_rules: [], transactions: [] };

/**
 * current に backup の中身を足した結果を返す。すでにあるものは変えない（未設定のカテゴリ予算だけは補う）。
 * 完全に入れ替えるときは current に EMPTY_DATA を渡す。
 */
export function mergeBackup(current: AllData, backup: AllData): AllData {
  /** ID か、二重に作れない組み合わせが同じものを「すでにある」とみなして足す */
  const append = <T extends { id: string }>(now: T[], extra: T[], uniqueKey: (row: T) => string | null) => {
    const result = [...now];
    const byKey = new Map<string, string>();
    const remember = (row: T) => {
      byKey.set(row.id, row.id);
      const key = uniqueKey(row);
      if (key) byKey.set(key, row.id);
    };
    now.forEach(remember);
    /** バックアップ内の ID → 復元後の ID */
    const ids = new Map<string, string>();
    for (const row of extra) {
      const key = uniqueKey(row);
      const existing = byKey.get(row.id) ?? (key ? byKey.get(key) : undefined);
      ids.set(row.id, existing ?? row.id);
      if (existing) continue;
      result.push(row);
      remember(row);
    }
    return { result, ids };
  };

  const categories = append(current.categories, backup.categories, (c) => `${c.account_type}|${c.type}|${c.name}`);
  const budgets = new Map(backup.categories.map((c) => [categories.ids.get(c.id), c.monthly_budget]));
  const categoryId = (id: string | null) => (id && categories.ids.get(id)) || null;
  const fixed = append(
    current.fixed_costs,
    backup.fixed_costs.map((f) => ({
      ...f,
      category_id: categoryId(f.category_id),
      business_category_id: categoryId(f.business_category_id ?? null),
    })),
    () => null,
  );
  return {
    categories: categories.result.map((c) => {
      const budget = c.monthly_budget ?? budgets.get(c.id);
      return budget ? { ...c, monthly_budget: budget } : c;
    }),
    fixed_costs: fixed.result,
    budgets: append(current.budgets, backup.budgets, (b) => `${b.account_type}|${b.year_month}`).result,
    import_rules: append(
      current.import_rules,
      backup.import_rules.flatMap((r) => {
        const category_id = categoryId(r.category_id);
        return category_id ? [{ ...r, category_id }] : [];
      }),
      (r) => `keyword|${r.keyword}`,
    ).result,
    transactions: append(
      current.transactions,
      backup.transactions.map((t) => ({
        ...t,
        category_id: categoryId(t.category_id),
        fixed_cost_id: (t.fixed_cost_id && fixed.ids.get(t.fixed_cost_id)) || null,
      })),
      (t) =>
        t.fixed_cost_id && t.fixed_cost_month ? `${t.fixed_cost_id}|${t.fixed_cost_month}|${t.account_type}` : null,
    ).result,
  };
}
