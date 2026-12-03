-- Team logo shown by the web TeamBadge.
-- Nullable on purpose: a team with no CricClubs logo stays null and the UI
-- falls back to initials. Adding a nullable text column does not rewrite the
-- table. RLS policies and security-definer privileges are left unchanged.

alter table public.teams
  add column if not exists logo_url text;
