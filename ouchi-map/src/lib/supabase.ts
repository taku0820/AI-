import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const AUTH_KEY = "ouchi-auth";

export let configError: string | null = null;

function connect(): SupabaseClient | null {
  if (!url && !key) return null; // 未設定ならお試しモード
  if (!url || !key) {
    configError = "Supabase の URL とキーは両方設定してください。";
    return null;
  }
  if (key.startsWith("sb_secret_")) {
    configError = "Secret key が設定されています。公開してよい Publishable key（sb_publishable_…）に差し替えてください。";
    return null;
  }
  try {
    // 「…supabase.co/rest/v1/」の形で貼られても動くよう、先頭部分だけ使う
    return createClient(new URL(url).origin, key, { auth: { storageKey: AUTH_KEY } });
  } catch {
    configError = "Supabase の URL の形式が正しくありません（例: https://xxxx.supabase.co）。";
    return null;
  }
}

export const supabase = connect();

/** 圏外で確認できないだけで、ログインの記録は端末に残っているか */
export const hasSavedLogin = () => localStorage.getItem(AUTH_KEY) !== null;
