export type Place = {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  /** QRコードに入れる番号 */
  qr_token: string;
  created_at: string;
  deleted_at: string | null;
};

export type Item = {
  id: string;
  place_id: string | null;
  /** 写真だけの登録では空 */
  name: string;
  note: string;
  is_favorite: boolean;
  /** 検索に使う別の呼び名 */
  aliases: string[];
  tags: string[];
  /** 「ここにある」と最後に確かめた日時 */
  checked_at: string;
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

/** 収納の写真の中の、物の位置。左上が0、右下が1 */
export type Marker = {
  id: string;
  photo_id: string;
  item_id: string;
  x: number;
  y: number;
  created_at: string;
};

export type Tables = { places: Place; items: Item; photos: Photo; markers: Marker };
export type Table = keyof Tables;

export type Snapshot = {
  householdId: string;
  canWrite: boolean;
  places: Place[];
  items: Item[];
  photos: Photo[];
  markers: Marker[];
};
