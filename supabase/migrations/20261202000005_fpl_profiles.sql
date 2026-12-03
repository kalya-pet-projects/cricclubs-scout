-- One Fantasy Premier League entry per CricScout user.
-- The API reads and writes this table with the service role. RLS is the
-- Data API gate: a signed-in user can read and write only their row, and an
-- approved admin can manage every row. New public tables are not granted to
-- the Data API automatically, so authenticated and service_role are granted
-- here. anon is not.

create table public.user_fpl_profiles (
  user_id uuid primary key references public.users (id) on delete cascade,
  fpl_team_id integer not null check (fpl_team_id > 0),
  team_name text,
  manager_name text,
  pinned_league_ids integer[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger user_fpl_profiles_touch_updated_at
  before update on public.user_fpl_profiles
  for each row
  execute function public.touch_updated_at();

alter table public.user_fpl_profiles enable row level security;

create policy user_fpl_profiles_select
  on public.user_fpl_profiles
  for select
  to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()));

create policy user_fpl_profiles_insert
  on public.user_fpl_profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id or (select public.is_admin()));

create policy user_fpl_profiles_update
  on public.user_fpl_profiles
  for update
  to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()))
  with check ((select auth.uid()) = user_id or (select public.is_admin()));

create policy user_fpl_profiles_delete
  on public.user_fpl_profiles
  for delete
  to authenticated
  using ((select public.is_admin()));

revoke all on table public.user_fpl_profiles from public, anon;
grant select, insert, update, delete on table public.user_fpl_profiles to authenticated;

do $service_role$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on table public.user_fpl_profiles to service_role;
  end if;
end
$service_role$;

insert into public.user_fpl_profiles (user_id, fpl_team_id, team_name, manager_name, pinned_league_ids)
select id, 6981430, 'Kalya19', 'Kunal Ugale', array[590560]
from public.users
where lower(email) = 'ugale.kunal@gmail.com'
on conflict (user_id) do update
set fpl_team_id = excluded.fpl_team_id,
    team_name = excluded.team_name,
    manager_name = excluded.manager_name,
    pinned_league_ids = excluded.pinned_league_ids,
    updated_at = now();
