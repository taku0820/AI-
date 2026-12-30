import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { choosePlace, gpsPhoto, storedFiles } from "./helpers";

const admin = createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_SECRET!, { auth: { persistSession: false } });
const password: string = randomUUID();

async function newUser() {
  const email = `${randomUUID()}@example.com`;
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  expect(error).toBeNull();
  return email;
}
async function login(page: Page, email: string, pass = password) {
  await page.goto("/");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill(pass);
  await page.getByRole("button", { name: "ログイン" }).click();
}
async function registerTorch(page: Page) {
  await page.getByRole("button", { name: "あとで登録する" }).click();
  await page.getByRole("button", { name: "撮影" }).click();
  await page.getByTestId("library").setInputFiles(await gpsPhoto(page));
  await choosePlace(page, "玄関", "靴箱");
  await page.getByLabel("名前").fill("懐中電灯");
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("heading", { name: "懐中電灯" })).toBeVisible();
}

test("パスワードが違うとログインできない", async ({ page }) => {
  await login(page, await newUser(), "wrong-password");
  await expect(page.getByRole("alert")).toContainText("違います");
});

test("別の端末でも見え、別の家族からは見えない", async ({ page, browser }) => {
  const email = await newUser();
  await login(page, email);
  await registerTorch(page);
  const itemUrl = page.url();
  const [file] = await storedFiles(page, "ouchi-cache");
  expect(file!.leaks).toBe(false);

  const mac = await (await browser.newContext({ bypassCSP: true, baseURL: new URL(itemUrl).origin })).newPage();
  await login(mac, email);
  await mac.getByRole("searchbox").fill("カイチュウ");
  await mac.getByRole("searchbox").fill("懐中");
  await mac.getByRole("link", { name: /懐中電灯/ }).click();
  await expect(mac.getByAltText("懐中電灯の写真")).toBeVisible();
  await expect(mac.getByText("玄関 ＞ 靴箱")).toBeVisible();

  // Mac で名前を変えると、スマホの画面に戻ったときに反映される
  await mac.getByRole("button", { name: "編集" }).click();
  await mac.getByLabel("名前").fill("大きい懐中電灯");
  await mac.getByRole("button", { name: "保存する" }).click();
  await expect(mac.getByRole("heading", { name: "大きい懐中電灯" })).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "大きい懐中電灯" })).toBeVisible();

  const stranger = await (await browser.newContext({ bypassCSP: true, baseURL: new URL(itemUrl).origin })).newPage();
  await login(stranger, await newUser());
  await expect(stranger.getByRole("heading", { name: "よく探す物は何ですか？" })).toBeVisible();
  await stranger.goto(itemUrl);
  await expect(stranger.getByText("この持ち物は見つかりません")).toBeVisible();

  // 写真のURLを知っていても、ログインなしでは開けない
  const url = `${process.env.TEST_SUPABASE_URL}/storage/v1/object`;
  for (const kind of ["public/", ""]) expect((await page.request.get(`${url}/${kind}ouchi-photos/${file!.path}`)).ok()).toBe(false);
});

test("圏外でも開いて探せ、登録は止まり、つながると戻る", async ({ page, context }) => {
  await login(page, await newUser());
  await registerTorch(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/");
  await expect(page.getByRole("link", { name: /懐中電灯/ })).toBeVisible();

  await context.setOffline(true);
  await page.goto("/");
  await expect(page.getByText("時点の内容を表示しています")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("searchbox").fill("懐中電灯");
  await page.getByRole("link", { name: /懐中電灯/ }).click();
  await expect(page.getByAltText("懐中電灯の写真")).toBeVisible();
  await expect(page.getByRole("button", { name: "編集" })).toBeHidden();
  await page.getByRole("button", { name: "撮影" }).click();
  await expect(page.getByRole("alert")).toContainText("見るだけ");

  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "編集" })).toBeVisible({ timeout: 15_000 });
});

test("保存の途中で通信が切れても、写真と入力が残って保存し直せる", async ({ page }) => {
  await login(page, await newUser());
  await page.getByRole("button", { name: "あとで登録する" }).click();
  await page.getByRole("button", { name: "撮影" }).click();
  await page.getByTestId("library").setInputFiles(await gpsPhoto(page));
  await page.getByLabel("名前").fill("電池");
  await page.route("**/rest/v1/photos*", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("alert")).toContainText("通信できない");
  await expect(page.getByLabel("名前")).toHaveValue("電池");
  await page.unroute("**/rest/v1/photos*");
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("heading", { name: "電池" })).toBeVisible();
  await page.getByRole("link", { name: "持ち物" }).click();
  await expect(page.getByRole("link", { name: /電池/ })).toHaveCount(1);
});

test("完全に消すとクラウドの写真も消え、ログアウトすると端末の控えも消える", async ({ page }) => {
  await login(page, await newUser());
  await registerTorch(page);
  const full = (await storedFiles(page, "ouchi-cache")).find((f) => f.path.endsWith("/full"))!;
  const exists = async () => (await admin.storage.from("ouchi-photos").download(full.path)).error === null;
  expect(await exists()).toBe(true);
  await page.getByRole("button", { name: "消す", exact: true }).click();
  await page.getByRole("link", { name: "その他" }).click();
  await page.getByRole("link", { name: "ゴミ箱（1件）" }).click();
  await page.getByRole("button", { name: "完全に消す" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "完全に消す" }).click();
  await expect(page.getByText("ゴミ箱は空です")).toBeVisible();
  expect(await exists()).toBe(false);

  await page.getByRole("link", { name: "その他" }).click();
  await page.getByRole("button", { name: "保存に失敗して残ったファイルを掃除する" }).click();
  await expect(page.getByText("不要なファイルはありませんでした")).toBeVisible();
  await page.getByRole("button", { name: "ログアウト" }).click();
  await page.getByRole("button", { name: "ログアウトする" }).click();
  await expect(page.getByLabel("メールアドレス")).toBeVisible();
  expect(await storedFiles(page, "ouchi-cache")).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("ouchi-auth"))).toBeNull();
});
