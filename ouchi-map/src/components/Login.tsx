import type { SupabaseClient } from "@supabase/supabase-js";
import { useState, type FormEvent } from "react";

export function Login({ client }: { client: SupabaseClient }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const { error } = await client.auth.signInWithPassword({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    });
    setBusy(false);
    if (!error) return;
    setError(
      error.code === "invalid_credentials"
        ? "メールアドレスかパスワードが違います。"
        : error.status === 429
          ? "何度も試したため、しばらくログインできません。数分待ってから試してください。"
          : /fetch|load failed|network/i.test(error.message)
            ? "通信できません。電波の良い場所で試してください。"
            : `ログインできませんでした：${error.message}`,
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6">
      <h1 className="text-center text-2xl font-bold">おうちMAP</h1>
      <p className="mt-1 mb-8 text-center text-sm text-sub">写真を撮るだけで、物の場所がわかる</p>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-bold">
          メールアドレス
          <input className="input mt-1 font-normal" name="email" type="email" autoComplete="username" required />
        </label>
        <label className="block text-sm font-bold">
          パスワード
          <input className="input mt-1 font-normal" name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button className="btn btn-main w-full" disabled={busy}>
          {busy ? "確認中…" : "ログイン"}
        </button>
      </form>
    </main>
  );
}
