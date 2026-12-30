"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { formatDay, today } from "@/lib/date";
import { yen } from "@/lib/money";
import { readText } from "@/lib/ocr";
import { parseReceipt, type Receipt } from "@/lib/receipt";

type State =
  | { step: "idle" }
  | { step: "reading"; progress: number }
  | { step: "done"; receipt: Receipt; text: string }
  | { step: "failed"; message: string };

/** レシートの写真を読み取り、結果を onRead に渡す。保存はしない */
export function ReceiptReader({
  onRead,
  onPickAmount,
}: {
  onRead: (receipt: Receipt) => void;
  onPickAmount: (amount: number) => void;
}) {
  const [state, setState] = useState<State>({ step: "idle" });
  const [photo, setPhoto] = useState<string | null>(null);
  const run = useRef(0);

  useEffect(() => () => void (photo && URL.revokeObjectURL(photo)), [photo]);
  // 画面を閉じたあとに届いた結果は捨てる
  useEffect(
    () => () => {
      run.current = -1;
    },
    [],
  );

  async function read(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // 同じ写真を選び直しても反応するように
    if (!file) return;
    const id = ++run.current;
    const update = (s: State) => {
      if (id === run.current) setState(s);
    };
    setPhoto(URL.createObjectURL(file));
    setState({ step: "reading", progress: 0 });
    try {
      const text = await readText(file, (progress) => update({ step: "reading", progress }));
      if (id !== run.current) return;
      const receipt = parseReceipt(text, today());
      setState({ step: "done", receipt, text });
      onRead(receipt);
    } catch (e) {
      update({ step: "failed", message: e instanceof Error ? e.message : "読み取りに失敗しました" });
    }
  }

  const picker = (label: string, capture: boolean) => (
    <label className="chip min-h-11 flex-1 text-sm text-accent">
      <input
        type="file"
        accept="image/*"
        capture={capture ? "environment" : undefined}
        onChange={read}
        disabled={state.step === "reading"}
      />
      {label}
    </label>
  );

  return (
    <section aria-label="レシートの読み取り" className="space-y-2">
      <div className="flex gap-2">
        {picker("📷 レシートを撮る", true)}
        {picker("🖼️ 写真から選ぶ", false)}
      </div>
      {photo && (
        <div className="max-h-56 overflow-auto rounded-xl border border-line" tabIndex={0} aria-label="レシートの写真">
          {/* eslint-disable-next-line @next/next/no-img-element -- 端末内の写真なので最適化は不要 */}
          <img src={photo} alt="選んだレシート" className="w-full" />
        </div>
      )}
      <div role="status" className="text-sm">
        {state.step === "reading" && (
          <>
            <p>
              読み取り中… {Math.round(state.progress * 100)}%
              <span className="text-xs text-sub">（初回は準備に少し時間がかかります）</span>
            </p>
            <progress className="w-full accent-accent" value={state.progress} />
          </>
        )}
        {state.step === "failed" && <p>⚠️ {state.message}</p>}
        {state.step === "done" && <Result receipt={state.receipt} />}
      </div>
      {state.step === "done" && (
        <>
          {state.receipt.otherAmounts.length > 0 && (
            <div>
              <p className="mb-1 text-xs text-sub">金額が違うときは、正しいものをタップ</p>
              <div className="flex flex-wrap gap-2">
                {[state.receipt.amount, ...state.receipt.otherAmounts].map(
                  (n) =>
                    n !== null && (
                      <button
                        key={n}
                        type="button"
                        className="chip min-h-9 !px-3 text-sm"
                        onClick={() => onPickAmount(n)}
                      >
                        {yen(n)}
                      </button>
                    ),
                )}
              </div>
            </div>
          )}
          <details className="text-xs text-sub">
            <summary className="cursor-pointer">読み取った文字を見る</summary>
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap">{state.text}</pre>
          </details>
        </>
      )}
    </section>
  );
}

function Result({ receipt }: { receipt: Receipt }) {
  const missing = [
    receipt.date === null && "日付",
    receipt.amount === null && "金額",
    receipt.store === null && "店名",
  ].filter(Boolean);
  if (missing.length === 3)
    return <p>⚠️ 読み取れませんでした。明るい場所で真上から撮り直すか、手で入力してください。</p>;
  return (
    <>
      <p className="font-bold">
        {[receipt.amount && yen(receipt.amount), receipt.date && formatDay(receipt.date), receipt.store]
          .filter(Boolean)
          .join("・")}
      </p>
      {missing.length ? (
        <p>⚠️ {missing.join("と")}が読み取れませんでした。下の欄に入力してください。</p>
      ) : (
        <p>✓ 読み取りました。写真と見比べて、違うところは直してから保存してください。</p>
      )}
    </>
  );
}
