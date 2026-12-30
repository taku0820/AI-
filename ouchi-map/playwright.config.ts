import { defineConfig, devices } from "@playwright/test";

// 本物の Supabase（手元で動かしたもの）につなぐテストは、次の3つを設定したときだけ行う
const { TEST_SUPABASE_URL: url, TEST_SUPABASE_KEY: key, TEST_SUPABASE_SECRET: secret } = process.env;
const cloud = Boolean(url && key && secret);

const server = (dir: string, port: number, env: Record<string, string>) => ({
  command: `npx vite build --outDir ${dir} --logLevel warn && npx vite preview --outDir ${dir} --port ${port} --strictPort --bypass-lock`,
  port,
  env,
});

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  use: { locale: "ja-JP", timezoneId: "Asia/Tokyo" },
  projects: [
    { name: "スマホ", testMatch: "demo.spec.ts", use: { ...devices["Pixel 7"], baseURL: "http://localhost:4181" } },
    { name: "Mac", testMatch: "demo.spec.ts", use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:4181" } },
    ...(cloud
      ? [
          {
            name: "Supabase",
            testMatch: "cloud.spec.ts",
            // 手元の Supabase は *.supabase.co ではないため、接続先の制限だけ外す
            use: { ...devices["Pixel 7"], baseURL: "http://localhost:4182", bypassCSP: true },
          },
        ]
      : []),
  ],
  webServer: [
    server("node_modules/.e2e/demo", 4181, { VITE_SUPABASE_URL: "", VITE_SUPABASE_PUBLISHABLE_KEY: "" }),
    ...(cloud ? [server("node_modules/.e2e/cloud", 4182, { VITE_SUPABASE_URL: url!, VITE_SUPABASE_PUBLISHABLE_KEY: key! })] : []),
  ],
});
