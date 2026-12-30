import type { Worker } from "tesseract.js";

const TIMEOUT_MS = 90_000;

/** 影や照明のムラを消して、文字だけが黒く残る画像にする */
async function prepare(file: Blob): Promise<HTMLCanvasElement> {
  const image = await createImageBitmap(file);
  // 小さすぎると読めず、大きすぎるとスマホのメモリが足りなくなる
  const scale = Math.min(1, 1600 / image.width, Math.sqrt(6_000_000 / (image.width * image.height)));
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("この端末では画像を処理できません");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, w, h);
  image.close();

  const pixels = ctx.getImageData(0, 0, w, h);
  const p = pixels.data;
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2];

  // 積分画像を使い、各点の周囲の平均の明るさ（＝紙の明るさ）をすばやく求める
  const W = w + 1;
  const sum = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row;
    }
  }
  const r = Math.max(8, Math.round(w / 40));
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - r);
    const bottom = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const left = Math.max(0, x - r);
      const right = Math.min(w, x + r + 1);
      const mean =
        (sum[bottom * W + right] - sum[top * W + right] - sum[bottom * W + left] + sum[top * W + left]) /
        ((right - left) * (bottom - top));
      const ratio = gray[y * w + x] / Math.max(mean, 1);
      const i = (y * w + x) * 4;
      p[i] = p[i + 1] = p[i + 2] = ((ratio - 0.55) / 0.37) * 255; // 0〜255 への丸めは自動
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

/** 写真の文字を読み取る。すべて端末の中で処理し、画像はどこにも送信しない */
export async function readText(file: Blob, onProgress: (ratio: number) => void): Promise<string> {
  const image = await prepare(file).catch(() => {
    throw new Error("この画像は開けませんでした。JPEG か PNG の写真で試してください");
  });
  const { createWorker, OEM, PSM } = await import("tesseract.js");

  let worker: Worker | undefined;
  let expired = false;
  const work = async () => {
    worker = await createWorker("jpn", OEM.LSTM_ONLY, {
      workerPath: "/ocr/worker.min.js",
      corePath: `${location.origin}/ocr`,
      langPath: `${location.origin}/ocr`,
      workerBlobURL: false,
      logger: (m) => m.status === "recognizing text" && onProgress(m.progress),
      errorHandler: () => {}, // 失敗は下の await で受け取る
    });
    if (expired) {
      await worker.terminate();
      return "";
    }
    // 品名と金額が左右に離れたレシートでは、全体を1つのかたまりとして読むのが最も正確だった
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    const { data } = await worker.recognize(image, { rotateAuto: true });
    return data.text;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new Error("時間切れ"));
    }, TIMEOUT_MS);
  });
  try {
    return await Promise.race([work(), timeout]);
  } catch {
    throw new Error("読み取りに失敗しました。通信環境を確認してもう一度試すか、手で入力してください");
  } finally {
    clearTimeout(timer);
    void worker?.terminate();
  }
}
