import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { useApp } from "../components/context";
import { PlacePicker } from "../components/ui";
import { readQr, tokenFrom } from "../lib/qr";

/** QRコードの番号から場所を開く。スマホの標準カメラで読み取ったときもここに来る */
export function QrOpenPage() {
  const { token = "" } = useParams();
  const { data } = useApp();
  const place = data.places.find((p) => p.qr_token === token.toLowerCase());
  if (place) return <Navigate to={`/place/${place.id}`} replace />;
  return (
    <>
      <h1 className="mb-2 text-2xl font-bold">場所が見つかりません</h1>
      <p>場所が消されたか、別の家のQRコードです。ゴミ箱にある場所は、戻すとまた使えます。</p>
    </>
  );
}

export function ScanPage() {
  const { data, notify } = useApp();
  const navigate = useNavigate();
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [hint, setHint] = useState("枠の中にQRコードを写してください");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const el = video.current!;

    async function look() {
      if (stopped) return;
      const text = el.videoWidth ? await readQr(el, el.videoWidth, el.videoHeight).catch(() => null) : null;
      if (stopped) return;
      const token = text && tokenFrom(text);
      if (token) return void navigate(`/q/${token}`, { replace: true });
      if (text) setHint("おうちMAPのQRコードではありません");
      timer = window.setTimeout(() => void look(), 200);
    }
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) return setProblem("この開き方ではカメラを使えません。");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        el.srcObject = stream;
        await el.play();
        void look();
      } catch (e) {
        if (stopped) return;
        setProblem(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "カメラの使用が許可されていません。端末の設定で、カメラを許可してください。"
            : "カメラを使えませんでした。ほかのアプリがカメラを使っていないか確かめてください。",
        );
      }
    }
    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [navigate]);

  async function fromPhoto(f: File) {
    const url = URL.createObjectURL(f);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const token = tokenFrom((await readQr(img, img.naturalWidth, img.naturalHeight)) ?? "");
      if (token) void navigate(`/q/${token}`, { replace: true });
      else notify("おうちMAPのQRコードが見つかりませんでした", true);
    } catch {
      notify("この写真は読み込めませんでした", true);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <>
      <h1 className="mb-3 text-2xl font-bold">QRコードを読む</h1>
      {problem ? (
        <p role="alert" className="rounded-xl bg-soft p-4">
          {problem}下の方法でも開けます。
        </p>
      ) : (
        <p role="status" className="mb-2 text-sm text-sub">
          {hint}
        </p>
      )}
      <video ref={video} muted playsInline hidden={problem !== null} className="aspect-square w-full rounded-xl bg-black object-cover" />
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button className="btn" onClick={() => file.current?.click()}>
          写真から読む
        </button>
        <button className="btn" onClick={() => setPicking(true)}>
          場所を自分で選ぶ
        </button>
      </div>
      <input
        ref={file}
        data-testid="qr-photo"
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void fromPhoto(f);
        }}
      />
      {picking && (
        <PlacePicker
          title="開く場所を選ぶ"
          initial={null}
          action="を開く"
          rootLabel="家マップを開く"
          onClose={() => setPicking(false)}
          onPick={(id) => void navigate(id && data.places.some((p) => p.id === id) ? `/place/${id}` : "/map", { replace: true })}
        />
      )}
    </>
  );
}
