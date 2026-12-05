-- ── hotzaot: the whole database, in one file ────────────────────────────────
-- Run once in a NEW, empty Supabase project (SQL Editor, paste, Run).
-- Creates every table, rule and function the app needs, and nothing else.
-- No data is inserted except a starter list of categories (edit freely).
-- After this file: create your user (Authentication, Add user) and run
-- 0002_set_owner.sql with your user id. Until then nobody can read anything.
--
-- Amounts are always integers in agorot (₪12.50 = 1250).

-- One transaction: if anything fails, nothing is left behind and you can
-- simply run the file again.
begin;

create extension if not exists pgcrypto with schema extensions;

-- ── types ───────────────────────────────────────────────────────────────────
create type public.scope_t as enum ('personal', 'business');
create type public.direction_t as enum ('income', 'expense');
create type public.review_status_t as enum ('confirmed', 'needs_review');
-- manual     = typed in the app (phone rows carry content_fingerprint 'phone:%')
-- card_scan  = one row per charge from a credit card import (your importer)
-- bank_import = one row per line from a bank account import (your importer)
-- gmail_scan = a receipt read from email (optional importer)
create type public.txn_source_t as enum ('manual', 'gmail_scan', 'card_scan', 'bank_import');
create type public.cpa_package_status_t as enum ('draft', 'sent');

-- ── who owns this database ──────────────────────────────────────────────────
-- One row, one owner. Every policy below checks auth.uid() against it.
create table public.app_config (
  id boolean primary key default true constraint app_config_singleton check (id),
  owner_uid uuid not null
);
alter table public.app_config enable row level security;
-- No policy on purpose: only the SQL editor (postgres) reads or writes it.

create or replace function public.fin_is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() = (select owner_uid from app_config where id), false);
$$;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ── months sent to the accountant (frozen once sent) ────────────────────────
create table public.cpa_packages (
  id uuid primary key default gen_random_uuid(),
  period text not null constraint cpa_packages_period_chk check (period ~ '^\d{4}-\d{2}$'),
  status public.cpa_package_status_t not null default 'draft',
  sent_at timestamptz,
  sent_to text,
  totals_snapshot jsonb,
  package_md text,
  content_hash text,
  created_at timestamptz not null default now()
);
create unique index cpa_packages_period_uq on public.cpa_packages (period);
alter table public.cpa_packages enable row level security;
create policy cpa_packages_owner_all on public.cpa_packages for all to authenticated
  using (fin_is_owner()) with check (fin_is_owner());

-- ── every money movement ────────────────────────────────────────────────────
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  occurred_at date not null,
  scope public.scope_t not null,
  direction public.direction_t not null,
  category text,
  vendor text,
  description text,
  amount_gross bigint not null,
  vat_amount bigint not null default 0,
  amount_net bigint,
  currency text not null default 'ILS',
  recognized_pct smallint,          -- business only: the % the tax office recognizes
  allocation_number text,           -- business only: Israeli invoice allocation number
  confidence smallint,              -- importers may say how sure they were (0-100)
  review_status public.review_status_t not null default 'confirmed',
  source public.txn_source_t not null,
  gmail_message_id text,
  content_fingerprint text,         -- dedup key; phone rows: 'phone:<card|bit|cash|other>:<uuid>'
  card_txn_id text,                 -- the card company's own id for a charge, when it has one
  cpa_package_id uuid references public.cpa_packages(id) on delete set null,
  duplicate_of uuid references public.transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transactions_amount_nonneg_chk check (amount_gross >= 0 and vat_amount >= 0 and vat_amount <= amount_gross),
  constraint transactions_net_chk check (amount_net = amount_gross - vat_amount),
  constraint transactions_recognized_pct_range_chk check (recognized_pct is null or (recognized_pct between 0 and 100)),
  constraint transactions_confidence_range_chk check (confidence is null or (confidence between 0 and 100)),
  constraint transactions_business_only_fields_chk check (scope = 'business' or (recognized_pct is null and allocation_number is null)),
  constraint transactions_vat_only_business_income_chk check (vat_amount = 0 or (scope = 'business' and direction = 'income')),
  constraint transactions_duplicate_not_self_chk check (duplicate_of is null or duplicate_of <> id)
);
create index transactions_occurred_at_idx on public.transactions (occurred_at);
create index transactions_review_status_idx on public.transactions (review_status);
create index transactions_scope_dir_idx on public.transactions (scope, direction);
create index transactions_cpa_package_idx on public.transactions (cpa_package_id);
create index transactions_duplicate_of_idx on public.transactions (duplicate_of) where duplicate_of is not null;
-- Importers rely on this to never insert the same line twice. One plain (not
-- partial) unique index, so supabase-js can use it directly:
-- .upsert(rows, { onConflict: "content_fingerprint", ignoreDuplicates: true }).
-- Every writer prefixes its fingerprints (phone:, cashrest:, card:, bank:,
-- mail:), so two sources never collide. NULLs never conflict.
create unique index transactions_fingerprint_uq on public.transactions (content_fingerprint);
create index transactions_card_txn_id_idx on public.transactions (card_txn_id) where card_txn_id is not null;
alter table public.transactions enable row level security;
create policy transactions_owner_all on public.transactions for all to authenticated
  using (fin_is_owner()) with check (fin_is_owner());
create trigger transactions_set_updated_at before update on public.transactions
  for each row execute function set_updated_at();

-- A row inside a month that was SENT to the accountant is read-only.
-- The only way around it is a transaction that sets app.cpa_amend = 'on'.
create or replace function public.guard_sent_package_rows()
returns trigger language plpgsql as $$
declare pkg_status cpa_package_status_t;
begin
  if current_setting('app.cpa_amend', true) = 'on' then return new; end if;
  if old.cpa_package_id is not null then
    select status into pkg_status from cpa_packages where id = old.cpa_package_id;
    if pkg_status = 'sent' then
      raise exception 'transaction % belongs to a SENT cpa_package and is read-only', old.id
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create or replace function public.guard_sent_package_delete()
returns trigger language plpgsql as $$
declare pkg_status cpa_package_status_t;
begin
  if current_setting('app.cpa_amend', true) = 'on' then return old; end if;
  if old.cpa_package_id is not null then
    select status into pkg_status from cpa_packages where id = old.cpa_package_id;
    if pkg_status = 'sent' then
      raise exception 'transaction % belongs to a SENT cpa_package and cannot be deleted', old.id
        using errcode = 'check_violation';
    end if;
  end if;
  return old;
end $$;
create or replace function public.guard_sent_package_self()
returns trigger language plpgsql as $$
begin
  if current_setting('app.cpa_amend', true) = 'on' then return new; end if;
  if old.status = 'sent' then
    raise exception 'cpa_package % is SENT and is read-only', old.id using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger transactions_guard_sent_package before update on public.transactions
  for each row execute function guard_sent_package_rows();
create trigger transactions_guard_sent_package_delete before delete on public.transactions
  for each row execute function guard_sent_package_delete();
create trigger cpa_packages_guard_sent_self before update on public.cpa_packages
  for each row execute function guard_sent_package_self();

-- ── categories and the budget per category ──────────────────────────────────
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  scope public.scope_t not null,
  name_he text not null,
  default_recognized_pct smallint check (default_recognized_pct is null or (default_recognized_pct between 0 and 100)),
  is_active boolean not null default true,
  sort_order integer not null default 0
);
create unique index categories_scope_name_uq on public.categories (scope, name_he);
alter table public.categories enable row level security;
create policy categories_owner_all on public.categories for all to authenticated
  using (fin_is_owner()) with check (fin_is_owner());

-- monthly_limit_agorot = the working draft; saved_limit_agorot = the plan the
-- owner saved. The app uses the saved values once any line was saved (an
-- unsaved line then counts 0), and the draft only when nothing was ever saved.
create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  scope public.scope_t not null,
  category text not null,
  monthly_limit_agorot bigint not null default 0 constraint budgets_nonneg_chk check (monthly_limit_agorot >= 0),
  saved_limit_agorot bigint,
  basis text,
  note text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index budgets_scope_category_uq on public.budgets (scope, category);
create index budgets_scope_idx on public.budgets (scope) where is_active;
alter table public.budgets enable row level security;
create policy budgets_owner_all on public.budgets for all to authenticated
  using (fin_is_owner()) with check (fin_is_owner());
create trigger budgets_set_updated_at before update on public.budgets
  for each row execute function set_updated_at();

-- What a merchant was filed as last time, so the next charge files itself.
-- vendor = the normalized merchant name (see normVendor in src/lib/sort.ts).
create table public.vendor_memory (
  vendor text primary key,
  scope public.scope_t not null,
  category text,
  recognized_pct smallint check (recognized_pct is null or (recognized_pct between 0 and 100)),
  updated_at timestamptz not null default now()
);
alter table public.vendor_memory enable row level security;
create policy vendor_memory_owner_all on public.vendor_memory for all to authenticated
  using (fin_is_owner()) with check (fin_is_owner());
create trigger vendor_memory_set_updated_at before update on public.vendor_memory
  for each row execute function set_updated_at();

-- A record of categories merged into another (the app maps an old name to the
-- one it became). Empty until you merge something.
create table public.fin_category_merges (
  id uuid primary key default gen_random_uuid(),
  merged_at timestamptz not null default now(),
  scope text not null,
  from_name text not null,
  into_name text not null,
  tx_ids uuid[] not null default '{}',
  vm_moved jsonb not null default '[]',
  from_budget jsonb,
  into_budget jsonb,
  from_pct smallint,
  into_pct_before smallint,
  from_was_category boolean not null,
  undone_at timestamptz
);
alter table public.fin_category_merges enable row level security;
create policy fin_category_merges_owner on public.fin_category_merges for all
  using (fin_is_owner()) with check (fin_is_owner());

-- ── Apple Pay capture ───────────────────────────────────────────────────────
-- An iPhone Wallet automation posts each tap payment to /api/capture/<key>.
-- It lands in an isolated INBOX, never in transactions: nothing counts until
-- the owner taps personal/business in the app.
create table public.expense_capture_keys (
  id uuid primary key default gen_random_uuid(),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz
);
alter table public.expense_capture_keys enable row level security;
create policy expense_capture_keys_owner on public.expense_capture_keys for all
  using (fin_is_owner()) with check (fin_is_owner());

create table public.expense_inbox (
  id uuid primary key default gen_random_uuid(),
  captured_at timestamptz not null default now(),
  amount_gross integer not null check (amount_gross > 0 and amount_gross < 100000000),
  merchant text check (char_length(merchant) <= 120),
  card_name text check (char_length(card_name) <= 80),
  raw text check (char_length(raw) <= 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  transaction_id uuid references public.transactions(id) on delete set null,
  decided_at timestamptz
);
create index expense_inbox_pending_idx on public.expense_inbox (captured_at desc) where status = 'pending';
alter table public.expense_inbox enable row level security;
create policy expense_inbox_owner on public.expense_inbox for all
  using (fin_is_owner()) with check (fin_is_owner());

-- The only write path for the automation. Callable with the anon key; the
-- capture key (sha256-matched, revocable) is the gate. Writes ONLY the inbox.
create or replace function public.expense_capture(
  p_key text, p_amount integer, p_merchant text, p_card text, p_raw text
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_key_id uuid;
  v_merchant text := nullif(left(btrim(coalesce(p_merchant, '')), 120), '');
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{32,64}$' then return 'bad_key'; end if;
  select id into v_key_id from expense_capture_keys
   where key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex') and revoked_at is null;
  if v_key_id is null then return 'bad_key'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 100000000 then return 'bad_amount'; end if;
  -- A runaway automation cannot flood the inbox.
  if (select count(*) from expense_inbox where captured_at > now() - interval '1 hour') >= 60 then
    return 'rate_limited';
  end if;
  -- The same tap delivered twice (automation retry) within a minute.
  if exists (select 1 from expense_inbox
              where amount_gross = p_amount and coalesce(merchant, '') = coalesce(v_merchant, '')
                and captured_at > now() - interval '60 seconds') then
    return 'duplicate';
  end if;
  insert into expense_inbox (amount_gross, merchant, card_name, raw)
  values (p_amount, v_merchant, nullif(left(btrim(coalesce(p_card, '')), 80), ''), nullif(left(coalesce(p_raw, ''), 500), ''));
  update expense_capture_keys set last_used_at = now() where id = v_key_id;
  return 'ok';
end $$;
revoke all on function public.expense_capture(text, integer, text, text, text) from public;
grant execute on function public.expense_capture(text, integer, text, text, text) to anon, authenticated;

-- ── a starter list of categories (rename, add or remove as you like) ────────
-- The business % values are common starting points, not tax advice: ask your
-- accountant and change default_recognized_pct to what applies to you.
-- Names with הכנסה / משכורת / הפרשות / דיבידנד are treated as income and are
-- hidden from the expense screens (isExpenseCategory in src/lib/expenses.ts).
insert into public.categories (scope, name_he, sort_order) values
  ('personal', 'אוכל בבית / סופר', 10), ('personal', 'אוכל בחוץ / קפה', 20), ('personal', 'דיור', 30),
  ('personal', 'חשבונות', 40), ('personal', 'תחבורה', 50), ('personal', 'קניות', 60),
  ('personal', 'בריאות וטיפוח', 70), ('personal', 'ספורט ואימון', 80), ('personal', 'בילויים ופנאי', 90),
  ('personal', 'מנויים', 100), ('personal', 'מתנות', 110), ('personal', 'אחר אישי', 120);
insert into public.categories (scope, name_he, default_recognized_pct, sort_order) values
  ('business', 'SaaS וכלים דיגיטליים', 100, 10), ('business', 'פרסום', 100, 20), ('business', 'ציוד', 100, 30),
  ('business', 'רכב ודלק', 45, 40), ('business', 'טלפון ואינטרנט', 50, 50), ('business', 'כיבוד', 80, 60),
  ('business', 'שירותים מקצועיים', 100, 70), ('business', 'אחר עסקי', 100, 80);

-- ── access for the app's signed-in session ──────────────────────────────────
-- Explicit, so it works even when the project does not expose new tables to
-- the Data API by default. The policies above still decide which rows.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.app_config from anon, authenticated;
-- Every policy calls this, so the signed-in role must be able to run it.
grant execute on function public.fin_is_owner() to anon, authenticated;

commit;
