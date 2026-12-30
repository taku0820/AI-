"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useApp } from "./AppProvider";

const NAV = [
  { href: "/", label: "ホーム", icon: "🏠" },
  { href: "/transactions", label: "記録", icon: "📒" },
  { href: "/fixed", label: "固定費", icon: "📌" },
  { href: "/settings", label: "設定", icon: "⚙️" },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { openEntry, isDemo } = useApp();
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
      {isDemo && (
        <p className="bg-notice px-4 py-2 text-center text-xs">
          お試しモード：データはこのブラウザの中だけに保存され、他の端末とは共有されません
        </p>
      )}
      <main className="mx-auto max-w-xl px-4 pt-4 pb-32">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-xl items-center">
          {NAV.slice(0, 2).map(link)}
          <button
            onClick={() => openEntry()}
            aria-label="記録を追加"
            className="mx-2 -mt-6 size-14 shrink-0 rounded-full bg-accent text-3xl leading-none text-white shadow-lg"
          >
            ＋
          </button>
          {NAV.slice(2).map(link)}
        </div>
      </nav>
    </>
  );
}
