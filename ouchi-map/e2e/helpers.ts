import { expect, type Page } from "@playwright/test";

/** 横向きに撮って「右に90度回して表示する」と記録された、GPS入りの写真を作る */
export async function gpsPhoto(page: Page, color = "#b99874", width = 2400, height = 1800) {
  const base64 = await page.evaluate(
    ([color, w, h]) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const x = c.getContext("2d")!;
      x.fillStyle = color;
      x.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) {
        x.fillStyle = `hsl(${(i * 47) % 360} 60% 50%)`;
        x.fillRect((i * 197) % w, (i * 131) % h, 90, 60);
      }
      return c.toDataURL("image/jpeg", 0.95).split(",")[1]!;
    },
    [color, width, height] as const,
  );
  const jpeg = Buffer.from(base64, "base64");
  // TIFF（ビッグエンディアン）：IFD0 に「向き=6」と「GPS情報の場所」、GPS IFD に緯度の種類と基準日
  const entry = (tag: number, type: number, count: number, value: Buffer) => {
    const b = Buffer.alloc(12);
    b.writeUInt16BE(tag, 0);
    b.writeUInt16BE(type, 2);
    b.writeUInt32BE(count, 4);
    value.copy(b, 8);
    return b;
  };
  const u32 = (n: number) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  const tiff = Buffer.concat([
    Buffer.from("MM\0*", "latin1"), u32(8),
    Buffer.from([0, 2]), entry(0x0112, 3, 1, Buffer.from([0, 6, 0, 0])), entry(0x8825, 4, 1, u32(38)), u32(0),
    Buffer.from([0, 2]), entry(1, 2, 2, Buffer.from("N\0\0\0")), entry(0x1d, 2, 11, u32(68)), u32(0),
    Buffer.from("2026:12:30\0"),
  ]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const size = Buffer.from([(body.length + 2) >> 8, (body.length + 2) & 255]);
  const file = Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), size, body, jpeg.subarray(2)]);
  expect(file.includes("2026:12:30")).toBe(true);
  return { name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: file };
}

export async function choosePlace(page: Page, ...names: string[]) {
  await page.getByRole("button", { name: /場所を選ぶ|変更/ }).click();
  const sheet = page.getByRole("dialog");
  while (await sheet.getByRole("button", { name: "1つ上に戻る" }).isVisible()) await sheet.getByRole("button", { name: "1つ上に戻る" }).click();
  for (const n of names) {
    const existing = sheet.getByRole("listitem").getByRole("button", { name: n });
    if (await existing.isVisible()) await existing.click();
    else {
      await sheet.getByRole("textbox").fill(n);
      await sheet.getByRole("button", { name: "追加", exact: true }).click();
    }
    await expect(sheet.locator("p").first()).toContainText(n);
  }
  await sheet.getByRole("button", { name: /」にする$/ }).click();
}

/** 端末の中（IndexedDB）に保存された写真を取り出す */
export const storedFiles = (page: Page, dbName: string) =>
  page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const rows = await new Promise<{ path: string; data: ArrayBuffer; type: string }[]>((ok) => {
      const r = db.transaction("files").objectStore("files").getAll();
      r.onsuccess = () => ok(r.result);
    });
    db.close();
    return Promise.all(
      rows.map(async (r) => {
        const bitmap = await createImageBitmap(new Blob([r.data], { type: r.type }));
        const text = new TextDecoder("latin1").decode(r.data);
        return {
          path: r.path,
          type: r.type,
          bytes: r.data.byteLength,
          width: bitmap.width,
          height: bitmap.height,
          leaks: /Exif|2026:12:30/.test(text),
        };
      }),
    );
  }, dbName);
