import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { AppProvider } from "./components/AppProvider";
import { Login } from "./components/Login";
import { Shell } from "./components/Shell";
import { createCloudBackend, createLocalBackend, type Backend } from "./lib/backend";
import { openDb, type Db } from "./lib/idb";
import { forgetPersonal } from "./lib/settings";
import { configError, hasSavedLogin, supabase } from "./lib/supabase";
import { errorText } from "./lib/util";
import { GuidePage } from "./pages/GuidePage";
import { HomePage } from "./pages/HomePage";
import { InboxPage } from "./pages/InboxPage";
import { ItemPage } from "./pages/ItemPage";
import { ItemsPage } from "./pages/ItemsPage";
import { MapPage } from "./pages/MapPage";
import { PhotoPage } from "./pages/PhotoPage";
import { PlacePage } from "./pages/PlacePage";
import { QrPage } from "./pages/QrPage";
import { RegisterPage } from "./pages/RegisterPage";
import { QrOpenPage, ScanPage } from "./pages/ScanPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TrashPage } from "./pages/TrashPage";

type Ready = { backend: Backend; cache: Db | null; userId: string };
type State = { step: "loading" } | { step: "login" } | { step: "error"; text: string } | ({ step: "ready" } & Ready);

async function clearCache(cache: Db) {
  const stores = ["places", "items", "photos", "markers", "files", "meta"] as const;
  const tx = cache.transaction(stores, "readwrite");
  await Promise.all([...stores.map((s) => tx.objectStore(s).clear()), tx.done]);
}

export function App() {
  const [state, setState] = useState<State>({ step: "loading" });
  const cacheRef = useRef<Db | null>(null);

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut({ scope: "local" });
    forgetPersonal();
    // 圏外でも、この端末からは確実に消す
    if (cacheRef.current) await clearCache(cacheRef.current);
    setState({ step: "login" });
  }, []);

  useEffect(() => {
    if (configError) return;
    let stopped = false;
    let unsubscribe = () => {};
    const fail = (e: unknown) => !stopped && setState({ step: "error", text: errorText(e) });

    if (!supabase) {
      openDb("ouchi-local")
        .then((db) => {
          // ブラウザに、空き容量が減ってもデータを消さないよう頼む
          void navigator.storage?.persist?.();
          if (!stopped) setState({ step: "ready", backend: createLocalBackend(db), cache: null, userId: "local" });
        })
        .catch(fail);
      return () => void (stopped = true);
    }

    const client = supabase;
    openDb("ouchi-cache")
      .then((cache) => {
        if (stopped) return;
        cacheRef.current = cache;
        const start = (userId: string) =>
          setState((s) =>
            s.step === "ready" && s.userId === userId
              ? s // トークンの自動更新では作り直さない
              : { step: "ready", backend: createCloudBackend(client, cache), cache, userId },
          );
        const openKept = async () => {
          const kept = await cache.get("meta", "snapshot");
          if (!stopped && kept) setState((s) => (s.step === "loading" ? { step: "ready", backend: createCloudBackend(client, cache), cache, userId: kept.userId } : s));
          return Boolean(kept);
        };
        const handle = async (userId: string | null) => {
          if (stopped) return;
          if (userId) {
            const kept = await cache.get("meta", "snapshot");
            if (kept && kept.userId !== userId) await clearCache(cache);
            if (!stopped) start(userId);
          } else if (!(hasSavedLogin() && (await openKept()))) {
            await clearCache(cache);
            if (!stopped) setState({ step: "login" });
          }
        };
        // 電波が弱くログインの確認が終わらないときは、端末の控えを見せる
        const timer = setTimeout(() => void openKept().catch(() => {}), 5000);
        const { data } = client.auth.onAuthStateChange((_event, session) => {
          clearTimeout(timer);
          // この中で直接 Supabase を呼ぶと止まってしまうため、抜けてから処理する
          setTimeout(() => void handle(session?.user.id ?? null).catch(fail), 0);
        });
        unsubscribe = () => {
          clearTimeout(timer);
          data.subscription.unsubscribe();
        };
      })
      .catch(fail);
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, []);

  if (configError) return <Notice title="設定を確認してください">{configError}</Notice>;
  if (state.step === "loading") return <Notice>読み込み中…</Notice>;
  if (state.step === "error")
    return (
      <Notice title="起動できませんでした">
        {state.text}
        <br />
        プライベートブラウズを使っているときは、通常の画面で開いてください。
      </Notice>
    );
  if (state.step === "login") return <Login client={supabase!} />;
  return (
    <AppProvider key={state.userId} backend={state.backend} cache={state.cache} userId={state.userId} signOut={signOut}>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<HomePage />} />
          <Route path="map" element={<MapPage />} />
          <Route path="place/:id" element={<PlacePage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="items" element={<ItemsPage />} />
          <Route path="item/:id" element={<ItemPage />} />
          <Route path="photo/:id" element={<PhotoPage />} />
          <Route path="inbox" element={<InboxPage />} />
          <Route path="qr" element={<QrPage />} />
          <Route path="scan" element={<ScanPage />} />
          <Route path="q/:token" element={<QrOpenPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="trash" element={<TrashPage />} />
          <Route path="guide" element={<GuidePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AppProvider>
  );
}

export function Notice({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6 text-center">
      {title && <h1 className="mb-2 font-bold">{title}</h1>}
      <div className="text-sub">{children}</div>
    </main>
  );
}
