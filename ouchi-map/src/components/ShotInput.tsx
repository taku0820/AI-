import { useRef } from "react";

/** 撮影・選択のボタンと、確認用の写真 */
export function ShotInput({
  url,
  error,
  busy,
  onFile,
}: {
  url: string | null;
  error: string | null;
  busy: boolean;
  onFile: (file: File) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const change = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onFile(file);
  };
  return (
    <div>
      {busy && <p className="grid h-48 place-items-center rounded-xl bg-soft text-sub">写真を準備しています…</p>}
      {url && <img src={url} alt="登録する写真" className="max-h-[42dvh] w-full rounded-xl bg-soft object-contain" />}
      {error && (
        <p role="alert" className="rounded-xl bg-soft p-4 text-danger">
          {error}
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" className="btn" onClick={() => camera.current?.click()}>
          {url ? "撮り直す" : "写真を撮る"}
        </button>
        <button type="button" className="btn" onClick={() => library.current?.click()}>
          写真から選ぶ
        </button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={change} />
      <input ref={library} data-testid="library" type="file" accept="image/*" hidden onChange={change} />
    </div>
  );
}
