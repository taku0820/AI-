import type { Photo as PhotoRow } from "../lib/types";
import { Photo } from "./ui";

export type Pin = { id: string; x: number; y: number; label: string };

/** 写真の上に印を重ねる。印の位置は写真に対する割合なので、表示の大きさが変わってもずれない */
export function MarkedPhoto({
  photo,
  alt,
  pins,
  ring,
  onPoint,
  onPin,
  imageClass = "max-h-[60dvh]",
}: {
  photo: PhotoRow;
  alt: string;
  pins: Pin[];
  /** 探している物を1つだけ、大きな丸で示す */
  ring?: boolean;
  /** 写真を押した位置（0〜1）を受け取る */
  onPoint?: (at: { x: number; y: number }) => void;
  onPin?: (id: string) => void;
  imageClass?: string;
}) {
  const image = <Photo photo={photo} size="full" alt={alt} className={`block min-h-40 min-w-40 max-w-full rounded-xl ${imageClass}`} />;
  return (
    <div className="relative mx-auto w-fit max-w-full">
      {onPoint ? (
        <button
          type="button"
          aria-label="写真の中の、物がある所を押す"
          className="block cursor-crosshair"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const clamp = (v: number) => Math.min(1, Math.max(0, v));
            // キーボードで押したときは位置がないため、真ん中にする
            onPoint(
              e.detail === 0
                ? { x: 0.5, y: 0.5 }
                : { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) },
            );
          }}
        >
          {image}
        </button>
      ) : (
        image
      )}
      {pins.map((pin) => {
        const style = { left: `${pin.x * 100}%`, top: `${pin.y * 100}%` };
        if (ring)
          return (
            <span
              key={pin.id}
              data-testid="ring"
              style={style}
              className="pointer-events-none absolute size-16 -translate-1/2 rounded-full border-4 border-[#23694b] shadow-[0_0_0_3px_#fff,inset_0_0_0_3px_#fff]"
            />
          );
        const dot = <span className="block size-5 rounded-full border-3 border-white bg-[#23694b] shadow" />;
        return onPin ? (
          <button
            key={pin.id}
            type="button"
            style={style}
            aria-label={`${pin.label}の印`}
            onClick={() => onPin(pin.id)}
            className="absolute grid size-11 -translate-1/2 place-items-center"
          >
            {dot}
            <span
              aria-hidden="true"
              className="absolute top-8 max-w-24 truncate rounded bg-white/90 px-1.5 text-xs font-bold text-[#1f2d27]"
            >
              {pin.label}
            </span>
          </button>
        ) : (
          <span key={pin.id} style={style} className="pointer-events-none absolute -translate-1/2">
            {dot}
          </span>
        );
      })}
    </div>
  );
}
