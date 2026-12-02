-- Revoke Data API execute on SECURITY DEFINER functions.
--
-- Postgres grants EXECUTE to PUBLIC on new functions, and Supabase also grants
-- it to anon and authenticated. That is what Security Advisor lints
-- 0028_anon_security_definer_function_executable and
-- 0029_authenticated_security_definer_function_executable report.
--
-- Trigger and event-trigger functions are invoked by the trigger machinery,
-- not by PostgREST, so anon and authenticated lose EXECUTE. RLS helpers are
-- still executed as the querying role when a policy is checked, so
-- authenticated keeps EXECUTE and anon does not.
--
-- bump_membership_on_user_access_change() and touch_updated_at() are
-- SECURITY INVOKER and are left unchanged.
--
-- anon and authenticated are created when missing, matching
-- 20261202000002_rls_and_jwt_hook.sql, so this file applies on Supabase and
-- on plain Postgres 16.

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
end
$roles$;

revoke execute on function public.bump_membership_on_grant_change() from authenticated, anon, public;
revoke execute on function public.enforce_user_column_privileges() from authenticated, anon, public;
revoke execute on function public.handle_new_user() from authenticated, anon, public;

-- Installed by Supabase on cricscout-beta. Not created by our migrations, so
-- a fresh local database must skip this revoke.
do $rls_auto_enable$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from authenticated, anon, public;
  end if;
end
$rls_auto_enable$;

revoke execute on function public.can_view_opponent_team(uuid) from anon, public;
revoke execute on function public.has_league_access(uuid) from anon, public;
revoke execute on function public.is_admin() from anon, public;
revoke execute on function public.is_approved_user() from anon, public;
revoke execute on function public.is_tagged(uuid) from anon, public;
revoke execute on function public.non_admin_user_update_ok(uuid, text, text, text, integer) from anon, public;

grant execute on function public.can_view_opponent_team(uuid) to authenticated;
grant execute on function public.has_league_access(uuid) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_approved_user() to authenticated;
grant execute on function public.is_tagged(uuid) to authenticated;
grant execute on function public.non_admin_user_update_ok(uuid, text, text, text, integer) to authenticated;
