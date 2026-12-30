import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 開発用マークが下部メニューの「ホーム」に重なって押せなくなるため消す
  devIndicators: false,
  // 公開のたびに変わる値。Service Worker の入れ替えに使う
  env: { NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA ?? String(Date.now()) },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
