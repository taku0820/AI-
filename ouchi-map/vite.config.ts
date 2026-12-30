import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

// 公開後と同じ制限（CSP など）を、手元の `npm run preview` でもかける
const headers = Object.fromEntries(
  readFileSync(new URL("./public/_headers", import.meta.url), "utf8")
    .split("\n")
    .slice(1)
    .filter((line) => line.includes(": "))
    .map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]),
);

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 撮影や入力の途中で勝手に読み込み直さないよう、更新は画面で知らせてから行う
      registerType: "prompt",
      manifest: {
        name: "おうちMAP",
        short_name: "おうちMAP",
        description: "写真を撮るだけで、家の中の物の場所がわかる",
        lang: "ja",
        start_url: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#23694b",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
  preview: { headers },
  test: { include: ["tests/**/*.test.ts"] },
});
