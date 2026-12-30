import { createContext, useContext } from "react";
import type { Backend } from "../lib/backend";
import type { Snapshot } from "../lib/types";

export type AppState = {
  backend: Backend;
  /** ゴミ箱の物を除いた、画面に出すデータ */
  data: Snapshot;
  /** ゴミ箱の物も含む、読み込んだままのデータ */
  raw: Snapshot;
  /** 保存処理を実行して読み込み直す。成功したら true。undo があれば「元に戻す」を出す */
  run: (action: () => Promise<void | (() => Promise<void>)>, message: string) => Promise<boolean>;
  notify: (text: string, isError?: boolean) => void;
  /** 圏外で、端末の控えを表示しているときの控えの日時 */
  offlineSince: Date | null;
  readOnly: boolean;
  isDemo: boolean;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
  /** 撮った写真。保存するまで、画面を移動しても残す */
  shot: File | null;
  setShot: (file: File | null) => void;
};

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp は AppProvider の中で使ってください");
  return app;
}
