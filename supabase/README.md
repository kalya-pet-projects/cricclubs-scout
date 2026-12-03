# CricScout Supabase

Sprint 1 schema, row-level security, and the custom access-token hook. The static site under `site/` does not read this database yet.

## Apply the migrations

With the [Supabase CLI](https://supabase.com/docs/guides/cli) linked to the project:

```bash
supabase db push
```

For a local stack:

```bash
supabase start
supabase migration up
```

`supabase/migrations/20261202000001_initial_schema.sql` creates the tables. `supabase/migrations/20261202000002_rls_and_jwt_hook.sql` enables row-level security and installs `public.custom_access_token_hook`.

Signing up inserts `auth.users` and the `handle_new_user` trigger creates `public.users` with `status = 'pending'` and `role = 'player'`. Promote a person by setting `status` to `approved` (and `role` to `admin` for an admin). `admin_grants` is the league and team access list. `is_tagged` marks the player's own team.

## Enable the access-token hook

The hook copies `app_status`, `app_role`, `mv` (`membership_version`), `grants`, and `tagged_team_ids` onto the JWT. Grants and tagged teams are empty until the user is `approved`. Row-level security still decides every read and write. A tagged player can read `view = 'self'` for their team and cannot read `view = 'opponent'` for that same team. An untagged player with access can read `view = 'opponent'` and cannot read `view = 'self'` for that team.

1. Open the Supabase Dashboard.
2. Go to Authentication -> Hooks.
3. Enable the custom access token hook and select the Postgres function `public.custom_access_token_hook`.

`supabase/config.toml` points a local CLI stack at the same function:

```toml
[auth.hook.custom_access_token]
enabled = true
uri = "pg-functions://postgres/public/custom_access_token_hook"
```

## Tests

```bash
node --test supabase/tests/schema.test.mjs
```

The suite checks both migration files. When `psql` and PostgreSQL (`initdb` and `pg_ctl`) are installed, it also applies the migrations to a temporary database and checks the snapshot rules. Without PostgreSQL, the structural checks still run.

## Refresh DDCL scorecard links

`apps/api` returns `team_scouting_snapshots.payload` as stored. A hashed `results/<id>` URL does not contain `displayMatchId`, so the API cannot repair rows already in Supabase. The importer now writes `fullScorecard.do?matchId=<displayMatchId>&clubId=1091324` for DDCL. To update the live cricscout-beta rows without a re-scrape, point `DATABASE_URL` at that database (Dashboard → Project Settings → Database; use a role that can update `matches` and `team_scouting_snapshots`):

```bash
node supabase/import/backfill-ddcl-scorecards.mjs --dry-run
DATABASE_URL='postgresql://...' node supabase/import/backfill-ddcl-scorecards.mjs
```

`--dry-run` prints how many links can be upgraded. `--sql-out backfill.sql` writes the script without applying it. MTCA, NACL, and SRCA links are not rewritten.
