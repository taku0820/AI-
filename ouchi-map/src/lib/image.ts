import { sha256 } from "./util";

export type Quality = "light" | "standard" | "high";

export const QUALITIES: Record<Quality, { label: string; hint: string; edge: number; maxBytes: number }> = {
  light: { label: "容量優先", hint: "1枚 約100KBまで", edge: 1280, maxBytes: 100_000 },
  standard: { label: "標準", hint: "1枚 約200KBまで", edge: 1280, maxBytes: 200_000 },
  high: { label: "高画質", hint: "1枚 約500KBまで。小さい文字向け", edge: 1920, maxBytes: 500_000 },
};
const THUMB = { edge: 300, maxBytes: 20_000 };

export type Prepared = { full: Blob; thumb: Blob; hash: string | null };

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  const url = URL.createObjectURL(file);
  try {
    // img 要素は撮影時の向き（Exif）をどの端末でも反映する
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("この写真は読み込めませんでした。別の写真か、JPEG・PNG形式で試してください");
  }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("写真を圧縮できませんでした"))), type, quality),
  );

/** WebP を書き出せない端末（iPhone など）は黙って PNG を返すため、形式を確かめて JPEG に切り替える */
export async function encode(canvas: HTMLCanvasElement, maxBytes: number): Promise<Blob> {
  let type = "image/webp";
  let last: Blob | null = null;
  for (const q of [0.82, 0.72, 0.62, 0.5, 0.4]) {
    let blob = await toBlob(canvas, type, q);
    if (blob.type !== type) {
      type = "image/jpeg";
      blob = await toBlob(canvas, type, q);
    }
    last = blob;
    if (blob.size <= maxBytes) break;
  }
  return last!;
}

/** 描き直した画像だけを保存するので、位置情報などの撮影情報（Exif）は残らない */
export async function prepare(file: Blob, quality: Quality): Promise<Prepared> {
  const image = await decode(file);
  try {
    const draw = async (edge: number, maxBytes: number) => {
      const scale = Math.min(1, edge / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("写真を処理できませんでした。ほかのアプリを閉じてから試してください");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height);
      const blob = await encode(canvas, maxBytes);
      // iPhone は使い終わった canvas のメモリをすぐ返さないため、明示的に空にする
      canvas.width = canvas.height = 0;
      return blob;
    };
    const { edge, maxBytes } = QUALITIES[quality];
    const full = await draw(edge, maxBytes);
    const thumb = await draw(THUMB.edge, THUMB.maxBytes);
    return { full, thumb, hash: await sha256(full) };
  } finally {
    image.close();
  }
}
