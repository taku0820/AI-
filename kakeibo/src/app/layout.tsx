import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AppProvider } from "@/components/AppProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "家計簿",
  description: "家計と副業の収支を記録するアプリ",
  robots: { index: false },
  // iPhone が金額を電話番号と誤認してリンクにするのを防ぐ
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { viewportFit: "cover", themeColor: "#f4f5f7" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
