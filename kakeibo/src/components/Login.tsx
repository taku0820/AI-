"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState, type FormEvent } from "react";

export function Login({ db }: { db: SupabaseClient }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const { error } = await db.auth.signInWithPassword({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    });
    setBusy(false);
    if (!error) return;
    setError(
      error.code === "invalid_credentials" || error.message === "Invalid login credentials"
        ? "メールアドレスかパスワードが違います。"
        : `ログインできませんでした：${error.message}`,
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6">
      <h1 className="mb-6 text-center text-2xl font-bold">家計簿</h1>
      <form onSubmit={submit} className="card space-y-4">
        <label className="field">
          メールアドレス
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label className="field">
          パスワード
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && (
          <p role="alert" className="text-sm text-critical">
            {error}
          </p>
        )}
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "確認中…" : "ログイン"}
        </button>
      </form>
    </main>
  );
}
