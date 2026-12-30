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

/** 折れ線の、右に引っ込んでいる所をまっすぐにならす（凸包の片側） */
function fillDents(edge: number[]): number[] {
  const corners: number[] = [];
  for (let i = 0; i < edge.length; i++) {
    while (corners.length > 1) {
      const [a, b] = corners.slice(-2);
      if ((edge[b] - edge[a]) * (i - a) < (edge[i] - edge[a]) * (b - a)) break;
      corners.pop();
    }
    corners.push(i);
  }
  const result = [...edge];
  for (let n = 1; n < corners.length; n++) {
    const [a, b] = [corners[n - 1], corners[n]];
    for (let i = a; i <= b; i++) result[i] = edge[a] + ((edge[b] - edge[a]) * (i - a)) / (b - a);
  }
  return result;
}

/** 隣との明るさの差がこの割合より小さければ「なめらか」とみなす */
const FLAT = 0.03;

/**
 * 写真の中の一番大きな、明るくてなめらかなかたまりを、レシートの紙とみなして返す。
 * 布や木目のような背景は、紙と同じくらい明るくても、ざらざらしているので区別できる。
 * 白くてなめらかな机の上などで区別できないときは null（写真全体をそのまま読む）。
 */
export function findPaper(gray: ArrayLike<number>, w: number, h: number): Paper | null {
  const { level, contrast } = threshold(gray);
  // 明暗の差が小さい写真では、明るさは当てにせず、なめらかさだけで見分ける
  const darkest = contrast < 1.4 ? -1 : level;
  const isPaper = (i: number) => {
    const v = gray[i];
    const right = i % w < w - 1 ? gray[i + 1] : v;
    const below = i + w < w * h ? gray[i + w] : v;
    return v > darkest && Math.max(Math.abs(v - right), Math.abs(v - below)) < Math.max(v, 1) * FLAT;
  };

  const seen = new Uint8Array(w * h);
  let paper: number[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !isPaper(start)) continue;
    const area = [start];
    seen[start] = 1;
    for (let n = 0; n < area.length; n++) {
      const i = area[n];
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < seen.length && !seen[j] && isPaper(j)) {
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
  if (paper.length < w * h * 0.03 || paper.length < width * (bottom - top) * 0.25) return null;
  // 写真のほぼ全体なら、背景と区別できていない
  if (width > w * 0.95 && bottom - top > h * 0.95) return null;

  // 端に印刷された文字の所で紙が欠けて見えることがあるので、輪ゴムをかけるように、へこみを埋める。
  // 紙のふちは黒い線になって残りやすいので、1画素だけ内側にする
  return {
    top,
    bottom,
    left: fillDents(min.slice(top, bottom)).map((x) => x + 1),
    right: fillDents(max.slice(top, bottom).map((x) => -x)).map((x) => -x - 1),
  };
}
