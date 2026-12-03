import assert from 'node:assert/strict';
import test from 'node:test';
import { dossierCacheKey, ifNoneMatch, periodsFingerprint, quotedEtag } from '../src/dossier/headers.ts';
import { sanitizeDossier } from '../src/dossier/sanitize.ts';
import type { DossierPayload } from '../src/types.ts';
import { MARKER, hasKey } from '../testing/fixture.ts';

function full(): DossierPayload & { scout_notes: string } {
  return {
    overview: { name: 'Dabangg' },
    players: [{ name: 'A' }],
    player_stats: { runs: 10 },
    results: [{ id: 'm1' }],
    grounds: ['G'],
    our_strength: MARKER.strength,
    our_weakness: MARKER.weakness,
    prepare_next_match: MARKER.prepare,
    how_to_beat_them: MARKER.beat,
    scout_notes: 'LEAK_SCOUT_NOTES',
  };
}

test('self keeps preparation fields and drops how to beat them', () => {
  const source = full();
  const out = sanitizeDossier(source, 'self');
  assert.equal(out.our_strength, MARKER.strength);
  assert.equal(out.our_weakness, MARKER.weakness);
  assert.equal(out.prepare_next_match, MARKER.prepare);
  assert.equal(out.overview && typeof out.overview, 'object');
  assert.equal(hasKey(out, 'how_to_beat_them'), false);
  assert.equal(hasKey(out, 'scout_notes'), false);
  assert.equal(JSON.stringify(out).includes(MARKER.beat), false);
  assert.equal(source.how_to_beat_them, MARKER.beat);
});

test('opponent keeps how to beat them and drops preparation fields', () => {
  const source = full();
  const out = sanitizeDossier(source, 'opponent');
  assert.equal(out.how_to_beat_them, MARKER.beat);
  assert.equal(out.players && Array.isArray(out.players), true);
  assert.equal(hasKey(out, 'our_strength'), false);
  assert.equal(hasKey(out, 'our_weakness'), false);
  assert.equal(hasKey(out, 'prepare_next_match'), false);
  assert.equal(hasKey(out, 'scout_notes'), false);
  assert.equal(JSON.stringify(out).includes(MARKER.strength), false);
  assert.equal(source.our_strength, MARKER.strength);
});

test('etag key includes the envelope revision, periods, and the resolved view', () => {
  const periods = ['last5', 'DDCL Fall 2026'];
  const selfKey = dossierCacheKey(4, 'dabangg', 'last5', 'self', periods);
  const opponentKey = dossierCacheKey(4, 'dabangg', 'last5', 'opponent', periods);
  const added = dossierCacheKey(4, 'dabangg', 'last5', 'self', [...periods, 'DDCL Spring 2027']);
  assert.equal(periodsFingerprint(['last5']), '5bb23ed4ec058cb3f58de3409a4bd336');
  assert.equal(periodsFingerprint(periods), periodsFingerprint([...periods]));
  assert.notEqual(periodsFingerprint(periods), periodsFingerprint([...periods].reverse()));
  assert.match(periodsFingerprint(periods), /^[0-9a-f]{32}$/);
  assert.equal(selfKey, `r6:v4:dabangg:last5:self:${periodsFingerprint(periods)}`);
  assert.equal(opponentKey, `r6:v4:dabangg:last5:opponent:${periodsFingerprint(periods)}`);
  assert.notEqual(selfKey, opponentKey);
  assert.notEqual(selfKey, added);
  assert.equal(quotedEtag(selfKey), `"${selfKey}"`);
  assert.notEqual(quotedEtag(selfKey), quotedEtag(opponentKey));
  assert.equal(ifNoneMatch(`W/${quotedEtag(selfKey)}, "other"`, quotedEtag(selfKey)), true);
  assert.equal(ifNoneMatch(quotedEtag(opponentKey), quotedEtag(selfKey)), false);
  assert.equal(ifNoneMatch('"v4:dabangg:last5:self"', quotedEtag(selfKey)), false);
  assert.equal(ifNoneMatch('"v1:dabangg:last5:self"', quotedEtag(selfKey)), false);

  const spaced = dossierCacheKey(4, 'chhavas', 'DDCL Fall 2026', 'self', periods);
  assert.equal(spaced.includes(' '), false);
  assert.equal(spaced.includes('"'), false);
  assert.equal(spaced, `r6:v4:chhavas:${encodeURIComponent('DDCL Fall 2026')}:self:${periodsFingerprint(periods)}`);
  assert.match(quotedEtag(spaced), /^"[!#-\x7E]+"$/);
  assert.equal(quotedEtag('a b"c'), '"a%20b%22c"');
  const fancy = "St. Mary\u2019s 2026";
  assert.match(quotedEtag(dossierCacheKey(1, 'club', fancy, 'opponent', ['last5', fancy])), /^"[!#-\x7E]+"$/);
});
