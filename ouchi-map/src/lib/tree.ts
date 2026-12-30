import type { Place } from "./types";

export const UNSET_PLACE = "場所はまだ決めていません";

/** 上の階層から順に並べた場所。消した親の手前で止まる */
export function placeChain(places: Place[], id: string | null): Place[] {
  const chain: Place[] = [];
  const seen = new Set<string>();
  let cur = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const place = places.find((p) => p.id === cur);
    if (!place) break;
    chain.unshift(place);
    cur = place.parent_id;
  }
  return chain;
}

export const placePath = (places: Place[], id: string | null) =>
  placeChain(places, id)
    .map((p) => p.name)
    .join(" ＞ ") || UNSET_PLACE;

/** 自分自身と、その中にあるすべての場所のID */
export function subtreeIds(places: Place[], id: string): Set<string> {
  const ids = new Set([id]);
  let size = 0;
  while (size !== ids.size) {
    size = ids.size;
    for (const p of places) if (p.parent_id && ids.has(p.parent_id)) ids.add(p.id);
  }
  return ids;
}

export const childPlaces = (places: Place[], parentId: string | null) =>
  places
    .filter((p) => p.parent_id === parentId)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
