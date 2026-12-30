import { expect, test } from "@playwright/test";
import { choosePlace, gpsPhoto, storedFiles } from "./helpers";

const problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems.length = 0;
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  await page.goto("/");
});
test.afterEach(() => expect(problems).toEqual([]));

const skipGuide = (page: import("@playwright/test").Page) => page.getByRole("button", { name: "あとで登録する" }).click();

test("はじめてガイドで引き出しを1枚撮ると、すぐ探せる", async ({ page }) => {
  await page.getByLabel("1つ目").fill("はさみ");
  await page.getByLabel("2つ目").fill("爪切り");
  await page.getByRole("button", { name: "次へ" }).click();
  await page.getByTestId("library").setInputFiles(await gpsPhoto(page));
  await expect(page.getByAltText("登録する写真")).toBeVisible();
  await page.getByLabel("入れ物の名前").fill("テレビ台の引き出し");
  await page.getByLabel("爪切り").uncheck();
  await page.getByRole("button", { name: "これで登録する" }).click();
  await expect(page.getByRole("heading", { name: "テレビ台の引き出し" })).toBeVisible();
  await expect(page.getByAltText("テレビ台の引き出しの写真")).toBeVisible();

  await page.getByRole("link", { name: "ホーム" }).click();
  await page.getByRole("searchbox").fill("ハサミ");
  await expect(page.getByText("1件見つかりました")).toBeVisible();
  await expect(page.getByRole("link", { name: /はさみ/ })).toContainText("リビング ＞ テレビ台の引き出し");
  await page.getByRole("searchbox").fill("つめ");
  await page.getByRole("searchbox").fill("爪切り");
  await expect(page.getByRole("link", { name: /爪切り/ })).toContainText("場所はまだ決めていません");
});

test("写真だけで登録でき、位置情報は残らず、向きも正しい", async ({ page }) => {
  await skipGuide(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "撮影" }).click();
  await (await chooser).setFiles(await gpsPhoto(page));
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("heading", { name: "名前なし" })).toBeVisible();

  const files = await storedFiles(page, "ouchi-local");
  expect(files).toHaveLength(2);
  const full = files.find((f) => f.path.endsWith("/full"))!;
  const thumb = files.find((f) => f.path.endsWith("/thumb"))!;
  expect(full).toMatchObject({ type: "image/webp", width: 960, height: 1280, leaks: false });
  expect(thumb).toMatchObject({ width: 225, height: 300, leaks: false });
  expect(full.bytes).toBeLessThanOrEqual(200_000);
  expect(thumb.bytes).toBeLessThanOrEqual(20_000);
});

test("WebPを書き出せない端末では、JPEGで保存する", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb, type, q) {
      return original.call(this, cb, type === "image/webp" ? "image/png" : type, q);
    };
  });
  await page.reload();
  await skipGuide(page);
  await page.getByRole("button", { name: "撮影" }).click();
  await page.getByTestId("library").setInputFiles(await gpsPhoto(page));
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("heading", { name: "名前なし" })).toBeVisible();
  const files = await storedFiles(page, "ouchi-local");
  expect(files.map((f) => f.type)).toEqual(["image/jpeg", "image/jpeg"]);
  expect(files.every((f) => !f.leaks)).toBe(true);
  expect(files.find((f) => f.path.endsWith("/full"))!.bytes).toBeLessThanOrEqual(200_000);
});

test("収納の写真でまとめて登録し、移動・削除・元に戻す・完全に消す", async ({ page }) => {
  await skipGuide(page);
  await page.getByRole("button", { name: "撮影" }).click();
  const photo = await gpsPhoto(page);
  await page.getByTestId("library").setInputFiles(photo);
  await page.getByText("収納の中（引き出し・棚など）").click();
  await expect(page.getByRole("button", { name: "保存する" })).toBeDisabled();
  await choosePlace(page, "キッチン", "引き出し1段目");
  await page.getByLabel("入っている物").fill("おたま、しゃもじ、ラップ");
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("heading", { name: "入っている物（3点）" })).toBeVisible();

  expect(await page.evaluate(() => scrollY)).toBe(0);

  // 同じ写真を選ぶと知らせる
  await page.getByRole("button", { name: "撮影" }).click();
  await page.getByTestId("library").setInputFiles(photo);
  await expect(page.getByText("同じ写真がすでに登録されています")).toBeVisible();

  // 移動して、元に戻す
  await page.getByRole("link", { name: "持ち物" }).click();
  await page.getByRole("link", { name: /ラップ/ }).click();
  await page.getByRole("button", { name: "移動", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "1つ上に戻る" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "に移動する" }).click();
  await expect(page.getByRole("link", { name: "キッチン", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByRole("link", { name: "キッチン ＞ 引き出し1段目", exact: true })).toBeVisible();

  // 中身のある場所は、移動先を選んでから消える
  await page.getByRole("link", { name: "キッチン ＞ 引き出し1段目", exact: true }).click();
  await page.getByRole("button", { name: "消す", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "に中身を移して消す" }).click();
  await expect(page.getByRole("heading", { name: "キッチン" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "入っている物（3点）" })).toBeVisible();

  // ゴミ箱から完全に消すと、写真のファイルもなくなる
  await page.getByRole("link", { name: "その他" }).click();
  await page.getByRole("link", { name: "ゴミ箱（1件）" }).click();
  await page.getByRole("button", { name: "完全に消す" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "完全に消す" }).click();
  await expect(page.getByText("ゴミ箱は空です")).toBeVisible();
  expect(await storedFiles(page, "ouchi-local")).toEqual([]);
});

test("書き出したバックアップを、別のブラウザに写真ごと戻せる", async ({ page, browser }) => {
  await skipGuide(page);
  await page.getByRole("button", { name: "撮影" }).click();
  await page.getByTestId("library").setInputFiles(await gpsPhoto(page));
  await choosePlace(page, "玄関");
  await page.getByLabel("名前").fill("懐中電灯");
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("heading", { name: "懐中電灯" })).toBeVisible();
  await page.getByRole("link", { name: "その他" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /写真も書き出す/ }).click();
  const path = await (await download).path();

  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const other = await context.newPage();
  await other.goto("/");
  await skipGuide(other);
  await other.getByRole("link", { name: "その他" }).click();
  await other.getByTestId("backup").setInputFiles(path);
  await expect(other.getByRole("dialog")).toContainText("場所 1か所・持ち物 1点・写真 1枚");
  await other.getByRole("button", { name: "足りない物を足す" }).click();
  await expect(other.getByText("復元しました")).toBeVisible();
  await other.getByRole("link", { name: "持ち物" }).click();
  await other.getByRole("link", { name: /懐中電灯/ }).click();
  await expect(other.getByAltText("懐中電灯の写真")).toBeVisible();
  await context.close();
});

test("写真でないファイルは断り、選び直せる", async ({ page }) => {
  await skipGuide(page);
  await page.getByRole("button", { name: "撮影" }).click();
  await page.getByTestId("library").setInputFiles({ name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("これは写真ではない") });
  await expect(page.getByRole("alert")).toContainText("読み込めませんでした");
  await expect(page.getByRole("button", { name: "保存する" })).toBeDisabled();
  problems.length = 0;
});

test("画面が横にはみ出さず、ダークモードにできる", async ({ page }) => {
  await skipGuide(page);
  for (const path of ["/", "/map", "/items", "/register", "/settings", "/trash", "/guide"]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
  }
  await page.goto("/settings");
  await page.getByText("暗い", { exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
