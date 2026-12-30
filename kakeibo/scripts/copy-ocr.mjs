// レシート読み取り（Tesseract.js）の部品を public/ocr に置く。
// 外部の配信サーバー（CDN）を使わず、アプリ自身から読み込ませるため。dev / build の前に自動で実行される。
import { copyFileSync, mkdirSync } from "node:fs";

const from = (path) => new URL(`../node_modules/${path}`, import.meta.url);
const to = new URL("../public/ocr/", import.meta.url);

mkdirSync(to, { recursive: true });
for (const path of [
  "tesseract.js/dist/worker.min.js",
  // 端末の性能に応じて、このうち1つだけが読み込まれる
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "@tesseract.js-data/jpn/4.0.0_best_int/jpn.traineddata.gz",
])
  copyFileSync(from(path), new URL(path.split("/").pop(), to));
