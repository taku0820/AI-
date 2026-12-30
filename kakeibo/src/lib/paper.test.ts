import { expect, it } from "vitest";
import { findPaper } from "./paper";

const W = 60;
const H = 80;
/** 背景と、x が 20〜39・y が 10〜69 の紙を描く */
const photo = (background: (x: number, y: number) => number, paper = 220) =>
  Array.from({ length: W * H }, (_, i) => {
    const [x, y] = [i % W, Math.floor(i / W)];
    return x >= 20 && x < 40 && y >= 10 && y < 70 ? paper : background(x, y);
  });

it("暗い机の上の紙を見つけ、離れた所の反射は無視する", () => {
  const p = findPaper(
    photo((x, y) => (x > 50 && y < 5 ? 250 : 40 + ((x * y) % 20))),
    W,
    H,
  )!;
  expect([p.top, p.bottom]).toEqual([10, 69]);
  expect(p.left.every((x) => x === 21) && p.right.every((x) => x === 38)).toBe(true);
});
it("印刷で端が欠けて見えても、紙の幅を保つ", () => {
  const image = photo(() => 40);
  for (let x = 20; x < 30; x++) image[40 * W + x] = 50;
  expect(findPaper(image, W, H)!.left[30]).toBe(21);
});
it("紙と同じくらい明るいタオルの上でも、なめらかさの違いで紙を見つける", () => {
  const p = findPaper(
    photo((x, y) => ((x + y) % 2 ? 235 : 190)),
    W,
    H,
  )!;
  expect([p.top, p.bottom]).toEqual([10, 69]);
  expect(Math.min(...p.left)).toBe(21);
});
it("白い机・無地・小さな反射だけの写真では、紙を切り出さない", () => {
  expect(
    findPaper(
      photo(() => 200),
      W,
      H,
    ),
  ).toBeNull();
  expect(
    findPaper(
      photo(() => 220),
      W,
      H,
    ),
  ).toBeNull();
  expect(
    findPaper(
      Array.from({ length: W * H }, (_, i) => (i < 20 ? 250 : 40)),
      W,
      H,
    ),
  ).toBeNull();
});
