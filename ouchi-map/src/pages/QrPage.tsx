import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useApp } from "../components/context";
import { qrPath, qrUrl } from "../lib/qr";
import { childPlaces, placePath } from "../lib/tree";
import type { Place } from "../lib/types";

const SIZES = { small: { label: "小（2.5cm）", cm: 2.5 }, medium: { label: "中（4cm）", cm: 4 }, large: { label: "大（6cm）", cm: 6 } };
type Size = keyof typeof SIZES;

function inOrder(places: Place[], parent: string | null = null, depth = 0): { place: Place; depth: number }[] {
  return childPlaces(places, parent).flatMap((place) => [{ place, depth }, ...inOrder(places, place.id, depth + 1)]);
}

export function QrPage() {
  const { data, isDemo } = useApp();
  const [params] = useSearchParams();
  const [selected, setSelected] = useState(() => new Set(params.getAll("place")));
  const [size, setSize] = useState<Size>("medium");
  const rows = useMemo(() => inOrder(data.places), [data.places]);
  const chosen = rows.filter((r) => selected.has(r.place.id)).map((r) => r.place);

  return (
    <>
      <div className="print:hidden">
        <h1 className="text-2xl font-bold">QRコードを印刷</h1>
        <p className="mt-1 text-sub">箱や引き出しに貼ると、読み取るだけで中身が見られます。QRコードには場所の番号だけが入り、名前や中身は入りません。</p>
        {isDemo && (
          <p className="mt-3 rounded-xl bg-soft p-3 text-sm">お試しモードで作ったQRコードは、このブラウザでしか使えません。</p>
        )}
        <h2 className="heading">印刷する場所（{chosen.length}か所）</h2>
        {rows.length > 0 && (
          <button
            className="btn mb-2"
            onClick={() => setSelected(chosen.length === rows.length ? new Set() : new Set(rows.map((r) => r.place.id)))}
          >
            {chosen.length === rows.length ? "すべて外す" : "すべて選ぶ"}
          </button>
        )}
        {!rows.length && <p className="text-sub">まだ場所がありません。「家マップ」で追加してください。</p>}
        <ul className="max-h-[40dvh] overflow-y-auto">
          {rows.map(({ place, depth }) => (
            <li key={place.id}>
              <label className="flex min-h-11 items-center gap-3 border-b border-line" style={{ paddingLeft: `${Math.min(depth, 6) * 1.25}rem` }}>
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-accent"
                  checked={selected.has(place.id)}
                  onChange={() => {
                    const next = new Set(selected);
                    if (!next.delete(place.id)) next.add(place.id);
                    setSelected(next);
                  }}
                />
                {place.name}
              </label>
            </li>
          ))}
        </ul>
        <fieldset className="mt-6">
          <legend className="heading mt-0">大きさ</legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(SIZES) as Size[]).map((s) => (
              <label key={s} className="chip">
                <input type="radio" name="size" className="sr-only" checked={size === s} onChange={() => setSize(s)} />
                {SIZES[s].label}
              </label>
            ))}
          </div>
        </fieldset>
        <button className="btn btn-main mt-5 w-full" disabled={!chosen.length} onClick={() => window.print()}>
          印刷する
        </button>
        <p className="mt-2 text-sm text-sub">プリンターがないときは、印刷画面からPDFに保存し、コンビニなどで印刷できます。</p>
        {chosen.length > 0 && <h2 className="heading">できあがり</h2>}
      </div>
      <div className="flex flex-wrap gap-2 rounded-xl bg-white p-3 text-black print:p-0">
        {chosen.map((p) => (
          <Label key={p.id} place={p} path={p.parent_id ? placePath(data.places, p.parent_id) : ""} cm={SIZES[size].cm} />
        ))}
      </div>
    </>
  );
}

function Label({ place, path, cm }: { place: Place; path: string; cm: number }) {
  const { size, d } = useMemo(() => qrPath(qrUrl(place.qr_token)), [place.qr_token]);
  return (
    <figure className="break-inside-avoid border border-dashed border-neutral-400 p-1 text-center" style={{ width: `${cm + 0.8}cm` }}>
      <svg
        role="img"
        aria-label={`${place.name}のQRコード`}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="mx-auto"
        style={{ width: `${cm}cm`, height: `${cm}cm` }}
      >
        <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
        <path fill="#000" d={d} />
      </svg>
      <figcaption className="text-xs leading-tight font-bold break-words">
        {place.name}
        {path && <span className="block text-[0.65rem] font-normal">{path}</span>}
      </figcaption>
    </figure>
  );
}
