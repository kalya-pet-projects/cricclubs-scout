import { taggedTeamIds } from '../auth/grants.ts';
import { conflictsWithLeague } from '../leagues/input.ts';
import type {
  AppRole,
  AppStatus,
  DossierSnapshot,
  League,
  NewLeague,
  RequestPatch,
  StoredGrant,
  TeamRecord,
  TeamView,
  UserIdentity,
  UserRecord,
} from '../types.ts';
import { orderPeriods } from './periods.ts';
import { StoreError, type AppStore, type FplProfile, type FplProfileInput } from './types.ts';

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Process-local store for tests and for `node src/server.ts` without Supabase.
 * Returned records are clones, so a caller cannot mutate another view's payload.
 */
export class InMemoryStore implements AppStore {
  private leagues: League[] = [];
  private teams: TeamRecord[] = [];
  private snapshots: DossierSnapshot[] = [];
  private users = new Map<string, UserRecord>();
  private fplProfiles = new Map<string, FplProfile>();

  addLeague(league: League): void {
    this.leagues = this.leagues.filter((item) => item.id !== league.id);
    this.leagues.push(clone(league));
  }

  addTeam(team: TeamRecord): void {
    this.teams = this.teams.filter((item) => item.id !== team.id);
    this.teams.push(clone(team));
  }

  putSnapshot(snapshot: DossierSnapshot): void {
    this.snapshots = this.snapshots.filter(
      (item) => !(item.team_id === snapshot.team_id && item.period === snapshot.period && item.view === snapshot.view),
    );
    this.snapshots.push(clone(snapshot));
  }

  upsertUser(user: UserRecord): void {
    const next = clone(user);
    next.tagged_team_ids = taggedTeamIds(next.grants);
    this.users.set(next.id, next);
  }

  async listLeagues(): Promise<League[]> {
    return clone(this.leagues).sort(byName);
  }

  async createLeague(input: NewLeague): Promise<League> {
    if (this.leagues.some((league) => conflictsWithLeague(league, input))) {
      throw new StoreError('league exists', 'league_exists');
    }
    const league: League = {
      id: crypto.randomUUID(),
      name: input.name,
      code: input.cc_code,
      cc_code: input.cc_code,
      cc_league_id: input.cc_league_id,
    };
    this.leagues.push(league);
    return clone(league);
  }

  async listTeams(leagueId: string): Promise<TeamRecord[]> {
    return clone(this.teams.filter((team) => team.league_id === leagueId)).sort(byName);
  }

  async getTeam(teamId: string): Promise<TeamRecord | null> {
    const team = this.teams.find((item) => item.id === teamId);
    return team ? clone(team) : null;
  }

  async getSnapshot(teamId: string, period: string, view?: TeamView): Promise<DossierSnapshot | null> {
    // Postgres stores one row per view. Local fixtures may omit `view` and keep both variants.
    const exact = view
      ? this.snapshots.find((item) => item.team_id === teamId && item.period === period && item.view === view)
      : undefined;
    const shared = this.snapshots.find((item) => item.team_id === teamId && item.period === period && item.view == null);
    const snapshot = exact ?? shared ?? null;
    return snapshot ? clone(snapshot) : null;
  }

  async listPeriods(teamId: string, view: TeamView): Promise<string[]> {
    const periods = this.snapshots
      .filter((item) => item.team_id === teamId && (item.view === view || item.view == null))
      .map((item) => item.period);
    return orderPeriods(periods);
  }

  async getUser(userId: string): Promise<UserRecord | null> {
    const user = this.users.get(userId);
    return user ? clone(user) : null;
  }

  async listUsers(status?: AppStatus): Promise<UserRecord[]> {
    const users = [...this.users.values()].filter((user) => !status || user.status === status);
    users.sort((a, b) => a.id.localeCompare(b.id));
    return clone(users);
  }

  async updateRequest(userId: string, patch: RequestPatch, identity?: UserIdentity): Promise<UserRecord> {
    let user = this.users.get(userId);
    if (!user) {
      user = blankUser(userId, identity);
      this.users.set(userId, user);
    }
    if (user.status !== 'pending') throw new StoreError('account is not pending', 'not_pending');
    if (patch.requested_name !== undefined) user.requested_name = patch.requested_name;
    if (patch.requested_league !== undefined) user.requested_league = patch.requested_league;
    if (patch.requested_team !== undefined) user.requested_team = patch.requested_team;
    if (patch.requested_fpl_team_id !== undefined) user.requested_fpl_team_id = patch.requested_fpl_team_id;
    return clone(user);
  }

  async approveUser(userId: string, grants?: StoredGrant[], _grantedBy?: string): Promise<UserRecord> {
    const user = this.requireUser(userId);
    if (grants) applyGrants(user, grants);
    user.status = 'approved';
    user.membership_version += 1;
    return clone(user);
  }

  async revokeUser(userId: string): Promise<UserRecord> {
    const user = this.requireUser(userId);
    user.status = 'revoked';
    user.membership_version += 1;
    return clone(user);
  }

  async setGrants(userId: string, grants: StoredGrant[], _grantedBy?: string): Promise<UserRecord> {
    const user = this.requireUser(userId);
    applyGrants(user, grants);
    user.membership_version += 1;
    return clone(user);
  }

  async getFplProfile(userId: string): Promise<FplProfile | null> {
    const profile = this.fplProfiles.get(userId);
    return profile ? clone(profile) : null;
  }

  async upsertFplProfile(userId: string, input: FplProfileInput): Promise<FplProfile> {
    const existing = this.fplProfiles.get(userId);
    const now = new Date().toISOString();
    const next: FplProfile = {
      user_id: userId,
      fpl_team_id: input.fpl_team_id,
      team_name: input.team_name,
      manager_name: input.manager_name,
      pinned_league_ids: [...input.pinned_league_ids],
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    this.fplProfiles.set(userId, next);
    return clone(next);
  }

  private requireUser(userId: string): UserRecord {
    const user = this.users.get(userId);
    if (!user) throw new StoreError('user not found', 'not_found');
    return user;
  }
}

function applyGrants(user: UserRecord, grants: StoredGrant[]): void {
  user.grants = clone(grants);
  user.tagged_team_ids = taggedTeamIds(user.grants);
}

function blankUser(id: string, identity?: UserIdentity): UserRecord {
  const role: AppRole = identity?.role ?? 'player';
  return {
    id,
    status: 'pending',
    role,
    grants: [],
    tagged_team_ids: [],
    membership_version: identity?.membership_version ?? 1,
    requested_name: null,
    requested_league: null,
    requested_team: null,
    requested_fpl_team_id: null,
  };
}

function byName<T extends { name: string; id: string }>(a: T, b: T): number {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
