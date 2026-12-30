-- 家計簿アプリ テーブル定義
-- Supabase の SQL Editor に全文を貼り付けて「Run」を押してください。
-- 何度実行しても既存データは消えません。

-- ===== カテゴリ =====
create table if not exists public.categories (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 30),
  type         text not null check (type in ('income', 'expense')),
  account_type text not null default 'household' check (account_type in ('household', 'business')),
  icon         text not null default '📦',
  color        text not null default 'gray',
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  unique (user_id, account_type, type, name),
  unique (user_id, id)
);

-- 毎月の予算（支出カテゴリ用。空なら予算なし）
alter table public.categories add column if not exists monthly_budget integer check (monthly_budget > 0);

-- ===== 固定費 =====
create table if not exists public.fixed_costs (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 50),
  amount         integer not null check (amount > 0),
  category_id    uuid,
  account_type   text not null default 'household' check (account_type in ('household', 'business')),
  payment_method text not null default '口座振替',
  day_of_month   integer not null default 1 check (day_of_month between 1 and 31),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, category_id) references public.categories (user_id, id) on delete set null (category_id)
);

-- 副業でも使う固定費（スマホ代など）の按分。割合が空なら分けない
alter table public.fixed_costs add column if not exists business_percent integer check (business_percent between 1 and 99);
alter table public.fixed_costs add column if not exists business_category_id uuid;
alter table public.fixed_costs drop constraint if exists fixed_costs_business_category_fkey;
alter table public.fixed_costs add constraint fixed_costs_business_category_fkey
  foreign key (user_id, business_category_id) references public.categories (user_id, id) on delete set null (business_category_id);

-- ===== 収入・支出の記録 =====
create table if not exists public.transactions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date             date not null,
  amount           integer not null check (amount > 0),
  type             text not null check (type in ('income', 'expense')),
  category_id      uuid,
  account_type     text not null default 'household' check (account_type in ('household', 'business')),
  memo             text not null default '',
  payment_method   text not null default '',
  source           text not null default 'manual' check (source in ('manual', 'receipt', 'csv', 'fixed')),
  -- 固定費を同じ月に二重反映しないための目印
  fixed_cost_id    uuid,
  fixed_cost_month text check (fixed_cost_month ~ '^\d{4}-\d{2}$'),
  created_at       timestamptz not null default now(),
  foreign key (user_id, category_id) references public.categories (user_id, id) on delete set null (category_id),
  foreign key (user_id, fixed_cost_id) references public.fixed_costs (user_id, id) on delete set null (fixed_cost_id)
);
-- 明細CSVの元の摘要（重複チェック用。フェーズ4で追加）
alter table public.transactions add column if not exists import_key text;
-- 固定費は、同じ月に家計・副業それぞれ1件まで（按分すると2件になるため、区分も含める）
alter table public.transactions drop constraint if exists transactions_user_id_fixed_cost_id_fixed_cost_month_key;
alter table public.transactions drop constraint if exists transactions_fixed_cost_once;
alter table public.transactions add constraint transactions_fixed_cost_once
  unique (user_id, fixed_cost_id, fixed_cost_month, account_type);
create index if not exists transactions_user_date_idx on public.transactions (user_id, account_type, date desc);

-- ===== 月ごとの予算 =====
create table if not exists public.budgets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year_month   text not null check (year_month ~ '^\d{4}-\d{2}$'),
  amount       integer not null check (amount > 0),
  account_type text not null default 'household' check (account_type in ('household', 'business')),
  created_at   timestamptz not null default now(),
  unique (user_id, account_type, year_month)
);

-- ===== 自動カテゴリ判定ルール =====
create table if not exists public.import_rules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  keyword     text not null check (char_length(keyword) between 1 and 100),
  category_id uuid not null,
  created_at  timestamptz not null default now(),
  unique (user_id, keyword),
  foreign key (user_id, category_id) references public.categories (user_id, id) on delete cascade
);

-- ===== アクセス制御（RLS）：ログイン中の本人のデータだけ読み書きできる =====
do $$
declare t text;
begin
  foreach t in array array['categories', 'fixed_costs', 'transactions', 'budgets', 'import_rules'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists "own rows only" on public.%I', t);
    execute format(
      'create policy "own rows only" on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- ===== バックアップの復元 =====
-- 自分のデータをすべて入れ替える。途中で失敗したら丸ごと取り消され、元のデータが残る。
create or replace function public.replace_all_data(data jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'ログインが必要です'; end if;
  delete from public.transactions where user_id = uid;
  delete from public.import_rules where user_id = uid;
  delete from public.budgets where user_id = uid;
  delete from public.fixed_costs where user_id = uid;
  delete from public.categories where user_id = uid;

  insert into public.categories (id, user_id, name, type, account_type, icon, color, sort_order, monthly_budget)
    select id, uid, name, type, account_type, icon, color, sort_order, monthly_budget
    from jsonb_populate_recordset(null::public.categories, data -> 'categories');
  insert into public.fixed_costs (id, user_id, name, amount, category_id, account_type, payment_method, day_of_month, is_active,
                                  business_percent, business_category_id)
    select id, uid, name, amount, category_id, account_type, payment_method, day_of_month, is_active,
           business_percent, business_category_id
    from jsonb_populate_recordset(null::public.fixed_costs, data -> 'fixed_costs');
  insert into public.budgets (id, user_id, year_month, amount, account_type)
    select id, uid, year_month, amount, account_type
    from jsonb_populate_recordset(null::public.budgets, data -> 'budgets');
  insert into public.import_rules (id, user_id, keyword, category_id)
    select id, uid, keyword, category_id
    from jsonb_populate_recordset(null::public.import_rules, data -> 'import_rules');
  insert into public.transactions (id, user_id, date, amount, type, category_id, account_type, memo, payment_method,
                                   source, fixed_cost_id, fixed_cost_month, import_key, created_at)
    select id, uid, date, amount, type, category_id, account_type, memo, payment_method,
           source, fixed_cost_id, fixed_cost_month, import_key, created_at
    from jsonb_populate_recordset(null::public.transactions, data -> 'transactions');
end $$;
revoke all on function public.replace_all_data(jsonb) from public, anon;
grant execute on function public.replace_all_data(jsonb) to authenticated;

-- アプリ側にテーブル構成の更新を知らせる
notify pgrst, 'reload schema';
