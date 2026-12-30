import { AddPlace, PlaceRow } from "../components/ui";
import { useApp } from "../components/context";
import { childPlaces } from "../lib/tree";

export function MapPage() {
  const { data } = useApp();
  const rooms = childPlaces(data.places, null);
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
    </>
  );
}
