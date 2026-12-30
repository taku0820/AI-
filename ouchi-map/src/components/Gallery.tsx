import { useRef, useState } from "react";
import { Link } from "react-router";
import { photosOf, register, trash } from "../lib/actions";
import { prepare } from "../lib/image";
import { getQuality } from "../lib/settings";
import type { Photo as PhotoRow } from "../lib/types";
import { MarkedPhoto } from "./MarkedPhoto";
import { useApp } from "./context";
import { Photo, Sheet } from "./ui";
import { usePins } from "./usePins";

/** 場所か持ち物の写真。追加・代表の変更・削除ができる */
export function Gallery({ owner, alt }: { owner: { place_id: string } | { item_id: string }; alt: string }) {
  const { backend, data, raw, run, readOnly } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, id] = Object.entries(owner)[0] as ["place_id" | "item_id", string];
  const photos = photosOf(data.photos, key, id);
  const cover = photos[0];
  const pins = usePins(cover?.id);
  const selected = photos.find((p) => p.id === open);

  async function add(file: File) {
    setBusy(true);
    await run(async () => void (await register(backend, raw, { photo: { image: await prepare(file, getQuality()), owner } })), "写真を追加しました");
    setBusy(false);
  }
  const makeCover = (photo: PhotoRow) =>
    run(async () => {
      const others = photos.filter((p) => p.is_cover).map((p) => p.id);
      if (others.length) await backend.update("photos", others, { is_cover: false });
      await backend.update("photos", [photo.id], { is_cover: true });
    }, "代表の写真にしました");

  return (
    <section aria-label="写真">
      {cover && key === "place_id" && (
        <Link to={`/photo/${cover.id}`} className="block rounded-xl bg-soft" aria-label={`${alt}の写真を大きく見る`}>
          <MarkedPhoto photo={cover} alt={`${alt}の写真`} pins={pins} imageClass="max-h-[46dvh]" />
          <span className="block p-2 text-center text-sm font-bold text-accent">
            {pins.length ? `印 ${pins.length}個・押して大きく見る` : readOnly ? "押して大きく見る" : "押して、物の位置に印を付ける"}
          </span>
        </Link>
      )}
      {cover && key === "item_id" && (
        <button className="block w-full" onClick={() => setOpen(cover.id)} aria-label={`${alt}の写真を大きく見る`}>
          <Photo photo={cover} size="full" alt={`${alt}の写真`} className="max-h-[46dvh] min-h-40 w-full rounded-xl bg-soft object-contain" />
        </button>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {photos.slice(1).map((p) => {
          const small = <Photo photo={p} size="thumb" alt="" className="size-16 rounded-lg object-cover" />;
          return key === "place_id" ? (
            <Link key={p.id} to={`/photo/${p.id}`} aria-label="別の写真を大きく見る">
              {small}
            </Link>
          ) : (
            <button key={p.id} onClick={() => setOpen(p.id)} aria-label="写真を大きく見る">
              {small}
            </button>
          );
        })}
        {!readOnly && (
          <button className="btn h-16" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "保存中…" : "＋ 写真を追加"}
          </button>
        )}
      </div>
      <input
        ref={input}
        data-testid="add-photo"
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void add(file);
        }}
      />
      {selected && (
        <Sheet title="写真" onClose={() => setOpen(null)}>
          <Photo photo={selected} size="full" alt={`${alt}の写真`} className="max-h-[60dvh] min-h-40 w-full rounded-xl object-contain" />
          {!readOnly && (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button className="btn" disabled={selected === cover} onClick={() => void makeCover(selected).then(() => setOpen(null))}>
                {selected === cover ? "代表の写真です" : "代表にする"}
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  setOpen(null);
                  void run(async () => {
                    await trash(backend, "photos", [selected.id]);
                    return () => backend.update("photos", [selected.id], { deleted_at: null });
                  }, "写真をゴミ箱に入れました");
                }}
              >
                写真を消す
              </button>
            </div>
          )}
        </Sheet>
      )}
    </section>
  );
}
