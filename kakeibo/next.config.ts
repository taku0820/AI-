import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 開発用マークが下部メニューの「ホーム」に重なって押せなくなるため消す
  devIndicators: false,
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
