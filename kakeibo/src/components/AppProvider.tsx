"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { addMonths, monthEnd, monthOf, monthStart, today } from "@/lib/date";
import { DEFAULT_CATEGORIES } from "@/lib/defaults";
import { createLocalStore, createSupabaseStore, type Store } from "@/lib/store";
import { configError, supabase } from "@/lib/supabase";
import type { AccountType, Budget, Category, FixedCost, Transaction } from "@/lib/types";
import { Login } from "./Login";
import { Shell } from "./Shell";
import { TransactionSheet } from "./TransactionSheet";

/** フェーズ2で「副業」タブを足すまでは家計だけを扱う */
const ACCOUNT: AccountType = "household";

type Data = {
  /** transactions を読み込んだときの基準月 */
  month: string;
  categories: Category[];
  fixedCosts: FixedCost[];
  budgets: Budget[];
  /** 表示中の月を末尾とする直近6か月分 */
  transactions: Transaction[];
};

type App = Data & {
  account: AccountType;
  setMonth: (month: string) => void;
  store: Store;
  /** 保存処理を実行して再読み込みする。成功したら true */
  mutate: (action: () => Promise<void>, message?: string) => Promise<boolean>;
  /** 記録の入力画面を開く。引数なしなら新規 */
  openEntry: (tx?: Transaction) => void;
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
  const [firstCategories, fixedCosts, budgets, transactions] = await Promise.all([
    loadCategories(),
    store.list("fixed_costs"),
    store.list("budgets"),
    store.listTransactions(monthStart(addMonths(month, -5)), monthEnd(month)),
  ]);
  let categories = firstCategories;
  if (categories.length === 0) {
    await store.insert("categories", DEFAULT_CATEGORIES);
    categories = await loadCategories();
  }
  const own = <T extends { account_type: AccountType }>(rows: T[]) => rows.filter((r) => r.account_type === ACCOUNT);
  return {
    month,
    categories: own(categories).sort((a, b) => a.sort_order - b.sort_order),
    fixedCosts: own(fixedCosts).sort((a, b) => a.day_of_month - b.day_of_month),
    budgets: own(budgets),
    transactions: own(transactions),
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<Store | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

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
    const { data } = db.auth.onAuthStateChange((_event, session) => {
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
  if (store) return <Loaded store={store}>{children}</Loaded>;
  if (supabase && authChecked) return <Login db={supabase} />;
  return <Notice>読み込み中…</Notice>;
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6 text-center">{children}</div>;
}

function Loaded({ store, children }: { store: Store; children: ReactNode }) {
  const [month, setMonth] = useState(() => monthOf(today()));
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  const [entry, setEntry] = useState<{ tx?: Transaction } | null>(null);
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
      if (seq === latest.current) setLoadError(errorText(e));
    }
  }, [store, month]);

  useEffect(() => {
    void (async () => reload())();
    // 別の端末で入力した内容を、画面に戻ったときに反映する
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.isError ? 6000 : 2500);
    return () => clearTimeout(id);
  }, [toast]);

  const mutate = useCallback(
    async (action: () => Promise<void>, message = "保存しました") => {
      try {
        await action();
      } catch (e) {
        setToast({ text: errorText(e), isError: true });
        return false;
      }
      setToast({ text: message, isError: false });
      await reload();
      return true;
    },
    [reload],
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

  return (
    <AppContext.Provider
      value={{
        ...data,
        account: ACCOUNT,
        setMonth,
        store,
        mutate,
        openEntry: (tx) => setEntry({ tx }),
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
      {entry && <TransactionSheet tx={entry.tx} onClose={() => setEntry(null)} />}
      {/* ダイアログの上にも出るよう popover（最前面レイヤー）で表示する */}
      {toast && (
        <div
          key={toast.text}
          ref={(el) => el?.showPopover?.()}
          popover="manual"
          role={toast.isError ? "alert" : "status"}
          className={`toast ${toast.isError ? "bg-critical" : "bg-ink"}`}
        >
          {toast.isError ? "⚠️ " : "✓ "}
          {toast.text}
        </div>
      )}
    </AppContext.Provider>
  );
}
