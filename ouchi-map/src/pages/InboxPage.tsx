import { useRef, useState } from "react";
import { Link } from "react-router";
import { useApp } from "../components/context";
import { Photo } from "../components/ui";
import { inboxPhotos, register } from "../lib/actions";
import { prepare } from "../lib/image";
import { getQuality } from "../lib/settings";
import { errorText } from "../lib/util";

/** 場所も名前も決めずに入れておいた写真 */
export function InboxPage() {
  const { backend, data, raw, notify, reload, readOnly } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const photos = inboxPhotos(data);

  async function add(files: File[]) {
    const known = new Set(raw.photos.map((p) => p.content_hash).filter(Boolean));
    let current = raw;
    let saved = 0;
    let same = 0;
    const errors: string[] = [];
    for (const [i, file] of files.entries()) {
      setProgress(`${i + 1} / ${files.length}枚を保存中…`);
      try {
        const image = await prepare(file, getQuality());
        if (image.hash && known.has(image.hash)) {
          same++;
          continue;
        }
        const row = await register(backend, current, { photo: { image, owner: {} } });
        if (row) current = { ...current, photos: [...current.photos, row] };
        if (image.hash) known.add(image.hash);
        saved++;
      } catch (e) {
        errors.push(errorText(e));
      }
    }
    await reload();
    setProgress(null);
    const skipped = same ? `（同じ写真${same}枚は省きました）` : "";
    if (errors.length) notify(`${saved}枚を保存し、${errors.length}枚は保存できませんでした：${errors[0]}`, true);
    else notify(`${saved}枚を入れました${skipped}`);
  }

  return (
    <>
      <h1 className="text-2xl font-bold">未整理ボックス</h1>
      <p className="mt-1 text-sub">とりあえず撮った写真を入れておく所です。写真を押すと、場所や名前を付けられます。</p>
      {!readOnly && (
        <button className="btn btn-main mt-4 w-full" disabled={progress !== null} onClick={() => input.current?.click()}>
          {progress ?? "写真をまとめて入れる"}
        </button>
      )}
      <input
        ref={input}
        data-testid="inbox"
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void add(files);
        }}
      />
      {photos.length ? (
        <>
          <h2 className="heading">{photos.length}枚</h2>
          <ul className="grid grid-cols-3 gap-2 md:grid-cols-4">
            {photos.slice(0, 60).map((p, i) => (
              <li key={p.id}>
                <Link to={`/register?photo=${p.id}`} aria-label={`未整理の写真 ${i + 1}枚目を整理する`}>
                  <Photo photo={p} size="thumb" alt="" className="aspect-square w-full rounded-lg object-cover" />
                </Link>
              </li>
            ))}
          </ul>
          {photos.length > 60 && <p className="mt-3 text-sm text-sub">古い順に60枚を表示しています。</p>}
        </>
      ) : (
        <p className="mt-6 text-sub">未整理の写真はありません。</p>
      )}
    </>
  );
}
