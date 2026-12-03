-- Optional Fantasy Premier League team id on an access request.
-- A pending user can tell an admin which FPL entry to recognize. The column
-- is nullable. The positive check matches user_fpl_profiles.fpl_team_id
-- (NULL stays allowed). Apply this migration on deploy before the API writes
-- the new column.
--
-- Idempotent: the column and the check are created only when missing.
-- RLS, grants, and the access-token hook are unchanged. The API writes this
-- column with the service role, the same way it writes requested_name.

alter table public.users
  add column if not exists requested_fpl_team_id integer;

do $requested_fpl_team_id$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'users_requested_fpl_team_id_positive'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_requested_fpl_team_id_positive
      check (requested_fpl_team_id > 0);
  end if;
end
$requested_fpl_team_id$;
