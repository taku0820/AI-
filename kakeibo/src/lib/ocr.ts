import type { Line, Page, Worker } from "tesseract.js";
import { findPaper } from "./paper";
import { isTotalUnread } from "./receipt";

const TIMEOUT_MS = 90_000;
/** 切り出したレシートを、この幅にそろえて読む */
const PAPER_WIDTH = 1200;
/** 文字の向きが合っているとみなす、読み取りの確からしさ（0〜100） */
const READABLE = 60;

const toGray = (p: Uint8ClampedArray) => {
  const gray = new Float32Array(p.length / 4);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2];
  return gray;
};

function draw(image: ImageBitmap, sx: number, sy: number, sw: number, sh: number, w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("この端末では画像を処理できません");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, w, h);
  return { canvas, ctx, pixels: ctx.getImageData(0, 0, w, h) };
}

/** 時計回りに90度ずつ、turns 回まわす */
function rotate(source: HTMLCanvasElement, turns: number): HTMLCanvasElement {
  if (turns === 0) return source;
  const canvas = document.createElement("canvas");
  canvas.width = turns % 2 ? source.height : source.width;
  canvas.height = turns % 2 ? source.width : source.height;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return canvas;
}

/**
 * レシートの紙だけを切り出し、影や照明のムラを消して、文字だけが黒く残る画像にする。
 * turns は、文字が正しい向きになりそうな回し方を、可能性の高い順に並べたもの
 */
async function prepare(file: Blob): Promise<{ canvas: HTMLCanvasElement; turns: number[] }> {
  const image = await createImageBitmap(file);

  // 紙を探すのは小さい画像で十分
  const shrink = Math.min(1, 480 / Math.max(image.width, image.height));
  const sw = Math.max(1, Math.round(image.width * shrink));
  const sh = Math.max(1, Math.round(image.height * shrink));
  const paper = findPaper(toGray(draw(image, 0, 0, image.width, image.height, sw, sh).pixels.data), sw, sh);
  const [zx, zy] = [image.width / sw, image.height / sh];
  const box = paper
    ? { x: Math.min(...paper.left), y: paper.top, right: Math.max(...paper.right), bottom: paper.bottom }
    : { x: 0, y: 0, right: sw, bottom: sh };
  const [bw, bh] = [(box.right - box.x) * zx, (box.bottom - box.y) * zy];

  // 小さすぎると読めず、大きすぎるとスマホのメモリが足りなくなる。細いレシートは少し拡大する
  const scale = Math.min(
    paper ? 2 : 1,
    paper ? PAPER_WIDTH / Math.min(bw, bh) : 1600 / bw,
    Math.sqrt(6_000_000 / (bw * bh)),
  );
  const w = Math.max(1, Math.round(bw * scale));
  const h = Math.max(1, Math.round(bh * scale));
  const { canvas, ctx, pixels } = draw(image, box.x * zx, box.y * zy, bw, bh, w, h);
  image.close();
  const p = pixels.data;
  const gray = toGray(p);

  // 紙の外側は、机の模様を文字と間違えないよう、その行の紙と同じ明るさで塗る
  if (paper)
    for (let y = 0; y < h; y++) {
      const row = Math.min(paper.left.length - 1, Math.floor((y / h) * paper.left.length));
      const left = Math.round(((paper.left[row] - box.x) / (box.right - box.x)) * w);
      const right = Math.round(((paper.right[row] - box.x) / (box.right - box.x)) * w);
      const line = gray.subarray(y * w, (y + 1) * w);
      const mean = line.subarray(left, right).reduce((a, b) => a + b, 0) / Math.max(1, right - left);
      line.fill(mean, 0, left);
      line.fill(mean, right);
    }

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
  const r = Math.max(8, Math.round(Math.min(w, h) / 40));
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
  // 細長い紙が横向きに写っていれば、文字も横を向いている。上下は読んでみないと分からない
  return { canvas, turns: paper && bw > bh * 1.2 ? [1, 3, 0] : [0, 2] };
}

/** 行の右端にある、金額と思われるひとかたまりを切り出し、横幅を width 倍にする。見つからなければ null */
function cutAmount(source: HTMLCanvasElement, angle: number, line: Line, width: number): HTMLCanvasElement | null {
  const { y0, y1 } = line.bbox;
  const pad = Math.round((y1 - y0) * 0.15);
  const h = y1 - y0 + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, h);
  // Tesseract が傾きを直した後の位置に合わせる
  ctx.translate(source.width / 2, source.height / 2 - (y0 - pad));
  ctx.rotate(angle);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);

  const { data } = ctx.getImageData(0, 0, canvas.width, h);
  const inked = (x: number) => {
    let dark = 0;
    for (let y = pad; y < h - pad; y++) if (data[(y * canvas.width + x) * 4] < 128) dark++;
    return dark > 1;
  };
  let end = 0;
  let start = -1;
  for (let x = Math.min(canvas.width - 1, line.bbox.x1); x >= line.bbox.x0; x--) {
    if (inked(x)) {
      if (!end) end = x + 1;
      start = x;
    } else if (end && start - x > h * 1.2) break; // 広いすき間の左は、見出しや点数
  }
  if (start < 0) return null;

  // 上下の行の切れ端が入らないよう、中央から、文字のない高さまでを使う
  const blank = (y: number) => {
    for (let x = start; x < end; x++) if (data[(y * canvas.width + x) * 4] < 128) return false;
    return true;
  };
  let top = h >> 1;
  let bottom = top + 1;
  while (top > 0 && !blank(top - 1)) top--;
  while (bottom < h && !blank(bottom)) bottom++;

  const cut = document.createElement("canvas");
  cut.width = Math.round((end - start) * width) + h;
  cut.height = h * 2;
  const to = cut.getContext("2d")!;
  to.fillStyle = "white";
  to.fillRect(0, 0, cut.width, cut.height);
  to.drawImage(canvas, start, top, end - start, bottom - top, h / 2, h / 2 + top, cut.width - h, bottom - top);
  return cut;
}

/**
 * 合計だけ横に広い文字で印刷する店があり、そのままでは数字が読めない。
 * 合計の行が読めていなければ、金額の部分だけを普通の幅に縮めて読み直す。
 */
async function rereadTotal(
  worker: Worker,
  source: HTMLCanvasElement,
  page: Page,
  PSM: typeof import("tesseract.js").PSM,
) {
  const lines = page.blocks?.flatMap((b) => b.paragraphs.flatMap((p) => p.lines)) ?? [];
  const line = lines.find((l) => isTotalUnread(l.text));
  if (!line) return page.text;
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: "0123456789,.¥\\" });
  // 幅を少しずつ変えて読み、一番多く出た金額を使う。1回しか出ない金額は当てにしない
  const votes = new Map<string, number>();
  for (const width of [0.5, 0.6, 0.7, 0.85, 1]) {
    const cut = cutAmount(source, page.rotateRadians ?? 0, line, width);
    if (!cut) break;
    const { data } = await worker.recognize(cut);
    const amount = data.text.replace(/[\s,.]/g, "").match(/^[¥\\]*([1-9]\d{2,6})$/)?.[1];
    if (amount) votes.set(amount, (votes.get(amount) ?? 0) + 1);
  }
  const [amount, count] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  return count > 1 ? page.text.replace(line.text.trim(), `合計 ¥${amount}`) : page.text;
}

/** 写真の文字を読み取る。すべて端末の中で処理し、画像はどこにも送信しない */
export async function readText(file: Blob, onProgress: (ratio: number) => void): Promise<string> {
  const { canvas, turns } = await prepare(file).catch(() => {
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
    let best: { page: Page; image: HTMLCanvasElement } | undefined;
    for (const turn of turns) {
      const image = rotate(canvas, turn);
      const { data: page } = await worker.recognize(image, { rotateAuto: true }, { text: true, blocks: true });
      if (!best || page.confidence > best.page.confidence) best = { page, image };
      if (best.page.confidence >= READABLE) break;
    }
    return best ? rereadTotal(worker, best.image, best.page, PSM) : "";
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
