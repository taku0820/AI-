"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useApp } from "./AppProvider";

const NAV = [
  { href: "/", label: "ホーム", icon: "🏠" },
  { href: "/transactions", label: "記録", icon: "📒" },
  { href: "/fixed", label: "固定費", icon: "📌" },
  { href: "/report", label: "集計", icon: "📊" },
  { href: "/settings", label: "設定", icon: "⚙️" },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { openEntry, isDemo, offline } = useApp();
  const link = ({ href, label, icon }: (typeof NAV)[number]) => (
    <Link
      key={href}
      href={href}
      aria-current={path === href ? "page" : undefined}
      className={`flex flex-1 flex-col items-center py-2 text-xs ${path === href ? "font-bold text-accent" : "text-sub"}`}
    >
      <span aria-hidden className="text-xl leading-6">
        {icon}
      </span>
      {label}
    </Link>
  );

  return (
    <>
      {offline && (
        <p role="status" className="bg-notice px-4 py-2 text-center text-xs">
          オフライン：{offline.savedAt.toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" })}
          時点の記録です（見るだけ）
          <button className="ml-2 underline" onClick={offline.reconnect}>
            再接続
          </button>
        </p>
      )}
      {isDemo && (
        <p className="bg-notice px-4 py-2 text-center text-xs">
          お試しモード：データはこのブラウザの中だけに保存され、他の端末とは共有されません
        </p>
      )}
      <main className="mx-auto max-w-xl px-4 pt-4 pb-40">{children}</main>
      {/* 明細の確認中は、一覧に重なって邪魔になるので出さない */}
      {path !== "/import" && (
        <button
          onClick={() => openEntry()}
          aria-label="記録を追加"
          className="fixed right-[max(1rem,calc(50vw-17rem))] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 size-14 rounded-full bg-accent-fill text-3xl leading-none text-white shadow-lg"
        >
          ＋
        </button>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-xl items-center">{NAV.map(link)}</div>
      </nav>
    </>
  );
}
