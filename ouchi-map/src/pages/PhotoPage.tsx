import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { MarkedPhoto } from "../components/MarkedPhoto";
import { useApp } from "../components/context";
import { Breadcrumbs, Sheet } from "../components/ui";
import { usePins } from "../components/usePins";
import { addMarker, trash } from "../lib/actions";
import type { Item } from "../lib/types";

/** 収納の写真を大きく見て、物の位置に印を付ける */
export function PhotoPage() {
  const { id = "" } = useParams();
  const { backend, data, run, readOnly } = useApp();
  const navigate = useNavigate();
  const pins = usePins(id);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** 次に押した所へ印を付ける物。すでに印があれば位置を直す */
  const [placing, setPlacing] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);

  const photo = data.photos.find((p) => p.id === id);
  const place = data.places.find((p) => p.id === photo?.place_id);
  if (!photo || !place) return <p>この写真は見つかりません。消されたか、別の家の写真です。</p>;

  const marked = new Set(pins.map((p) => p.itemId));
  const unmarked = data.items.filter((i) => i.place_id === place.id && !marked.has(i.id));
  const pin = pins.find((p) => p.id === selected);
  const covers = data.photos.filter((p) => p.place_id === place.id && p.is_cover).map((p) => p.id);

  async function put(at: { x: number; y: number }, target: { item: Item } | { name: string }) {
    if (busy) return;
    setBusy(true);
    const existing = "item" in target ? pins.find((p) => p.itemId === target.item.id) : undefined;
    const ok = await run(
      () => (existing ? backend.update("markers", [existing.id], at) : addMarker(backend, photo!, at, target)),
      existing ? "印を動かしました" : "印を付けました",
    );
    setBusy(false);
    if (!ok) return;
    setPoint(null);
    setPlacing(null);
  }

  function addNew(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name")).trim();
    if (!name || !point) return;
    // 同じ場所に同じ名前の物があれば、二重に登録せず、その物に印を付ける
    const same = unmarked.find((i) => i.name === name);
    void put(point, same ? { item: same } : { name });
  }

  return (
    <>
      <Breadcrumbs id={place.id} />
      <h1 className="mb-1 text-2xl font-bold">{place.name}の写真</h1>
      {!readOnly && (
        <p role="status" className="mb-3 text-sm text-sub">
          {placing ? `「${placing.name || "名前なし"}」がある所を押してください` : "物がある所を押すと、印を付けられます"}
          {placing && (
            <button className="ml-3 min-h-11 font-bold text-accent underline" onClick={() => setPlacing(null)}>
              やめる
            </button>
          )}
        </p>
      )}
      <MarkedPhoto
        photo={photo}
        alt={`${place.name}の写真`}
        pins={pins}
        onPin={placing ? undefined : setSelected}
        onPoint={readOnly ? undefined : (at) => (placing ? void put(at, { item: placing }) : setPoint(at))}
      />

      {unmarked.length > 0 && !readOnly && (
        <>
          <h2 className="heading">まだ印のない物</h2>
          <div className="flex flex-wrap gap-2">
            {unmarked.slice(0, 40).map((i) => (
              <button key={i.id} className="chip" aria-pressed={placing?.id === i.id} onClick={() => setPlacing(i)}>
                {i.name || "名前なし"}
              </button>
            ))}
          </div>
        </>
      )}

      {!readOnly && (
        <div className="mt-8 grid grid-cols-2 gap-3">
          <button
            className="btn"
            disabled={photo.is_cover}
            onClick={() =>
              void run(async () => {
                if (covers.length) await backend.update("photos", covers, { is_cover: false });
                await backend.update("photos", [id], { is_cover: true });
              }, "代表の写真にしました")
            }
          >
            {photo.is_cover ? "代表の写真です" : "代表にする"}
          </button>
          <button
            className="btn btn-danger"
            onClick={() =>
              void run(async () => {
                await trash(backend, "photos", [id]);
                return () => backend.update("photos", [id], { deleted_at: null });
              }, "写真をゴミ箱に入れました").then((ok) => ok && navigate(`/place/${place.id}`, { replace: true }))
            }
          >
            写真を消す
          </button>
        </div>
      )}

      {point && (
        <Sheet title="ここにある物は？" onClose={() => setPoint(null)}>
          <form className="flex gap-2" onSubmit={addNew}>
            <input className="input" name="name" aria-label="物の名前" placeholder="例：はさみ" maxLength={100} required autoFocus />
            <button className="btn btn-main shrink-0" disabled={busy}>
              登録
            </button>
          </form>
          {unmarked.length > 0 && (
            <>
              <p className="heading">登録済みの物から選ぶ</p>
              <div className="flex max-h-[36dvh] flex-wrap gap-2 overflow-y-auto">
                {unmarked.map((i) => (
                  <button key={i.id} className="chip" disabled={busy} onClick={() => void put(point, { item: i })}>
                    {i.name || "名前なし"}
                  </button>
                ))}
              </div>
            </>
          )}
        </Sheet>
      )}
      {pin && (
        <Sheet title={pin.label} onClose={() => setSelected(null)}>
          <div className="space-y-3">
            <Link to={`/item/${pin.itemId}`} className="btn btn-main w-full">
              この物を見る
            </Link>
            {!readOnly && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  className="btn"
                  onClick={() => {
                    setPlacing(data.items.find((i) => i.id === pin.itemId) ?? null);
                    setSelected(null);
                  }}
                >
                  位置を直す
                </button>
                <button
                  className="btn btn-danger"
                  onClick={() => {
                    const row = data.markers.find((m) => m.id === pin.id)!;
                    setSelected(null);
                    void run(async () => {
                      await backend.remove("markers", [row.id]);
                      return () => backend.insert("markers", [row]);
                    }, "印を消しました（物は残っています）");
                  }}
                >
                  印を消す
                </button>
              </div>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
