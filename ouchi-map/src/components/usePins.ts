import type { Pin } from "./MarkedPhoto";
import { useApp } from "./context";

/** その写真に付いている印 */
export function usePins(photoId: string | undefined): (Pin & { itemId: string })[] {
  const { data } = useApp();
  return data.markers
    .filter((m) => m.photo_id === photoId)
    .map((m) => ({
      id: m.id,
      x: m.x,
      y: m.y,
      itemId: m.item_id,
      label: data.items.find((i) => i.id === m.item_id)?.name || "名前なし",
    }));
}
