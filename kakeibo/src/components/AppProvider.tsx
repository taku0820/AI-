"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { addMonths, monthEnd, monthOf, monthStart, today } from "@/lib/date";
import { DEFAULT_CATEGORIES } from "@/lib/defaults";
import type { View } from "@/lib/labels";
import { clearSnapshot, loadSnapshot, saveSnapshot, type Offline } from "@/lib/offline";
import { createLocalStore, createSupabaseStore, OFFLINE_MESSAGE, type Store } from "@/lib/store";
import { configError, supabase } from "@/lib/supabase";
import type { AccountType, Budget, Category, FixedCost, ImportRule, Transaction } from "@/lib/types";
import { Login } from "./Login";
import { Shell } from "./Shell";
import { TransactionSheet } from "./TransactionSheet";

const VIEW_KEY = "kakeibo:view";

/** 家計と副業の両方を含む、読み込んだままのデータ */
type Data = {
  /** transactions を読み込んだときの基準月 */
  month: string;
  categories: Category[];
  fixedCosts: FixedCost[];
  budgets: Budget[];
  rules: ImportRule[];
  /** 表示中の月を末尾とする直近6か月分 */
  transactions: Transaction[];
};

type App = Data & {
  /** 選択中のタブ。transactions はこれで絞り込み済み */
  view: View;
  setView: (view: View) => void;
  /** 固定費・予算・新規入力の対象。合計タブのときは家計。fixedCosts と budgets はこれで絞り込み済み */
  account: AccountType;
  /** 家計と副業の両方の記録 */
  allTransactions: Transaction[];
  setMonth: (month: string) => void;
  store: Store;
  /** 保存処理を実行して再読み込みする。成功したら true */
  mutate: (action: () => Promise<void>, message?: string) => Promise<boolean>;
  notify: (text: string, isError?: boolean) => void;
  /** 記録の入力画面を開く。引数なしなら新規 */
  openEntry: (tx?: Transaction, preset?: Category) => void;
  /** 通信できず、端末内の控えを表示しているとき */
  offline: { savedAt: Date; reconnect: () => void } | null;
  isDemo: boolean;
  signOut: () => void;
};

const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp は AppProvider の中で使ってください");
  return app;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : "不明なエラーが発生しました");

async function loadData(store: Store, month: string): Promise<Data> {
  const loadCategories = () => store.list("categories");
  const [firstCategories, fixedCosts, budgets, rules, transactions] = await Promise.all([
    loadCategories(),
    store.list("fixed_costs"),
    store.list("budgets"),
    store.list("import_rules"),
    store.listTransactions(monthStart(addMonths(month, -5)), monthEnd(month)),
  ]);
  let categories = firstCategories;
  const missing = (["household", "business"] as const).filter((a) => !categories.some((c) => c.account_type === a));
  if (missing.length) {
    await store.insert(
      "categories",
      missing.flatMap((a) => DEFAULT_CATEGORIES[a]),
    );
    categories = await loadCategories();
  }
  return {
    month,
    categories: categories.sort((a, b) => a.sort_order - b.sort_order),
    fixedCosts: fixedCosts.sort((a, b) => a.day_of_month - b.day_of_month),
    budgets,
    rules,
    transactions,
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<Store | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [offline, setOffline] = useState<Offline | null>(null);

  const goOffline = useCallback(async () => {
    const snapshot = await loadSnapshot().catch(() => null);
    if (snapshot) setOffline(snapshot);
  }, []);
  const reconnect = useCallback(async () => {
    // オフライン中にログインの期限が切れていることがあるので、先に更新する
    await supabase?.auth.getSession().catch(() => {});
    setOffline(null);
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      navigator.serviceWorker.register(`/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID}`).catch(() => {});
  }, []);

  useEffect(() => {
    if (!supabase) return; // お試しモードはもともと端末内だけで動く
    const onOffline = () => void goOffline();
    const onOnline = () => void reconnect();
    if (!navigator.onLine) onOffline();
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [goOffline, reconnect]);

  // 電波が弱くログインの確認が終わらないときも、控えを見られるようにする
  useEffect(() => {
    if (!supabase || authChecked) return;
    const id = setTimeout(() => void goOffline(), 6000);
    return () => clearTimeout(id);
  }, [authChecked, goOffline]);

  useEffect(() => {
    if (configError) return;
    if (!supabase) {
      // localStorage はブラウザでしか使えないため、表示後に用意する
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStore(createLocalStore(window.localStorage));
      return;
    }
    const db = supabase;
    let userId: string | null = null;
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") void clearSnapshot();
      const next = session?.user.id ?? null;
      // トークンの自動更新では作り直さない
      if (next !== userId) {
        userId = next;
        setStore(next ? createSupabaseStore(db) : null);
      }
      setAuthChecked(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (configError)
    return (
      <Notice>
        <p className="font-bold">設定を確認してください</p>
        <p className="mt-2 text-sub">{configError}</p>
        <p className="mt-2 text-sub">`.env.local` を直したあと、アプリを起動し直してください。</p>
      </Notice>
    );
  const active = offline?.store ?? store;
  if (active)
    return (
      <Loaded
        store={active}
        offline={offline && { savedAt: offline.savedAt, reconnect: () => void reconnect() }}
        onUnreachable={goOffline}
      >
        {children}
      </Loaded>
    );
  if (supabase && authChecked) return <Login db={supabase} />;
  return <Notice>読み込み中…</Notice>;
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6 text-center">{children}</div>;
}

function Loaded({
  store,
  offline,
  onUnreachable,
  children,
}: {
  store: Store;
  offline: App["offline"];
  onUnreachable: () => void;
  children: ReactNode;
}) {
  const [month, setMonth] = useState(() => monthOf(today()));
  const [view, setViewState] = useState<View>(() => {
    const saved = localStorage.getItem(VIEW_KEY);
    return saved === "business" || saved === "all" ? saved : "household";
  });
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  const [entry, setEntry] = useState<{ tx?: Transaction; preset?: Category } | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++latest.current;
    try {
      const next = await loadData(store, month);
      // 月を素早く切り替えたとき、古い結果で上書きしない
      if (seq !== latest.current) return;
      setData(next);
      setLoadError(null);
    } catch (e) {
      if (seq !== latest.current) return;
      setLoadError(errorText(e));
      if (errorText(e) === OFFLINE_MESSAGE) onUnreachable();
    }
  }, [store, month, onUnreachable]);

  useEffect(() => {
    void (async () => reload())();
    // 別の端末で入力した内容を、画面に戻ったときに反映する
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  // 控えを更新する。続けて入力しているときは最後の1回だけにし、内容が同じ再読み込みでは取り直さない
  const isOffline = offline !== null;
  const loadedOnce = data !== null;
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    if (!supabase || isOffline || !loadedOnce) return;
    const id = setTimeout(() => void saveSnapshot(store).catch(() => {}), 2000);
    return () => clearTimeout(id);
  }, [store, isOffline, loadedOnce, changes]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.isError ? 6000 : 2500);
    return () => clearTimeout(id);
  }, [toast]);

  const notify = useCallback((text: string, isError = false) => setToast({ text, isError }), []);
  const setView = useCallback((next: View) => {
    localStorage.setItem(VIEW_KEY, next);
    setViewState(next);
  }, []);

  const mutate = useCallback(
    async (action: () => Promise<void>, message = "保存しました") => {
      try {
        await action();
      } catch (e) {
        notify(errorText(e), true);
        return false;
      }
      notify(message);
      setChanges((n) => n + 1);
      await reload();
      return true;
    },
    [reload, notify],
  );

  if (!data)
    return (
      <Notice>
        {loadError ? (
          <>
            <p className="font-bold">読み込めませんでした</p>
            <p className="mt-2 text-sub">{loadError}</p>
            <button className="btn-primary mt-4" onClick={() => void reload()}>
              もう一度読み込む
            </button>
          </>
        ) : (
          "読み込み中…"
        )}
      </Notice>
    );

  const account: AccountType = view === "all" ? "household" : view;
  const own = <T extends { account_type: AccountType }>(rows: T[]) => rows.filter((r) => r.account_type === account);

  return (
    <AppContext.Provider
      value={{
        ...data,
        fixedCosts: own(data.fixedCosts),
        budgets: own(data.budgets),
        transactions: view === "all" ? data.transactions : own(data.transactions),
        allTransactions: data.transactions,
        view,
        setView,
        account,
        notify,
        setMonth,
        store,
        mutate,
        openEntry: (tx, preset) =>
          offline
            ? notify("オフライン中は見るだけです。つながってから入力してください", true)
            : setEntry({ tx, preset }),
        offline,
        isDemo: !supabase,
        signOut: () => void supabase?.auth.signOut({ scope: "local" }),
      }}
    >
      <Shell>
        {loadError && (
          <p role="alert" className="card mb-3 text-sm">
            ⚠️ 最新の内容を読み込めませんでした：{loadError}
          </p>
        )}
        {children}
      </Shell>
      {entry && <TransactionSheet tx={entry.tx} preset={entry.preset} onClose={() => setEntry(null)} />}
      {/* ダイアログの上にも出るよう popover（最前面レイヤー）で表示する */}
      {toast && (
        <div
          key={toast.text}
          ref={(el) => el?.showPopover?.()}
          popover="manual"
          role={toast.isError ? "alert" : "status"}
          className={`toast ${toast.isError ? "bg-critical-fill text-white" : "bg-ink text-page"}`}
        >
          {toast.isError ? "⚠️ " : "✓ "}
          {toast.text}
        </div>
      )}
    </AppContext.Provider>
  );
}
