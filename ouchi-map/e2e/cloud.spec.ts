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

test("印・タグ・未整理の写真がクラウドに保存され、別の端末でも見える", async ({ page, browser }) => {
  const email = await newUser();
  await login(page, email);
  await registerTorch(page);
  await page.getByRole("link", { name: "玄関 ＞ 靴箱" }).click();
  await page.getByTestId("add-photo").setInputFiles(await gpsPhoto(page, "#224466"));
  await page.getByRole("link", { name: "靴箱の写真を大きく見る" }).click();
  await page.getByRole("button", { name: "懐中電灯", exact: true }).click();
  await page.getByRole("button", { name: "写真の中の、物がある所を押す" }).click();
  await page.getByRole("button", { name: "懐中電灯の印" }).click();
  await page.getByRole("link", { name: "この物を見る" }).click();
  await page.getByRole("button", { name: "編集" }).click();
  await page.getByLabel(/^タグ/).fill("防災");
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page.getByRole("link", { name: "#防災" })).toBeVisible();
  await page.getByRole("link", { name: "その他" }).click();
  await page.getByRole("link", { name: /未整理/ }).click();
  await page.getByTestId("inbox").setInputFiles(await gpsPhoto(page, "#884422"));
  await expect(page.getByText("1枚を入れました")).toBeVisible();

  const mac = await (await browser.newContext({ bypassCSP: true, baseURL: new URL(page.url()).origin })).newPage();
  await login(mac, email);
  await expect(mac.getByRole("link", { name: "未整理の写真が1枚あります" })).toBeVisible();
  await mac.getByRole("searchbox").fill("防災");
  await mac.getByRole("link", { name: /懐中電灯/ }).click();
  await expect(mac.getByTestId("ring")).toBeVisible();
});

test("ログイン前にQRコードを開いても、ログインするとその場所に着く", async ({ page, browser }) => {
  const email = await newUser();
  await login(page, email);
  await registerTorch(page);
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const user = data.users.find((u) => u.email === email)!;
  const home = await admin.from("household_members").select("household_id").eq("user_id", user.id).single();
  const place = await admin.from("places").select("qr_token").eq("name", "靴箱").eq("household_id", home.data!.household_id).single();
  const other = await (await browser.newContext({ bypassCSP: true, baseURL: new URL(page.url()).origin })).newPage();
  await other.goto(`/q/${place.data!.qr_token}`);
  await other.getByLabel("メールアドレス").fill(email);
  await other.getByLabel("パスワード").fill(password);
  await other.getByRole("button", { name: "ログイン" }).click();
  await expect(other.getByRole("heading", { name: "靴箱" })).toBeVisible();
});

test("SQLの実行を忘れているときは、何をすればよいかを伝える", async ({ page }) => {
  await page.route("**/rest/v1/items*", (r) =>
    r.fulfill({ status: 400, json: { code: "42703", message: "column items.is_favorite does not exist", details: null, hint: null } }),
  );
  await login(page, await newUser());
  await expect(page.getByText(/SQLを、番号の順にすべて実行してください/)).toBeVisible();
});
