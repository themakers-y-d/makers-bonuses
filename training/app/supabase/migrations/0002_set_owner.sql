-- ── Who the owner is ─────────────────────────────────────────────────────────
-- Before it: Authentication, Users, Add user, with your email and a password.
-- Then write that email below, between the quotes, and run. Safe to run again.
do $$
declare
  v_email text := 'PASTE-YOUR-EMAIL-HERE';
  v_uid   uuid;
begin
  select u.id into v_uid from auth.users u where lower(u.email) = lower(btrim(v_email)) order by u.created_at limit 1;
  if v_uid is null then
    raise exception 'לא נמצא משתמש עם המייל "%". קודם יוצרים משתמש ב-Authentication, Users, Add user, ואז מריצים שוב עם אותו מייל בדיוק.', v_email;
  end if;
  insert into public.training_config (id, owner_uid) values (true, v_uid)
  on conflict (id) do update set owner_uid = excluded.owner_uid;
end $$;

select
  u.email as owner_email,
  (select count(*) from pg_catalog.pg_tables t where t.schemaname = 'public' and t.tablename like 'training\_%') as training_tables
from public.training_config c
join auth.users u on u.id = c.owner_uid;
