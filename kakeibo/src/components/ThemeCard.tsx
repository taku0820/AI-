"use client";

import { useState } from "react";
import { getTheme, setTheme, type Theme } from "@/lib/theme";

const NAMES: Record<Theme, string> = { auto: "自動", light: "ライト", dark: "ダーク" };

export function ThemeCard() {
  const [theme, setState] = useState(getTheme);
  return (
    <section className="card mt-3">
      <h2 className="card-title">画面の明るさ</h2>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="画面の明るさ">
        {(Object.keys(NAMES) as Theme[]).map((t) => (
          <button
            key={t}
            className="chip min-h-11"
            aria-pressed={theme === t}
            onClick={() => {
              setTheme(t);
              setState(t);
            }}
          >
            {NAMES[t]}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-sub">「自動」は端末の設定に合わせます。</p>
    </section>
  );
}
