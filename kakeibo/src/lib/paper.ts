/** 縮小した白黒画像の中で見つけた紙の範囲。left[i] と right[i] は、top + i 行目の紙の左端と右端（右端は含まない） */
export type Paper = { top: number; bottom: number; left: number[]; right: number[] };

/** 明るい所と暗い所を最もよく分ける明るさを求める（大津の二値化） */
function threshold(gray: ArrayLike<number>): { level: number; contrast: number } {
  const histogram = new Array<number>(256).fill(0);
  let total = 0;
  for (let i = 0; i < gray.length; i++) {
    const v = Math.max(0, Math.min(255, Math.round(gray[i])));
    histogram[v]++;
    total += v;
  }
  let best = { score: -1, level: 0, contrast: 1 };
  let count = 0;
  let sum = 0;
  for (let level = 0; level < 255; level++) {
    count += histogram[level];
    sum += level * histogram[level];
    const rest = gray.length - count;
    if (!count || !rest) continue;
    const dark = sum / count;
    const bright = (total - sum) / rest;
    const score = count * rest * (bright - dark) ** 2;
    if (score > best.score) best = { score, level, contrast: bright / Math.max(dark, 1) };
  }
  return best;
}

/**
 * 写真の中の一番大きな明るいかたまりを、レシートの紙とみなして返す。
 * 白い机の上などで紙と背景を区別できないときは null（写真全体をそのまま読む）。
 */
export function findPaper(gray: ArrayLike<number>, w: number, h: number): Paper | null {
  const { level, contrast } = threshold(gray);
  if (contrast < 1.4) return null;

  const seen = new Uint8Array(w * h);
  let paper: number[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || gray[start] <= level) continue;
    const area = [start];
    seen[start] = 1;
    for (let n = 0; n < area.length; n++) {
      const i = area[n];
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < seen.length && !seen[j] && gray[j] > level) {
          seen[j] = 1;
          area.push(j);
        }
    }
    if (area.length > paper.length) paper = area;
  }

  let top = h;
  let bottom = 0;
  const min = new Array<number>(h).fill(w);
  const max = new Array<number>(h).fill(0);
  for (const i of paper) {
    const x = i % w;
    const y = (i - x) / w;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
    min[y] = Math.min(min[y], x);
    max[y] = Math.max(max[y], x + 1);
  }
  // 小さすぎるもの（光の反射など）や、すき間だらけのもの（紙ではない模様）は使わない
  const width = Math.max(...max) - Math.min(...min);
  if (paper.length < w * h * 0.05 || paper.length < width * (bottom - top) * 0.4) return null;

  // 端に印刷された文字で紙が欠けて見えることがあるので、上下の行も見て広いほうに合わせる
  const near = Math.max(2, Math.round(h / 60));
  const range = (y: number) => [Math.max(top, y - near), Math.min(bottom, y + near + 1)] as const;
  const rows = Array.from({ length: bottom - top }, (_, i) => range(top + i));
  return {
    top,
    bottom,
    // 紙のふちは黒い線になって残りやすいので、1画素だけ内側にする
    left: rows.map(([a, b]) => Math.min(...min.slice(a, b)) + 1),
    right: rows.map(([a, b]) => Math.max(...max.slice(a, b)) - 1),
  };
}
