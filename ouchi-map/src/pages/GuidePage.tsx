import { useState } from "react";
import { useNavigate } from "react-router";
import { ShotInput } from "../components/ShotInput";
import { useApp } from "../components/context";
import { useShot } from "../components/useShot";
import { newItem, newPlace, register } from "../lib/actions";
import { setLastPlace, skipGuide } from "../lib/settings";
import { childPlaces } from "../lib/tree";

const ROOMS = ["リビング", "キッチン", "洗面所", "寝室", "玄関"];

export function GuidePage() {
  const { backend, data, raw, run, shot, setShot } = useApp();
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2>(1);
  const [names, setNames] = useState(["", "", ""]);
  const [outside, setOutside] = useState<Set<string>>(new Set());
  const [room, setRoom] = useState("リビング");
  const [storage, setStorage] = useState("");
  const [saving, setSaving] = useState(false);
  const photo = useShot(shot);
  const wanted = [...new Set(names.map((n) => n.trim()).filter(Boolean))];

  function later() {
    skipGuide();
    void navigate("/", { replace: true });
  }

  async function save() {
    setSaving(true);
    let placeId = "";
    const ok = await run(async () => {
      // 前回の途中で失敗して部屋だけできていても、二重に作らない
      let parent = childPlaces(data.places, null).find((p) => p.name === room);
      if (!parent) {
        parent = newPlace(room, null, 1);
        await backend.insert("places", [parent]);
      }
      let place = parent;
      const storageName = storage.trim();
      if (storageName) {
        const existing = childPlaces(data.places, parent.id).find((p) => p.name === storageName);
        place = existing ?? newPlace(storageName, parent.id, 1);
        if (!existing) await backend.insert("places", [place]);
      }
      placeId = place.id;
      await register(backend, raw, {
        items: wanted.map((n) => newItem(n, outside.has(n) ? null : placeId)),
        photo: photo.image ? { image: photo.image, owner: { place_id: placeId } } : undefined,
      });
    }, "登録しました。これで探せます");
    setSaving(false);
    if (!ok) return;
    setShot(null);
    setLastPlace(placeId);
    skipGuide();
    void navigate(`/place/${placeId}`, { replace: true });
  }

  if (step === 1)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setStep(2);
        }}
      >
        <h1 className="text-2xl font-bold">よく探す物は何ですか？</h1>
        <p className="mt-2 text-sub">3つまで教えてください。家全体の登録は、使いながら少しずつで大丈夫です。</p>
        {["例：はさみ", "例：爪切り", "例：電池"].map((hint, i) => (
          <label key={hint} className="heading block">
            {i + 1}つ目
            <input
              className="input mt-1 font-normal text-ink"
              placeholder={hint}
              maxLength={100}
              value={names[i]}
              onChange={(e) => setNames(names.with(i, e.target.value))}
            />
          </label>
        ))}
        <button className="btn btn-main mt-8 w-full" disabled={!wanted.length}>
          次へ
        </button>
        <button type="button" className="btn mt-3 w-full" onClick={later}>
          あとで登録する
        </button>
      </form>
    );

  return (
    <>
      <h1 className="text-2xl font-bold">入っている場所を1枚撮りましょう</h1>
      <p className="mt-2 mb-4 text-sub">引き出しや棚を開けて、中が見えるように撮ってください。</p>
      <ShotInput {...photo} onFile={setShot} />
      <h2 className="heading">どの部屋ですか？</h2>
      <div className="flex flex-wrap gap-2">
        {ROOMS.map((r) => (
          <button key={r} className="chip" aria-pressed={r === room} onClick={() => setRoom(r)}>
            {r}
          </button>
        ))}
      </div>
      <label className="heading block">
        入れ物の名前（なくても大丈夫です）
        <input
          className="input mt-1 font-normal text-ink"
          placeholder="例：テレビ台の引き出し"
          maxLength={50}
          value={storage}
          onChange={(e) => setStorage(e.target.value)}
        />
      </label>
      <fieldset className="mt-6">
        <legend className="heading mt-0">ここに入っている物</legend>
        <div className="flex flex-wrap gap-2">
          {wanted.map((n) => (
            <label key={n} className="chip">
              <input
                type="checkbox"
                className="mr-2"
                checked={!outside.has(n)}
                onChange={() => setOutside(outside.symmetricDifference(new Set([n])))}
              />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-2 text-sm text-sub">チェックを外した物は「場所なし」で登録し、あとから場所を決められます。</p>
      <button className="btn btn-main mt-6 w-full" disabled={saving || photo.busy} onClick={() => void save()}>
        {saving ? "保存中…" : photo.image ? "これで登録する" : "写真なしで登録する"}
      </button>
      <button className="btn mt-3 w-full" disabled={saving} onClick={() => setStep(1)}>
        戻る
      </button>
    </>
  );
}
