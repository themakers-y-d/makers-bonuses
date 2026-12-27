-- ── The training app: the whole database, in one file ───────────────────────
-- Run it in the Supabase SQL editor, together with 0002_set_owner.sql.
-- Safe to run again: it creates what is missing and changes no data.
-- Every object is named training_*, so it can also live inside a project that
-- already hosts another app of yours, and touches nothing of it.
-- Only one signed in person reads or writes here: the owner, set in 0002.

begin;

-- ── the owner ────────────────────────────────────────────────────────────────
-- One row, and no grant to anybody: the app itself cannot read or change it.
create table if not exists public.training_config (
  id         boolean primary key default true,
  owner_uid  uuid not null,
  created_at timestamptz not null default now(),
  constraint training_config_one_row check (id)
);

create or replace function public.training_is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.training_config c
    where c.owner_uid = (select auth.uid())
  );
$$;

create or replace function public.training_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ── the program ──────────────────────────────────────────────────────────────
-- Written only by the sync of plan/plan.json (training_apply_plan below).
-- key = the name of the workout in the file. active = false: it left the plan,
-- and its history stays.
create table if not exists public.training_days (
  id         uuid primary key default gen_random_uuid(),
  key        text not null,
  name       text not null,
  focus      text not null default '',
  accent     text not null default 'umbra',
  sort_order int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint training_days_key_shape    check (key ~ '^[a-z0-9-]{1,40}$'),
  constraint training_days_accent_valid check (accent in ('umbra','tide','moss','clay','fathom','pulse'))
);
create unique index if not exists training_days_key_uq on public.training_days (key);

-- target_weight_kg = the weight now, it moves when a raise is earned.
-- plan_weight_kg   = the weight the file had at the last sync.
-- weight_set_on    = the day the file changed the weight of a known exercise:
--                    from that day the log before it no longer sets the weight.
create table if not exists public.training_exercises (
  id               uuid primary key default gen_random_uuid(),
  day_id           uuid not null references public.training_days(id) on delete cascade,
  key              text not null,
  name             text not null,
  dose             text not null default '',
  sets_count       smallint not null,
  target_reps      smallint,
  target_weight_kg numeric(6,2),
  plan_weight_kg   numeric(6,2),
  weight_set_on    date,
  area             text,
  tags             text[] not null default '{}',
  needs            text[] not null default '{}',
  cue              text,
  cues             text[] not null default '{}',
  mistakes         text[] not null default '{}',
  video_url        text,
  video_title      text,
  video_channel    text,
  sort_order       int not null default 0,
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint training_exercises_key_shape check (key ~ '^[a-z0-9-]{1,40}$'),
  constraint training_exercises_sets_min  check (sets_count >= 1),
  constraint training_exercises_video_url check (video_url is null or video_url ~ '^https://(www\.)?youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$')
);
create unique index if not exists training_exercises_day_key_uq on public.training_exercises (day_id, key);

-- The last plan that entered, whole, and its fingerprint. While the file has the
-- same fingerprint there is nothing to do, and when the file is broken this is
-- the program that is shown.
create table if not exists public.training_plan_state (
  id        boolean primary key default true,
  hash      text not null default '',
  plan      jsonb,
  synced_at timestamptz,
  constraint training_plan_state_one_row check (id)
);

-- ── the log ──────────────────────────────────────────────────────────────────
-- shape = the workout as it stood when its first set was logged, so a new plan
-- never redraws an old workout.
create table if not exists public.training_sessions (
  id           uuid primary key default gen_random_uuid(),
  session_date date not null,
  day_id       uuid references public.training_days(id) on delete set null,
  duration_min smallint,
  notes        text,
  shape        jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint training_sessions_duration_range check (duration_min between 0 and 600)
);
create unique index if not exists training_sessions_date_day_uq on public.training_sessions (session_date, day_id);
create index if not exists training_sessions_date_idx on public.training_sessions (session_date desc);

create table if not exists public.training_sets (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.training_sessions(id) on delete cascade,
  exercise_id uuid not null references public.training_exercises(id) on delete cascade,
  set_index   smallint not null,
  reps        smallint,
  weight_kg   numeric(6,2),
  rpe         smallint,
  done        boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint training_sets_index_range  check (set_index between 1 and 20),
  constraint training_sets_reps_range   check (reps between 0 and 500),
  constraint training_sets_weight_range check (weight_kg between 0 and 1000),
  constraint training_sets_rpe_range    check (rpe between 1 and 10)
);
create unique index if not exists training_sets_session_exercise_index_uq on public.training_sets (session_id, exercise_id, set_index);
create index if not exists training_sets_exercise_idx on public.training_sets (exercise_id);

create table if not exists public.training_prs (
  id         uuid primary key default gen_random_uuid(),
  lift       text not null,
  weight_kg  numeric(6,2) not null,
  reps       smallint not null default 1,
  pr_date    date not null,
  notes      text,
  created_at timestamptz not null default now(),
  constraint training_prs_lift_nonempty check (length(btrim(lift)) > 0),
  constraint training_prs_weight_range  check (weight_kg between 0 and 1000),
  constraint training_prs_reps_range    check (reps between 1 and 500)
);
create index if not exists training_prs_lift_date_idx on public.training_prs (lift, pr_date desc);

-- How the body is, one row a day.
create table if not exists public.training_daily (
  log_date   date primary key,
  sleep      smallint check (sleep between 1 and 5),
  soreness   smallint check (soreness between 1 and 5),
  stress     smallint check (stress between 1 and 5),
  motivation smallint check (motivation between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.training_weeks (
  week_start  date primary key,
  plan        jsonb not null,
  accepted_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint training_weeks_sunday      check (extract(dow from week_start) = 0),
  constraint training_weeks_plan_object check (jsonb_typeof(plan) = 'object')
);

-- A block done for time. block_key = "<workout key>:<exercise key>+<exercise key>".
create table if not exists public.training_times (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.training_sessions(id) on delete cascade,
  block_key  text not null,
  seconds    int not null,
  splits     jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint training_times_key_shape     check (length(block_key) <= 460 and block_key ~ '^[a-z0-9-]+:[a-z0-9+-]+$'),
  constraint training_times_seconds_range check (seconds between 1 and 14400),
  constraint training_times_splits_array  check (jsonb_typeof(splits) = 'array')
);
create unique index if not exists training_times_session_block_uq on public.training_times (session_id, block_key);

create table if not exists public.training_clips (
  id          uuid primary key default gen_random_uuid(),
  exercise_id uuid references public.training_exercises(id) on delete set null,
  movement    text not null,
  clip_date   date not null,
  path        text not null unique,
  reps        smallint,
  weight_kg   numeric(6,2),
  note        text,
  created_at  timestamptz not null default now(),
  constraint training_clips_movement_nonempty check (length(btrim(movement)) > 0),
  constraint training_clips_reps_range        check (reps between 0 and 500),
  constraint training_clips_weight_range      check (weight_kg between 0 and 1000)
);
create index if not exists training_clips_movement_idx on public.training_clips (movement, clip_date desc);

-- ── a new plan enters ────────────────────────────────────────────────────────
-- One transaction, under a lock on the state row. What changes is decided in
-- src/lib/plan-sync.ts from the plan it read (p_from). If another tab was faster
-- the plan is no longer that one: nothing is written and the app looks again.
-- Never deletes. Runs as the signed in owner, under the same rules as any write.
create or replace function public.training_apply_plan(
  p_from      text,
  p_hash      text,
  p_plan      jsonb,
  p_days      jsonb,
  p_exercises jsonb,
  p_today     date
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_hash text;
begin
  if not public.training_is_owner() then
    raise exception 'training_not_owner' using errcode = '42501';
  end if;
  if coalesce(p_hash, '') = '' or jsonb_typeof(p_plan) is distinct from 'object'
     or coalesce(jsonb_array_length(p_days), 0) = 0 or coalesce(jsonb_array_length(p_exercises), 0) = 0 then
    raise exception 'training_empty_plan' using errcode = '22023';
  end if;

  insert into public.training_plan_state (id) values (true) on conflict (id) do nothing;
  select s.hash into v_hash from public.training_plan_state s where s.id for update;
  if v_hash = p_hash then return 'already'; end if;
  if v_hash <> coalesce(p_from, '') then return 'moved'; end if;

  insert into public.training_days as d (key, name, focus, accent, sort_order, active)
  select x.key, x.name, x.focus, x.accent, x.sort_order, true
  from jsonb_to_recordset(p_days) as x(key text, name text, focus text, accent text, sort_order int)
  on conflict (key) do update set
    name = excluded.name, focus = excluded.focus, accent = excluded.accent,
    sort_order = excluded.sort_order, active = true;

  insert into public.training_exercises as e (
    day_id, key, name, dose, sets_count, target_reps, target_weight_kg, plan_weight_kg,
    area, tags, needs, cue, cues, mistakes, video_url, video_title, video_channel, sort_order, active
  )
  select d.id, x.key, x.name, x.dose, x.sets_count, x.target_reps, x.plan_weight_kg, x.plan_weight_kg,
    x.area, x.tags, x.needs, x.cue, x.cues, x.mistakes, x.video_url, x.video_title, x.video_channel, x.sort_order, true
  from jsonb_to_recordset(p_exercises) as x(
    day_key text, key text, name text, dose text, sets_count smallint, target_reps smallint, plan_weight_kg numeric,
    area text, tags text[], needs text[], cue text, cues text[], mistakes text[],
    video_url text, video_title text, video_channel text, sort_order int
  )
  join public.training_days d on d.key = x.day_key
  on conflict (day_id, key) do update set
    name = excluded.name, dose = excluded.dose, sets_count = excluded.sets_count, target_reps = excluded.target_reps,
    plan_weight_kg = excluded.plan_weight_kg, area = excluded.area, tags = excluded.tags, needs = excluded.needs,
    cue = excluded.cue, cues = excluded.cues, mistakes = excluded.mistakes, video_url = excluded.video_url,
    video_title = excluded.video_title, video_channel = excluded.video_channel, sort_order = excluded.sort_order, active = true;

  -- The weight of a known exercise moves only when the file's own weight did.
  update public.training_exercises e
  set target_weight_kg = x.plan_weight_kg, weight_set_on = p_today
  from jsonb_to_recordset(p_exercises) as x(day_key text, key text, plan_weight_kg numeric, set_weight boolean)
  join public.training_days d on d.key = x.day_key
  where e.day_id = d.id and e.key = x.key and x.set_weight;

  -- What left the file is archived, with everything that was logged on it.
  update public.training_days d set active = false
  where d.active and not exists (select 1 from jsonb_to_recordset(p_days) as x(key text) where x.key = d.key);
  update public.training_exercises e set active = false
  where e.active and not exists (
    select 1 from jsonb_to_recordset(p_exercises) as x(day_key text, key text)
    join public.training_days d on d.key = x.day_key
    where d.id = e.day_id and x.key = e.key
  );

  update public.training_plan_state s set hash = p_hash, plan = p_plan, synced_at = now() where s.id;
  return 'applied';
end;
$$;

-- ── updated_at, the lock, the policies and the grants, on every table ────────
do $$
declare
  t text;
begin
  foreach t in array array['training_days','training_exercises','training_sessions','training_sets','training_daily','training_weeks','training_times']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.training_set_updated_at()', t || '_updated_at', t);
  end loop;

  foreach t in array array['training_days','training_exercises','training_plan_state','training_sessions','training_sets','training_prs','training_daily','training_weeks','training_times','training_clips']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using ((select public.training_is_owner())) with check ((select public.training_is_owner()))',
      t || '_owner_all', t
    );
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.training_config enable row level security;
alter table public.training_config force row level security;
revoke all on public.training_config from public, anon, authenticated;
-- Only the role that runs this file can touch it, so the setting is never read or
-- written through the API. training_is_owner() reads it as that role.
drop policy if exists training_config_admin on public.training_config;
create policy training_config_admin on public.training_config for all to current_user using (true) with check (true);

grant usage on schema public to authenticated;
revoke all on function public.training_is_owner() from public, anon;
grant execute on function public.training_is_owner() to authenticated;
revoke all on function public.training_apply_plan(text, text, jsonb, jsonb, jsonb, date) from public, anon;
grant execute on function public.training_apply_plan(text, text, jsonb, jsonb, jsonb, date) to authenticated;
revoke all on function public.training_set_updated_at() from public, anon, authenticated;

-- ── technique clips: a private bucket, for the owner only ────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('training-clips', 'training-clips', false, 52428800, array['video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set
  public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists training_clips_files_select on storage.objects;
create policy training_clips_files_select on storage.objects for select to authenticated
  using (bucket_id = 'training-clips' and (select public.training_is_owner()));
drop policy if exists training_clips_files_insert on storage.objects;
create policy training_clips_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'training-clips' and (select public.training_is_owner()));
drop policy if exists training_clips_files_delete on storage.objects;
create policy training_clips_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'training-clips' and (select public.training_is_owner()));

-- The API learns about the new tables now and not in a few minutes.
notify pgrst, 'reload schema';

commit;
