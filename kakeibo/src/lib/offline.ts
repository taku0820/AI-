import { addMonths, monthEnd, monthOf, monthStart, today } from "./date";
import { createLocalStore, type Store } from "./store";

// 通信できないときに見るための、記録の控え。端末の中（Cache Storage）に置く。
// Cache Storage は https と localhost でしか使えないため、LAN 経由の http では何もしない。

const CACHE = "kakeibo-data";
const KEY = "/offline-snapshot";
const MONTHS = 24;

export type Offline = { store: Store; savedAt: Date };

export async function saveSnapshot(store: Store): Promise<void> {
  if (!("caches" in globalThis)) return;
  const month = monthOf(today());
  const [categories, fixed_costs, budgets, import_rules, transactions] = await Promise.all([
    store.list("categories"),
    store.list("fixed_costs"),
    store.list("budgets"),
    store.list("import_rules"),
    store.listTransactions(monthStart(addMonths(month, 1 - MONTHS)), monthEnd(addMonths(month, 1))),
  ]);
  const body = { savedAt: Date.now(), tables: { categories, fixed_costs, budgets, import_rules, transactions } };
  await (await caches.open(CACHE)).put(KEY, Response.json(body));
}

export async function loadSnapshot(): Promise<Offline | null> {
  if (!("caches" in globalThis)) return null;
  const response = await (await caches.open(CACHE)).match(KEY);
  if (!response) return null;
  const { savedAt, tables } = await response.json();
  const readOnly = async () => {
    throw new Error("オフラインのため保存できません。つながってからもう一度試してください");
  };
  const local = createLocalStore({
    getItem: (key) => JSON.stringify(tables[key.replace("kakeibo:", "")] ?? []),
    setItem: () => {},
  });
  return {
    savedAt: new Date(savedAt),
    store: { ...local, insert: readOnly, update: readOnly, remove: readOnly, replaceAll: readOnly },
  };
}

export async function clearSnapshot(): Promise<void> {
  if ("caches" in globalThis) await caches.delete(CACHE);
}
