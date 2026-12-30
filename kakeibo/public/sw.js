// オフラインでも画面を開けるようにする Service Worker。
// 公開のたびに ?v= が変わり、新しい版として入れ直される。
// 扱うのは画面の部品だけで、記録のデータは src/lib/offline.ts が保存する。
const CACHE = `kakeibo-app-${new URL(self.location.href).searchParams.get("v")}`;
const PAGES = ["/", "/transactions", "/fixed", "/report", "/settings", "/import", "/rules"];

async function cachePage(cache, path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  const html = await response.clone().text();
  await cache.put(path, response);
  return html.match(/\/_next\/static\/[^"'\\\s?]+/g) ?? [];
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const assets = (await Promise.all(PAGES.map((p) => cachePage(cache, p)))).flat();
      await cache.addAll([...new Set(assets)]);
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("kakeibo-app-") && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // つながるときは常に最新の画面、つながらないときは保存した画面
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(url.pathname)) ?? (await caches.match("/")) ?? Response.error()),
    );
  } else if (url.pathname.startsWith("/_next/static/")) {
    // ファイル名に内容のハッシュが入っているので、保存したものをそのまま使ってよい
    event.respondWith(
      caches.match(url.pathname).then(async (hit) => {
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) await (await caches.open(CACHE)).put(url.pathname, response.clone());
        return response;
      }),
    );
  }
});
