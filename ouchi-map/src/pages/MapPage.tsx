import { useState } from "react";
import { Link } from "react-router";
import { useApp } from "../components/context";
import { AddPlace, Icon, PlaceRow } from "../components/ui";
import { isStale } from "../lib/names";
import { childPlaces } from "../lib/tree";

export function MapPage() {
  const { data } = useApp();
  const [now] = useState(() => Date.now());
  const rooms = childPlaces(data.places, null);
  const staleIds = new Set(data.items.filter((i) => isStale(i.checked_at, now)).map((i) => i.place_id));
  const stale = data.places.filter((p) => staleIds.has(p.id));
  return (
    <>
      <h1 className="text-2xl font-bold">家マップ</h1>
      <p className="mt-1 mb-3 text-sm text-sub">部屋、家具、引き出しの順にたどれます。</p>
      <ul className="mb-5">
        {rooms.map((p) => (
          <PlaceRow key={p.id} place={p} />
        ))}
      </ul>
      <AddPlace parentId={null} suggest={rooms.length < 3} />
      {stale.length > 0 && (
        <>
          <h2 className="heading">半年以上確認していない物がある場所</h2>
          <ul>
            {stale.slice(0, 10).map((p) => (
              <PlaceRow key={p.id} place={p} showPath />
            ))}
          </ul>
        </>
      )}
      <div className="mt-8 grid grid-cols-2 gap-3">
        <Link to="/scan" className="btn">
          <Icon name="qr" />
          QRを読む
        </Link>
        <Link to="/qr" className="btn">
          QRを印刷
        </Link>
      </div>
    </>
  );
}
