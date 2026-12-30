import { useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ShotInput } from "../components/ShotInput";
import { useApp } from "../components/context";
import { Photo, PlacePicker } from "../components/ui";
import { useShot } from "../components/useShot";
import { fileInboxPhoto, inboxPhotos, newItem, register, trash } from "../lib/actions";
import { splitNames } from "../lib/names";
import { getLastPlace, setLastPlace } from "../lib/settings";
import { placePath } from "../lib/tree";

export function RegisterPage() {
  const [params] = useSearchParams();
  // 写真ごとに入力をやり直せるよう、別の画面として扱う
  return <RegisterForm key={params.get("photo")} inboxId={params.get("photo")} />;
}

/** inboxId があれば、撮る代わりに未整理ボックスの写真を使う */
function RegisterForm({ inboxId }: { inboxId: string | null }) {
  const { backend, data, raw, run, shot, setShot, readOnly } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const wanted = (location.state as { placeId?: string } | null)?.placeId ?? getLastPlace();
  const [picked, setPicked] = useState<string | null>(wanted);
  const placeId = data.places.some((p) => p.id === picked) ? picked : null;
  const [mode, setMode] = useState<"item" | "place">("item");
  const [name, setName] = useState("");
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const photo = useShot(inboxId ? null : shot);
  const inbox = inboxPhotos(data);
  const stored = inbox.find((p) => p.id === inboxId);
  const hasPhoto = Boolean(stored ?? photo.image);

  const duplicate = photo.image?.hash ? raw.photos.find((p) => p.content_hash === photo.image!.hash) : undefined;
  const names = splitNames(name);
  // 収納の写真は場所に付くので、場所が必要。写真がないときは名前が必要
  const problem = photo.busy
    ? "写真の準備が終わるまでお待ちください"
    : mode === "place" && !placeId
      ? "場所を選ぶと保存できます"
      : mode === "place" && !hasPhoto
        ? "収納の写真を撮ると保存できます"
        : !hasPhoto && !name.trim()
          ? "写真か名前のどちらかがあれば保存できます"
          : null;

  async function save(again: boolean) {
    setSaving(true);
    const items = mode === "item" ? [newItem(name, placeId)] : names.map((n) => newItem(n, placeId));
    const owner = mode === "item" ? { item_id: items[0]!.id } : { place_id: placeId! };
    const ok = await run(async () => {
      if (stored) await fileInboxPhoto(backend, stored.id, items, owner);
      else await register(backend, raw, { items, photo: photo.image ? { image: photo.image, owner } : undefined });
    }, "登録しました");
    setSaving(false);
    if (!ok) return; // 失敗しても、写真と入力はそのまま残す
    setLastPlace(placeId);
    if (stored) {
      const next = inbox.find((p) => p.id !== stored.id);
      return void navigate(again && next ? `/register?photo=${next.id}` : "/inbox", { replace: true });
    }
    setShot(null);
    setName("");
    if (!again) void navigate(mode === "item" ? `/item/${items[0]!.id}` : `/place/${placeId}`, { replace: true });
  }

  async function putInInbox() {
    setSaving(true);
    const ok = await run(async () => {
      await register(backend, raw, { photo: { image: photo.image!, owner: {} } });
    }, "未整理ボックスに入れました");
    setSaving(false);
    if (!ok) return;
    setShot(null);
    void navigate("/inbox", { replace: true });
  }

  if (inboxId && !stored) return <p>この写真は、もう整理されているか、消されています。</p>;
  if (readOnly) return <p>今は見るだけです。通信できるようになってから登録してください。</p>;
  return (
    <>
      <h1 className="mb-3 text-2xl font-bold">{stored ? "写真を整理" : "登録"}</h1>
      {stored ? (
        <Photo photo={stored} size="full" alt="整理する写真" className="max-h-[42dvh] min-h-40 w-full rounded-xl bg-soft object-contain" />
      ) : (
        <ShotInput {...photo} onFile={setShot} />
      )}
      {duplicate && (
        <p role="status" className="mt-2 rounded-xl bg-soft p-3 text-sm">
          同じ写真がすでに登録されています{duplicate.deleted_at ? "（ゴミ箱の中）" : ""}。このまま保存もできます。
        </p>
      )}

      <fieldset className="mt-6">
        <legend className="heading mt-0">何の写真ですか？</legend>
        <div className="flex flex-wrap gap-2">
          {(["item", "place"] as const).map((m) => (
            <label key={m} className="chip">
              <input type="radio" name="mode" className="sr-only" checked={mode === m} onChange={() => setMode(m)} />
              {m === "item" ? "持ち物" : "収納の中（引き出し・棚など）"}
            </label>
          ))}
        </div>
      </fieldset>

      <h2 className="heading">場所</h2>
      <button className="input flex items-center justify-between gap-2 text-left" onClick={() => setPicking(true)}>
        {placeId ? placePath(data.places, placeId) : "場所を選ぶ"}
        <span className="shrink-0 text-sm text-accent">変更</span>
      </button>

      <label className="heading block">
        {mode === "item" ? "名前（なくても保存できます）" : "入っている物（なくても保存できます）"}
        <input
          className="input mt-1 font-normal text-ink"
          value={name}
          maxLength={mode === "item" ? 100 : 1000}
          placeholder={mode === "item" ? "例：はさみ" : "例：はさみ、のり、電池"}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {mode === "place" && (
        <p className="mt-1 text-sm text-sub">
          「、」で区切ると、まとめて登録できます。{names.length > 0 && `（${names.length}点）`}
        </p>
      )}

      <div className="mt-6 space-y-3">
        <button className="btn btn-main w-full" disabled={saving || problem !== null} onClick={() => void save(false)}>
          {saving ? "保存中…" : "保存する"}
        </button>
        <button className="btn w-full" disabled={saving || problem !== null} onClick={() => void save(true)}>
          {stored ? "保存して、次の写真へ" : "保存して、続けて登録する"}
        </button>
        {!stored && photo.image && (
          <button className="btn w-full" disabled={saving} onClick={() => void putInInbox()}>
            あとで整理する（未整理ボックスへ）
          </button>
        )}
        {stored && (
          <button
            className="btn btn-danger w-full"
            disabled={saving}
            onClick={() =>
              void run(async () => {
                await trash(backend, "photos", [stored.id]);
                return () => backend.update("photos", [stored.id], { deleted_at: null });
              }, "写真をゴミ箱に入れました").then((ok) => ok && navigate("/inbox", { replace: true }))
            }
          >
            写真を消す
          </button>
        )}
        {problem && <p className="text-center text-sm text-sub">{problem}</p>}
      </div>

      {picking && (
        <PlacePicker
          initial={placeId}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicked(id);
            setPicking(false);
          }}
        />
      )}
    </>
  );
}
