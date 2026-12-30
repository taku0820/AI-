import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Notice } from "../App";
import { visible } from "../lib/actions";
import { OfflineError, type Backend } from "../lib/backend";
import type { Db } from "../lib/idb";
import type { Snapshot } from "../lib/types";
import { errorText } from "../lib/util";
import { AppContext, type AppState } from "./context";

type Toast = { id: number; text: string; isError: boolean; undo?: () => Promise<void> };

export function AppProvider({
  backend,
  cache,
  userId,
  signOut,
  children,
}: {
  backend: Backend;
  /** 圏外で見るための控え。お試しモードでは不要なので null */
  cache: Db | null;
  userId: string;
  signOut: () => Promise<void>;
  children: ReactNode;
}) {
  const [raw, setRaw] = useState<Snapshot | null>(null);
  const [offlineSince, setOfflineSince] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [shot, setShot] = useState<File | null>(null);
  const latest = useRef(0);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  const reload = useCallback(async () => {
    const seq = ++latest.current;
    try {
      const snapshot = await backend.load();
      if (seq !== latest.current) return;
      setRaw(snapshot);
      setOfflineSince(null);
      setError(null);
      await cache?.put("meta", { userId, savedAt: Date.now(), snapshot }, "snapshot").catch(() => {});
    } catch (e) {
      const kept = e instanceof OfflineError ? await cache?.get("meta", "snapshot").catch(() => undefined) : undefined;
      if (seq !== latest.current) return;
      if (kept && kept.userId === userId) {
        setRaw(kept.snapshot);
        setOfflineSince(new Date(kept.savedAt));
        setError(null);
      } else setError(e instanceof OfflineError ? "通信できません。つながってからもう一度試してください" : errorText(e));
    }
  }, [backend, cache, userId]);

  useEffect(() => {
    void (async () => reload())();
    // ほかの端末で変えた内容を、画面に戻ったときに反映する
    const onVisible = () => document.visibilityState === "visible" && void reload();
    const onNetwork = () => void reload();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onNetwork);
    window.addEventListener("offline", onNetwork);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onNetwork);
      window.removeEventListener("offline", onNetwork);
    };
  }, [reload]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.isError || toast.undo ? 7000 : 2500);
    return () => clearTimeout(id);
  }, [toast]);

  const show = useCallback((t: Omit<Toast, "id">) => setToast({ ...t, id: Date.now() + Math.random() }), []);
  const notify = useCallback((text: string, isError = false) => show({ text, isError }), [show]);

  const run = useCallback<AppState["run"]>(
    async (action, message) => {
      try {
        const undo = await action();
        show({ text: message, isError: false, undo: undo || undefined });
      } catch (e) {
        show({ text: errorText(e), isError: true });
        // 途中まで変わっていることがあるので、実際の状態を読み直す
        void reload();
        return false;
      }
      await reload();
      return true;
    },
    [reload, show],
  );

  const data = useMemo(() => raw && visible(raw), [raw]);

  if (!raw || !data)
    return error ? (
      <Notice title="読み込めませんでした">
        {error}
        <button className="btn btn-main mt-4 w-full" onClick={() => void reload()}>
          もう一度読み込む
        </button>
        {cache && (
          <button className="btn mt-3 w-full" onClick={() => void signOut()}>
            ログアウト
          </button>
        )}
      </Notice>
    ) : (
      <Notice>読み込み中…</Notice>
    );

  return (
    <AppContext.Provider
      value={{
        backend,
        data,
        raw,
        run,
        notify,
        offlineSince,
        readOnly: offlineSince !== null || !raw.canWrite,
        isDemo: !cache,
        reload,
        signOut,
        shot,
        setShot,
      }}
    >
      {error && (
        <p role="alert" className="bg-soft px-4 py-2 text-center text-sm">
          最新の内容を読み込めませんでした：{error}
        </p>
      )}
      {children}
      {needRefresh && (
        <div role="status" className="print:hidden fixed inset-x-4 top-4 z-20 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-line bg-page p-3 shadow-lg">
          <span className="flex-1 text-sm">新しい版があります</span>
          <button className="btn" onClick={() => setNeedRefresh(false)}>
            あとで
          </button>
          <button className="btn btn-main" onClick={() => void updateServiceWorker(true)}>
            更新する
          </button>
        </div>
      )}
      {/* ダイアログの上にも出るよう popover（最前面）で表示する */}
      {toast && (
        <div
          key={toast.id}
          ref={(el) => el?.showPopover?.()}
          popover="manual"
          role={toast.isError ? "alert" : "status"}
          className="print:hidden fixed inset-x-0 top-auto bottom-24 mx-auto w-max max-w-[92vw] rounded-xl border border-line bg-ink px-4 py-3 text-page shadow-lg"
        >
          <span className="flex items-center gap-4">
            {toast.isError && "⚠️ "}
            {toast.text}
            {toast.undo && (
              <button
                className="min-h-11 shrink-0 font-bold underline"
                onClick={() => {
                  const { undo } = toast;
                  setToast(null);
                  void run(undo!, "元に戻しました");
                }}
              >
                元に戻す
              </button>
            )}
          </span>
        </div>
      )}
    </AppContext.Provider>
  );
}
