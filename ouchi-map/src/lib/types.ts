export type Place = {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  created_at: string;
  deleted_at: string | null;
};

export type Item = {
  id: string;
  place_id: string | null;
  /** 写真だけの登録では空 */
  name: string;
  note: string;
  created_at: string;
  deleted_at: string | null;
};

export type Photo = {
  id: string;
  place_id: string | null;
  item_id: string | null;
  path: string;
  thumb_path: string;
  /** 本体と縮小版の合計 */
  bytes: number;
  content_hash: string | null;
  is_cover: boolean;
  created_at: string;
  deleted_at: string | null;
};

export type Tables = { places: Place; items: Item; photos: Photo };
export type Table = keyof Tables;

export type Snapshot = {
  householdId: string;
  canWrite: boolean;
  places: Place[];
  items: Item[];
  photos: Photo[];
};
