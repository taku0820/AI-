-- おうちMAP Phase 2：マーカー・QRコード・お気に入り・別名・タグ・最終確認日
-- 先に 0001_phase1.sql を実行しておいてください。
-- Supabase の SQL Editor に全文を貼り付けて「Run」を押してください。
-- 何度実行しても既存データは消えません。途中で失敗したときは、何も変更されません。

begin;

-- ===== 列の追加 =====
-- QRコードに入れる番号。推測できないUUIDで、読み取ってもログインと権限がなければ何も見えない
alter table public.places add column if not exists qr_token uuid not null default gen_random_uuid();
create unique index if not exists places_qr_idx on public.places (household_id, qr_token);

alter table public.items add column if not exists is_favorite boolean not null default false;
alter table public.items add column if not exists aliases text[] not null default '{}';
alter table public.items add column if not exists tags text[] not null default '{}';
alter table public.items drop constraint if exists items_words_check;
alter table public.items add constraint items_words_check check (
  cardinality(aliases) <= 20 and cardinality(tags) <= 20
  and char_length(array_to_string(aliases, '')) <= 1000 and char_length(array_to_string(tags, '')) <= 1000
  and array_position(aliases, null) is null and array_position(tags, null) is null
);

-- 「ここにある」と最後に確かめた日時。すでにある物は、登録した日時を入れる
do $$
begin
  if not exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'items' and column_name = 'checked_at') then
    alter table public.items add column checked_at timestamptz;
    update public.items set checked_at = created_at;
    alter table public.items alter column checked_at set default now();
    alter table public.items alter column checked_at set not null;
  end if;
end
$$;

-- ===== マーカー（写真の中の、物の位置） =====
create table if not exists public.markers (
  household_id uuid not null references public.households (id) on delete cascade,
  id           uuid not null default gen_random_uuid(),
  photo_id     uuid not null,
  item_id      uuid not null,
  -- 写真の左上を0、右下を1とした位置
  x            double precision not null check (x between 0 and 1),
  y            double precision not null check (y between 0 and 1),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (household_id, id),
  unique (household_id, photo_id, item_id),
  foreign key (household_id, photo_id) references public.photos (household_id, id) on delete cascade,
  foreign key (household_id, item_id) references public.items (household_id, id) on delete cascade
);
create index if not exists markers_item_idx on public.markers (household_id, item_id);

drop trigger if exists touch_updated_at on public.markers;
create trigger touch_updated_at before update on public.markers
  for each row execute function private.touch_updated_at();

alter table public.markers enable row level security;
revoke all on public.markers from anon, authenticated;
grant select, insert, update, delete on public.markers to authenticated;

drop policy if exists "見る" on public.markers;
create policy "見る" on public.markers for select to authenticated
  using (household_id in (select private.my_household_ids()));
drop policy if exists "追加する" on public.markers;
create policy "追加する" on public.markers for insert to authenticated
  with check (household_id in (select private.my_household_ids(array['admin', 'member'])));
drop policy if exists "変更する" on public.markers;
create policy "変更する" on public.markers for update to authenticated
  using (household_id in (select private.my_household_ids(array['admin', 'member'])))
  with check (household_id in (select private.my_household_ids(array['admin', 'member'])));
drop policy if exists "消す" on public.markers;
create policy "消す" on public.markers for delete to authenticated
  using (household_id in (select private.my_household_ids(array['admin', 'member'])));

commit;

-- アプリから新しい列をすぐ使えるようにする
notify pgrst, 'reload schema';
