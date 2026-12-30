import { expect, test } from "@playwright/test";
import { choosePlace, gpsPhoto, storedFiles } from "./helpers";
import { qrPath } from "../src/lib/qr";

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
  await expect(other.getByRole("dialog")).toContainText("場所 1か所・持ち物 1点・写真 1枚・印 0個");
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
  for (const path of ["/", "/map", "/items", "/register", "/settings", "/trash", "/guide", "/inbox", "/qr"]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
  }
  await page.goto("/settings");
  await page.getByText("暗い", { exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

/** 収納の写真と中身を登録し、その場所の画面を開いた状態にする */
async function storage(page: import("@playwright/test").Page, names: string, ...place: string[]) {
  await page.getByRole("button", { name: "撮影" }).click();
  await page.getByTestId("library").setInputFiles(await gpsPhoto(page));
  await page.getByText("収納の中（引き出し・棚など）").click();
  await choosePlace(page, ...place);
  await page.getByLabel("入っている物").fill(names);
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("heading", { name: place.at(-1)!, exact: true })).toBeVisible();
}

test("写真の中に印を付け、持ち物の画面で位置がわかる", async ({ page }) => {
  await skipGuide(page);
  await storage(page, "のり", "机", "引き出し");
  await page.getByRole("link", { name: "引き出しの写真を大きく見る" }).click();
  const photo = page.getByRole("button", { name: "写真の中の、物がある所を押す" });
  await expect(page.getByAltText("引き出しの写真")).toBeVisible();
  const box = (await photo.boundingBox())!;
  await photo.click({ position: { x: box.width * 0.25, y: box.height * 0.5 } });
  await page.getByLabel("物の名前").fill("はさみ");
  await page.getByRole("button", { name: "登録", exact: true }).click();
  const pin = page.getByRole("button", { name: "はさみの印" });
  await expect(pin).toBeVisible();
  const at = (await pin.boundingBox())!;
  const now = (await photo.boundingBox())!;
  expect(Math.abs((at.x + at.width / 2 - now.x) / now.width - 0.25)).toBeLessThan(0.01);
  expect(Math.abs((at.y + at.height / 2 - now.y) / now.height - 0.5)).toBeLessThan(0.01);

  // 登録済みの物は、選んでから写真を押す
  await page.getByRole("button", { name: "のり", exact: true }).click();
  await photo.click({ position: { x: box.width * 0.8, y: box.height * 0.3 } });
  await expect(page.getByRole("button", { name: "のりの印" })).toBeVisible();
  await expect(page.getByText("まだ印のない物")).toBeHidden();

  await pin.click();
  await page.getByRole("button", { name: "印を消す" }).click();
  await expect(pin).toBeHidden();
  await page.getByRole("button", { name: "元に戻す" }).click();
  await pin.click();
  await page.getByRole("link", { name: "この物を見る" }).click();
  await expect(page.getByTestId("ring")).toBeVisible();

  // 移動すると印は消え、元に戻すとまた出る
  await page.getByRole("button", { name: "移動", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "1つ上に戻る" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "に移動する" }).click();
  await expect(page.getByTestId("ring")).toBeHidden();
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByTestId("ring")).toBeVisible();
});

test("印刷したQRコードをカメラで読むと、その場所が開く", async ({ page }) => {
  await skipGuide(page);
  await storage(page, "電池", "押し入れ");
  await page.getByRole("link", { name: "QRコードを印刷" }).click();
  const label = page.getByRole("img", { name: "押し入れのQRコード" });
  await expect(label).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "印刷する" })).toBeHidden();
  await expect(page.getByRole("navigation")).toBeHidden();
  // 印刷される見た目のQRコードを、偽のカメラに写す。上に何か重なっていれば読めない
  const shot = `data:image/png;base64,${(await label.screenshot()).toString("base64")}`;
  await page.emulateMedia({ media: null });
  await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const x = c.getContext("2d")!;
    setInterval(() => {
      x.fillStyle = "#998877";
      x.fillRect(0, 0, 640, 480);
      x.drawImage(img, 180, 100, 280, 280);
    }, 50);
    navigator.mediaDevices.getUserMedia = () => Promise.resolve(c.captureStream(20));
  }, shot);
  await page.getByRole("link", { name: "ホーム" }).click();
  await page.getByRole("link", { name: "QRを読む" }).click();
  await expect(page.getByRole("heading", { name: "押し入れ" })).toBeVisible();
});

test("カメラが使えないときは写真から読め、知らないQRコードでは移動しない", async ({ page }) => {
  await skipGuide(page);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("", "NotAllowedError"));
  });
  await page.getByRole("link", { name: "QRを読む" }).click();
  await expect(page.getByRole("alert")).toContainText("許可されていません");
  const { size, d } = qrPath("https://evil.example.com/");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 ${size} ${size}"><path fill="#fff" d="M0 0h99v99H0z"/><path d="${d}"/></svg>`;
  await page.getByTestId("qr-photo").setInputFiles({ name: "q.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await expect(page.getByText("おうちMAPのQRコードが見つかりませんでした")).toBeVisible();
  await expect(page).toHaveURL(/\/scan$/);
  await page.goto("/q/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "場所が見つかりません" })).toBeVisible();
});

test("未整理ボックスにまとめて入れ、1枚ずつ整理する", async ({ page }) => {
  await skipGuide(page);
  await page.goto("/inbox");
  const [a, b] = [await gpsPhoto(page), await gpsPhoto(page, "#336699")];
  await page.getByTestId("inbox").setInputFiles([a, b, a]);
  await expect(page.getByText("2枚を入れました（同じ写真1枚は省きました）")).toBeVisible();
  await page.getByRole("link", { name: "ホーム" }).click();
  await page.getByRole("link", { name: "未整理の写真が2枚あります" }).click();
  await page.getByRole("link", { name: /1枚目を整理する/ }).click();
  await page.getByLabel("名前").fill("アルバム");
  await page.getByRole("button", { name: "保存して、次の写真へ" }).click();
  await expect(page.getByLabel("名前")).toHaveValue("");
  await page.getByLabel("名前").fill("花びん");
  await page.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(page.getByText("未整理の写真はありません")).toBeVisible();
  await page.getByRole("link", { name: "持ち物" }).click();
  await expect(page.getByRole("link", { name: /アルバム|花びん/ })).toHaveCount(2);
});

test("お気に入り・タグ・別の呼び名・最近探した物", async ({ page }) => {
  await skipGuide(page);
  await storage(page, "鋏", "棚");
  await page.getByRole("link", { name: /鋏/ }).click();
  await page.getByRole("button", { name: "お気に入り" }).click();
  await expect(page.getByRole("button", { name: "お気に入り" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "編集" }).click();
  await page.getByLabel(/^タグ/).fill("文房具、工作");
  await page.getByLabel(/^別の呼び名/).fill("ちょきちょき");
  await page.getByRole("button", { name: "保存する" }).click();
  await page.getByRole("link", { name: "#工作" }).click();
  await expect(page.getByRole("link", { name: /鋏/ })).toHaveCount(1);

  await page.getByRole("link", { name: "ホーム" }).click();
  await expect(page.getByRole("heading", { name: "お気に入り" })).toBeVisible();
  for (const word of ["はさみ", "ちょき"]) {
    await page.getByRole("searchbox").fill(word);
    await expect(page.getByText("1件見つかりました")).toBeVisible();
  }
  await page.getByRole("link", { name: /鋏/ }).click();
  await page.getByRole("link", { name: "ホーム" }).click();
  await page.getByRole("searchbox").fill("");
  await expect(page.getByRole("heading", { name: "最近探した物" })).toBeVisible();
});

test("選んでまとめて移動し、元に戻す", async ({ page }) => {
  await skipGuide(page);
  await storage(page, "皿、コップ、箸", "台所", "食器棚");
  await page.getByRole("button", { name: "選んでまとめて操作" }).click();
  await page.getByRole("button", { name: "すべて選ぶ（3点）" }).click();
  await page.getByLabel(/箸/).uncheck();
  await page.getByRole("group", { name: "選んだ物の操作" }).getByRole("button", { name: "移動" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "1つ上に戻る" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "に移動する" }).click();
  await expect(page.getByRole("heading", { name: "入っている物（1点）" })).toBeVisible();
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByRole("heading", { name: "入っている物（3点）" })).toBeVisible();
});

test("部屋から中の場所へ進んでも、同じボタンが二重に出ない", async ({ page }) => {
  await skipGuide(page);
  await storage(page, "皿", "台所");
  await page.getByPlaceholder(/新しい場所/).fill("食器棚");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await page.getByRole("link", { name: /食器棚/ }).click();
  await expect(page.getByRole("heading", { name: "食器棚" })).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ 写真を追加" })).toHaveCount(1);
  await page.getByRole("link", { name: "台所" }).click();
  await expect(page.getByRole("heading", { name: "台所" })).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ 写真を追加" })).toHaveCount(1);
  await expect(page.getByRole("link", { name: /皿/ })).toHaveCount(1);
});
