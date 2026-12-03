import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { collectRewrites, renderBackfillSql } from './backfill-ddcl-scorecards.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDir = join(repo, 'data', 'store');

test('DDCL scorecard files rewrite hashed results links and skip cards with no numeric id', () => {
  const { rows, skipped } = collectRewrites(dataDir);
  assert.equal(rows.length, 204);
  assert.equal(skipped.length, 7);
  const known = rows.find((row) => row.ccMatchId === 'fXYwISd9Yq9bJlwznGVVwA');
  assert.deepEqual(known, {
    ccMatchId: 'fXYwISd9Yq9bJlwznGVVwA',
    displayMatchId: '1453',
    clubId: '1091324',
    from: 'https://cricclubs.com/DublinandDanvilleCricketLeague/results/fXYwISd9Yq9bJlwznGVVwA',
    to: 'https://cricclubs.com/DublinandDanvilleCricketLeague/fullScorecard.do?matchId=1453&clubId=1091324'
  });
  assert.ok(rows.every((row) => row.to.startsWith('https://cricclubs.com/DublinandDanvilleCricketLeague/fullScorecard.do?matchId=')));
  assert.ok(rows.every((row) => row.to.endsWith('&clubId=1091324')));
  assert.ok(rows.every((row) => !row.to.includes('SrcaUsa') && !row.to.includes('nacltennisballcricket')));
  assert.ok(skipped.every((id) => !/^\d+$/.test(id)));
  assert.equal(skipped.includes('fXYwISd9Yq9bJlwznGVVwA'), false);
});

test('backfill SQL updates matches and team_scouting_snapshots and escapes quotes', () => {
  const sql = renderBackfillSql([{
    ccMatchId: "a'b",
    displayMatchId: '1458',
    clubId: '1091324',
    from: "https://cricclubs.com/DublinandDanvilleCricketLeague/results/a'b",
    to: 'https://cricclubs.com/DublinandDanvilleCricketLeague/fullScorecard.do?matchId=1458&clubId=1091324'
  }]);
  assert.match(sql, /a''b/);
  assert.match(sql, /fullScorecard\.do\?matchId=1458&clubId=1091324/);
  assert.match(sql, /update public\.matches as m/);
  assert.match(sql, /update public\.team_scouting_snapshots as snap/);
  assert.match(sql, /l\.cc_code = 'DublinandDanvilleCricketLeague'/);
  assert.equal(sql.includes("a'b"), false);
  assert.match(renderBackfillSql([]), /begin;\ncommit;/);
});
