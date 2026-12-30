-- おうちMAP Phase 1：世帯・メンバー・場所・持ち物・写真
-- Supabase の SQL Editor に全文を貼り付けて「Run」を押してください。
-- 何度実行しても既存データは消えません。途中で失敗したときは、何も変更されません。

begin;

-- ===== テーブル =====
create table if not exists public.households (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default 'わが家' check (char_length(name) between 1 and 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'viewer' check (role in ('admin', 'member', 'viewer')),
  display_name text not null default '' check (char_length(display_name) <= 50),
  created_at   timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index if not exists household_members_user_idx on public.household_members (user_id);

-- 主キーと外部キーに世帯IDを含めて、別の世帯の行とはつながらないようにする
create table if not exists public.places (
  household_id uuid not null references public.households (id) on delete cascade,
  id           uuid not null default gen_random_uuid(),
  parent_id    uuid,
  name         text not null check (char_length(name) between 1 and 50),
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  primary key (household_id, id),
  foreign key (household_id, parent_id) references public.places (household_id, id) on delete set null (parent_id)
);
create index if not exists places_parent_idx on public.places (household_id, parent_id);

create table if not exists public.items (
  household_id uuid not null references public.households (id) on delete cascade,
  id           uuid not null default gen_random_uuid(),
  place_id     uuid,
  -- 写真だけでも登録できるよう、名前は空でよい
  name         text not null default '' check (char_length(name) <= 100),
  note         text not null default '' check (char_length(note) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  primary key (household_id, id),
  foreign key (household_id, place_id) references public.places (household_id, id) on delete set null (place_id)
);
create index if not exists items_place_idx on public.items (household_id, place_id);

create table if not exists public.photos (
  household_id uuid not null references public.households (id) on delete cascade,
  id           uuid not null default gen_random_uuid(),
  place_id     uuid,
  item_id      uuid,
  path         text not null,
  thumb_path   text not null,
  -- 写真本体と縮小版の合計サイズ
  bytes        integer not null check (bytes > 0),
  -- 同じ写真の二重登録を見つけるための指紋（SHA-256）
  content_hash text check (content_hash ~ '^[0-9a-f]{64}$'),
  is_cover     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  primary key (household_id, id),
  -- 写真の実体が残らないよう、写真を消す前に場所や持ち物を完全に消すことはできない
  foreign key (household_id, place_id) references public.places (household_id, id),
  foreign key (household_id, item_id) references public.items (household_id, id),
  check (num_nonnulls(place_id, item_id) <= 1),
  check (path = household_id || '/' || id || '/full' and thumb_path = household_id || '/' || id || '/thumb')
);
create index if not exists photos_place_idx on public.photos (household_id, place_id);
create index if not exists photos_item_idx on public.photos (household_id, item_id);

-- ===== 内部用の関数（private は API から呼べない） =====
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.my_household_ids(roles text[] default array['admin', 'member', 'viewer'])
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select household_id from public.household_members
  where user_id = (select auth.uid()) and role = any (roles)
$$;
revoke all on function private.my_household_ids(text[]) from public;
grant execute on function private.my_household_ids(text[]) to authenticated;

create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- 「棚の中に、その棚が入っている部屋」を入れるような輪を防ぐ
create or replace function private.check_place_tree()
returns trigger language plpgsql set search_path = ''
as $$
declare
  cur uuid := new.parent_id;
  depth integer := 0;
begin
  if cur is null then return new; end if;
  -- 2台の端末から同時に動かしても輪にならないよう、世帯ごとに順番に処理する
  perform pg_advisory_xact_lock(hashtextextended('places:' || new.household_id, 0));
  while cur is not null loop
    if cur = new.id then
      raise exception '場所を、その中にある場所へは移動できません' using errcode = 'P0001';
    end if;
    depth := depth + 1;
    if depth > 50 then
      raise exception '場所の階層が深すぎます' using errcode = 'P0001';
    end if;
    select parent_id into cur from public.places where household_id = new.household_id and id = cur;
    if not found then cur := null; end if;
  end loop;
  return new;
end
$$;

do $$
declare t text;
begin
  foreach t in array array['households', 'places', 'items', 'photos'] loop
    execute format('drop trigger if exists touch_updated_at on public.%I', t);
    execute format('create trigger touch_updated_at before update on public.%I
      for each row execute function private.touch_updated_at()', t);
  end loop;
end
$$;
drop trigger if exists check_place_tree on public.places;
create trigger check_place_tree before insert or update of parent_id on public.places
  for each row execute function private.check_place_tree();

-- 最初のログインで世帯を用意する。すでにあれば、その世帯を返す
create or replace function public.ensure_household()
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  hid uuid;
begin
  if uid is null then
    raise exception 'ログインしてください' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('household:' || uid, 0));
  select household_id into hid from public.household_members
    where user_id = uid order by created_at, household_id limit 1;
  if hid is null then
    insert into public.households default values returning id into hid;
    insert into public.household_members (household_id, user_id, role) values (hid, uid, 'admin');
  end if;
  return hid;
end
$$;
revoke all on function public.ensure_household() from public, anon;
grant execute on function public.ensure_household() to authenticated;

-- ===== アクセス制御 =====
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.places enable row level security;
alter table public.items enable row level security;
alter table public.photos enable row level security;

revoke all on public.households, public.household_members, public.places, public.items, public.photos from anon, authenticated;
grant select, update (name) on public.households to authenticated;
grant select on public.household_members to authenticated;
grant select, insert, update, delete on public.places, public.items, public.photos to authenticated;

drop policy if exists "メンバーは世帯を見られる" on public.households;
create policy "メンバーは世帯を見られる" on public.households for select to authenticated
  using (id in (select private.my_household_ids()));
drop policy if exists "管理者は世帯名を変えられる" on public.households;
create policy "管理者は世帯名を変えられる" on public.households for update to authenticated
  using (id in (select private.my_household_ids(array['admin'])))
  with check (id in (select private.my_household_ids(array['admin'])));

-- メンバーの追加・変更は Phase 3 で作る。それまでは見るだけ
drop policy if exists "メンバーはメンバーを見られる" on public.household_members;
create policy "メンバーはメンバーを見られる" on public.household_members for select to authenticated
  using (household_id in (select private.my_household_ids()));

do $$
declare
  t text;
  writable text := 'household_id in (select private.my_household_ids(array[''admin'', ''member'']))';
begin
  foreach t in array array['places', 'items', 'photos'] loop
    execute format('drop policy if exists "見る" on public.%I', t);
    execute format('drop policy if exists "追加する" on public.%I', t);
    execute format('drop policy if exists "変更する" on public.%I', t);
    execute format('drop policy if exists "消す" on public.%I', t);
    execute format('create policy "見る" on public.%I for select to authenticated
      using (household_id in (select private.my_household_ids()))', t);
    execute format('create policy "追加する" on public.%I for insert to authenticated with check (%s)', t, writable);
    execute format('create policy "変更する" on public.%I for update to authenticated using (%s) with check (%s)', t, writable, writable);
    execute format('create policy "消す" on public.%I for delete to authenticated using (%s)', t, writable);
  end loop;
end
$$;

-- ===== 写真の置き場（非公開・1ファイル1MBまで・画像のみ） =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ouchi-photos', 'ouchi-photos', false, 1048576, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 保存先は「世帯ID/写真ID/full（またはthumb）」。先頭の世帯IDで権限を判定する
drop policy if exists "おうちMAP 写真を見る" on storage.objects;
create policy "おうちMAP 写真を見る" on storage.objects for select to authenticated
  using (bucket_id = 'ouchi-photos'
    and (storage.foldername(name))[1] in (select h::text from private.my_household_ids() h));
drop policy if exists "おうちMAP 写真を追加する" on storage.objects;
create policy "おうちMAP 写真を追加する" on storage.objects for insert to authenticated
  with check (bucket_id = 'ouchi-photos'
    and (storage.foldername(name))[1] in (select h::text from private.my_household_ids(array['admin', 'member']) h));
drop policy if exists "おうちMAP 写真を消す" on storage.objects;
create policy "おうちMAP 写真を消す" on storage.objects for delete to authenticated
  using (bucket_id = 'ouchi-photos'
    and (storage.foldername(name))[1] in (select h::text from private.my_household_ids(array['admin', 'member']) h));

commit;
