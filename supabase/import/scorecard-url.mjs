// Public CricClubs scorecard links.
//
// Legacy leagues (MTCA, NACL, SRCA) already store a numeric match id
// (`4326` or `legacy-4326`) plus a numeric club id. Those stay on
// fullScorecard.do?matchId=<num>&clubId=<club>.
//
// DDCL stores an encrypted match id. CricClubs rejects
// /DublinandDanvilleCricketLeague/results/<hash>. The working link uses
// header.data.displayMatchId (or info.data.matchId) and club 1091324:
//   fullScorecard.do?matchId=<displayMatchId>&clubId=1091324
// A hashed id with no numeric match id stays on /results/<hash>.

export const DDCL_CODE = 'DublinandDanvilleCricketLeague';
export const DDCL_CLUB_ID = '1091324';

export function numericId(value) {
  if (value == null) return '';
  const text = String(value).trim();
  return /^\d+$/.test(text) ? text : '';
}

/** `legacy-3403` and plain `4326` are numeric CricClubs match ids. Hashes are not. */
export function ccNumericMatchId(ccMatchId) {
  const raw = ccMatchId == null ? '' : String(ccMatchId).trim();
  const legacy = /^legacy-(\d+)$/.exec(raw);
  if (legacy) return legacy[1];
  return numericId(raw);
}

export function clubIdFromCommentary(url) {
  const text = String(url || '');
  const prod = text.match(/\/prod\/(\d+)\/\d+(?:\/|$)/);
  if (prod) return prod[1];
  const query = text.match(/[?&]clubId=(\d+)\b/);
  return query ? query[1] : '';
}

export function displayMatchIdFromCard(card) {
  const header = (card && card.header && card.header.data) || {};
  const info = (card && card.info && card.info.data) || {};
  return numericId(header.displayMatchId) || numericId(info.matchId);
}

/**
 * Club id precedence: league.clubId, a per-match id, aiCommentaryUrl
 * (`.../prod/<clubId>/<matchId>/...`), then the DDCL club id.
 * The DDCL constant is never applied to another league.
 */
export function resolveClubId({ leagueCode, leagueClubId, matchClubId, commentaryUrl } = {}) {
  return numericId(leagueClubId)
    || numericId(matchClubId)
    || clubIdFromCommentary(commentaryUrl)
    || (leagueCode === DDCL_CODE ? DDCL_CLUB_ID : '');
}

export function clubIdFromCard(card, league) {
  const header = (card && card.header && card.header.data) || {};
  return resolveClubId({
    leagueCode: league && league.code,
    leagueClubId: league && league.clubId,
    commentaryUrl: header.aiCommentaryUrl
  });
}

export function resultsScorecardUrl(leagueCode, ccMatchId) {
  const code = leagueCode == null ? '' : String(leagueCode).trim();
  const rawId = ccMatchId == null ? '' : String(ccMatchId).trim();
  if (!code || !rawId) return '';
  return `https://cricclubs.com/${encodeURIComponent(code)}/results/${encodeURIComponent(rawId)}`;
}

export function fullScorecardUrl(leagueCode, matchId, clubId) {
  const code = leagueCode == null ? '' : String(leagueCode).trim();
  const numeric = numericId(matchId);
  if (!code || !numeric) return '';
  const club = numericId(clubId);
  const clubQuery = club ? `&clubId=${encodeURIComponent(club)}` : '';
  return `https://cricclubs.com/${encodeURIComponent(code)}/fullScorecard.do?matchId=${encodeURIComponent(numeric)}${clubQuery}`;
}

/**
 * Numeric cc match ids (including `legacy-<num>`) keep today's fullScorecard
 * link. Hashed ids upgrade only when both a numeric display match id and a
 * club id are known. Otherwise the hashed /results link is left in place.
 */
export function buildScorecardUrl({ leagueCode, ccMatchId, displayMatchId, clubId } = {}) {
  const code = leagueCode == null ? '' : String(leagueCode).trim();
  if (!code) return '';
  const club = numericId(clubId);
  const fromCc = ccNumericMatchId(ccMatchId);
  if (fromCc) return fullScorecardUrl(code, fromCc, club);
  const display = numericId(displayMatchId);
  if (display && club) return fullScorecardUrl(code, display, club);
  return resultsScorecardUrl(code, ccMatchId);
}
