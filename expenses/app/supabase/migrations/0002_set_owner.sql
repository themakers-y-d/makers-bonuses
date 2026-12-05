-- ── Make yourself the owner ─────────────────────────────────────────────────
-- 1) Supabase, Authentication, Users, Add user, Create new user: your email and
--    a password, with "Auto Confirm User" on.
-- 2) Copy that user's UID (a long id like 1a2b3c4d-....) and paste it below.
-- 3) Run this file. From now on only that user can read or write anything.
insert into public.app_config (id, owner_uid)
values (true, 'PASTE-YOUR-USER-UID-HERE')
on conflict (id) do update set owner_uid = excluded.owner_uid;
