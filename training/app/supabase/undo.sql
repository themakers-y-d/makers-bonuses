-- ── Take the workout app out of this project, for good ───────────────────────
-- Deletes every workout, set and note of this app. There is no way back.
-- Only objects named training_*: nothing of another app in the same project is touched.
-- Videos: first empty the bucket training-clips in Storage, in the dashboard. It can be
-- deleted there too. Supabase does not let SQL delete files.
begin;
drop policy if exists training_clips_files_select on storage.objects;
drop policy if exists training_clips_files_insert on storage.objects;
drop policy if exists training_clips_files_delete on storage.objects;
drop function if exists public.training_apply_plan(text, text, jsonb, jsonb, jsonb, date);
drop table if exists
  public.training_clips, public.training_times, public.training_weeks, public.training_daily, public.training_prs,
  public.training_sets, public.training_sessions, public.training_plan_state, public.training_exercises,
  public.training_days, public.training_config;
drop function if exists public.training_is_owner();
drop function if exists public.training_set_updated_at();
commit;
