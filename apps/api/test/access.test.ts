import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveTeamView } from '../src/auth/access.ts';
import { bearerToken } from '../src/auth/bearer.ts';
import { claims } from '../testing/fixture.ts';

const team = 'dabangg';
const league = 'srca';

test('pending and revoked claims never resolve a view', () => {
  for (const app_status of ['pending', 'revoked'] as const) {
    const taggedAdmin = claims({
      sub: 'u',
      app_status,
      app_role: 'admin',
      tagged_team_ids: [team],
      grants: [{ league, team, scope: 'team' }],
    });
    assert.equal(resolveTeamView(taggedAdmin, team, league, 'self'), null);
    assert.equal(resolveTeamView(taggedAdmin, team, league, 'opponent'), null);
  }
});

test('a tagged player is self even when the query asks for opponent', () => {
  const player = claims({ sub: 'u', tagged_team_ids: [team], grants: [{ league, team, scope: 'team' }] });
  assert.equal(resolveTeamView(player, team, league, 'opponent'), 'self');
  assert.equal(resolveTeamView(player, team, league, 'self'), 'self');
  assert.equal(resolveTeamView(player, team, league), 'self');
});

test('a league grant is opponent for every team in that league and never self', () => {
  const player = claims({ sub: 'u', grants: [{ league, team: '', scope: 'league' }] });
  assert.equal(resolveTeamView(player, team, league, 'self'), 'opponent');
  assert.equal(resolveTeamView(player, 'warriors', league, 'self'), 'opponent');
  assert.equal(resolveTeamView(player, 'chhavas', 'ddcl', 'self'), null);
});

test('a team grant opens only that opponent', () => {
  const player = claims({ sub: 'u', grants: [{ league, team: 'goodfellas', scope: 'team' }] });
  assert.equal(resolveTeamView(player, 'goodfellas', league, 'self'), 'opponent');
  assert.equal(resolveTeamView(player, 'warriors', league), null);
  assert.equal(resolveTeamView(player, team, league), null);
});

test('a team id match does not require the grant league string to agree', () => {
  const player = claims({ sub: 'u', grants: [{ league: 'somewhere-else', team: 'goodfellas', scope: 'team' }] });
  assert.equal(resolveTeamView(player, 'goodfellas', league), 'opponent');
});

test('an approved player with no tag and no grant is denied', () => {
  assert.equal(resolveTeamView(claims({ sub: 'u' }), team, league, 'self'), null);
});

test('admins default to self when tagged and opponent otherwise, and may override', () => {
  const tagged = claims({ sub: 'admin', app_role: 'admin', tagged_team_ids: [team] });
  const plain = claims({ sub: 'admin', app_role: 'admin' });
  assert.equal(resolveTeamView(tagged, team, league), 'self');
  assert.equal(resolveTeamView(tagged, team, league, 'opponent'), 'opponent');
  assert.equal(resolveTeamView(plain, team, league), 'opponent');
  assert.equal(resolveTeamView(plain, team, league, 'self'), 'self');
  assert.equal(resolveTeamView(plain, 'warriors', league, 'sideways'), 'opponent');
});

test('bearer parser accepts one token and rejects other schemes', () => {
  assert.equal(bearerToken(undefined), null);
  assert.equal(bearerToken(''), null);
  assert.equal(bearerToken('Basic abc'), null);
  assert.equal(bearerToken('Bearer'), null);
  assert.equal(bearerToken('Bearer abc def'), null);
  assert.equal(bearerToken('Bearer abc'), 'abc');
  assert.equal(bearerToken('bearer abc'), 'abc');
});
