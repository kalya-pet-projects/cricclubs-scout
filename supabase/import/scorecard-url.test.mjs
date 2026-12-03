import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DDCL_CLUB_ID,
  DDCL_CODE,
  buildScorecardUrl,
  clubIdFromCard,
  clubIdFromCommentary,
  displayMatchIdFromCard,
  resolveClubId
} from './scorecard-url.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('DDCL hashed ids use displayMatchId and club 1091324', () => {
  const club = resolveClubId({
    leagueCode: DDCL_CODE,
    commentaryUrl: 'https://commentary.cricclubs.com/hls/ai-commentary/prod/1091324/1458/index.m3u8'
  });
  assert.equal(club, DDCL_CLUB_ID);
  assert.equal(
    buildScorecardUrl({
      leagueCode: DDCL_CODE,
      ccMatchId: 'fXYwISd9Yq9bJlwznGVVwA',
      displayMatchId: 1458,
      clubId: club
    }),
    'https://cricclubs.com/DublinandDanvilleCricketLeague/fullScorecard.do?matchId=1458&clubId=1091324'
  );
});

test('DDCL falls back to info.data.matchId, commentary club id, then the configured club', () => {
  const fromInfo = displayMatchIdFromCard({ info: { data: { matchId: '1458' } } });
  assert.equal(fromInfo, '1458');
  assert.equal(
    clubIdFromCommentary('https://commentary.cricclubs.com/hls/ai-commentary/prod/1091324/1458/index.m3u8'),
    '1091324'
  );
  assert.equal(resolveClubId({ leagueCode: DDCL_CODE }), DDCL_CLUB_ID);
  assert.equal(
    buildScorecardUrl({
      leagueCode: DDCL_CODE,
      ccMatchId: 'abc_hash',
      displayMatchId: fromInfo,
      clubId: resolveClubId({ leagueCode: DDCL_CODE })
    }),
    'https://cricclubs.com/DublinandDanvilleCricketLeague/fullScorecard.do?matchId=1458&clubId=1091324'
  );
});

test('a hashed DDCL id without a numeric match id keeps the results link', () => {
  assert.equal(
    buildScorecardUrl({
      leagueCode: DDCL_CODE,
      ccMatchId: 'fXYwISd9Yq9bJlwznGVVwA',
      displayMatchId: '',
      clubId: DDCL_CLUB_ID
    }),
    'https://cricclubs.com/DublinandDanvilleCricketLeague/results/fXYwISd9Yq9bJlwznGVVwA'
  );
  assert.equal(
    buildScorecardUrl({
      leagueCode: 'SomeOtherLeague',
      ccMatchId: 'hashed-id',
      displayMatchId: '1458',
      clubId: ''
    }),
    'https://cricclubs.com/SomeOtherLeague/results/hashed-id'
  );
});

test('MTCA, NACL, and SRCA numeric scorecard urls stay on their own club ids', () => {
  assert.equal(
    buildScorecardUrl({
      leagueCode: 'MountainHouseTracyCricketAssociationMTCA',
      ccMatchId: 'legacy-3403',
      displayMatchId: '9999',
      clubId: resolveClubId({ leagueCode: 'MountainHouseTracyCricketAssociationMTCA', leagueClubId: '14653' })
    }),
    'https://cricclubs.com/MountainHouseTracyCricketAssociationMTCA/fullScorecard.do?matchId=3403&clubId=14653'
  );
  assert.equal(
    buildScorecardUrl({
      leagueCode: 'nacltennisballcricket',
      ccMatchId: '4326',
      clubId: '27594'
    }),
    'https://cricclubs.com/nacltennisballcricket/fullScorecard.do?matchId=4326&clubId=27594'
  );
  assert.equal(
    buildScorecardUrl({
      leagueCode: 'SrcaUsa',
      ccMatchId: '1101',
      clubId: '3899'
    }),
    'https://cricclubs.com/SrcaUsa/fullScorecard.do?matchId=1101&clubId=3899'
  );
  assert.equal(resolveClubId({ leagueCode: 'SrcaUsa' }), '');
  assert.equal(
    resolveClubId({
      leagueCode: 'SrcaUsa',
      leagueClubId: '3899',
      commentaryUrl: 'https://commentary.cricclubs.com/hls/ai-commentary/prod/1091324/1458/index.m3u8'
    }),
    '3899'
  );
  assert.equal(
    buildScorecardUrl({
      leagueCode: 'nacltennisballcricket',
      ccMatchId: '4326',
      clubId: resolveClubId({ leagueCode: 'nacltennisballcricket' })
    }),
    'https://cricclubs.com/nacltennisballcricket/fullScorecard.do?matchId=4326'
  );
});

test('the stored DDCL scorecard for fXYwISd9Yq9bJlwznGVVwA points at match 1453', () => {
  const file = join(
    repo,
    'data/store/leagues/dublinanddanvillecricketleague/scorecards/fXYwISd9Yq9bJlwznGVVwA.json'
  );
  const card = JSON.parse(readFileSync(file, 'utf8'));
  const display = displayMatchIdFromCard(card);
  const club = clubIdFromCard(card, { code: DDCL_CODE });
  assert.equal(display, '1453');
  assert.equal(club, '1091324');
  assert.equal(
    buildScorecardUrl({
      leagueCode: DDCL_CODE,
      ccMatchId: card.header.data.matchId,
      displayMatchId: display,
      clubId: club
    }),
    'https://cricclubs.com/DublinandDanvilleCricketLeague/fullScorecard.do?matchId=1453&clubId=1091324'
  );
});
