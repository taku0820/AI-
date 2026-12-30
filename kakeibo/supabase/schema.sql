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
  unique (user_id, fixed_cost_id, fixed_cost_month),
  foreign key (user_id, category_id) references public.categories (user_id, id) on delete set null (category_id),
  foreign key (user_id, fixed_cost_id) references public.fixed_costs (user_id, id) on delete set null (fixed_cost_id)
);
-- 明細CSVの元の摘要（重複チェック用。フェーズ4で追加）
alter table public.transactions add column if not exists import_key text;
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

-- アプリ側にテーブル構成の更新を知らせる
notify pgrst, 'reload schema';
