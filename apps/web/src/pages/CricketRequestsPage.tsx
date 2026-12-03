import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError, api as defaultApi, type Api } from '../api/client'
import type { CricketClaim, CricketDispute, League, Me, TeamSummary } from '../api/types'
import { Shell } from '../components/Shell'

interface ConflictState {
  league_id: string
  team_id: string
  player_url: string
  message: string
}

export function CricketRequestsPage({
  api = defaultApi,
  me,
  onSignOut,
  onAccountChange,
}: {
  api?: Api
  me: Me | null
  onSignOut?: () => void
  onAccountChange?: () => void | Promise<void>
}) {
  const [params] = useSearchParams()
  const prefillLeague = params.get('league') ?? ''
  const prefillTeam = params.get('team') ?? ''

  const [leagues, setLeagues] = useState<League[]>([])
  const [teams, setTeams] = useState<TeamSummary[]>([])
  const [leagueId, setLeagueId] = useState(prefillLeague)
  const [teamId, setTeamId] = useState(prefillTeam)
  const [playerUrl, setPlayerUrl] = useState('')
  const [claims, setClaims] = useState<CricketClaim[]>([])
  const [disputes, setDisputes] = useState<CricketDispute[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [success, setSuccess] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<ConflictState | null>(null)
  const [disputeNote, setDisputeNote] = useState('')

  useEffect(() => {
    let cancel = false
    setLoading(true)
    ;(async () => {
      const leagueList = await api.getLeagues()
      if (cancel) return
      setLeagues(leagueList)
      const initialLeague = leagueList.some(l => l.id === prefillLeague)
        ? prefillLeague
        : (leagueList[0]?.id ?? '')
      setLeagueId(initialLeague)
      if (me) {
        const mine = await api.getCricketClaims()
        if (!cancel) {
          setClaims(mine.claims)
          setDisputes(mine.disputes)
        }
      }
    })()
      .catch(err => {
        if (!cancel) setError(err instanceof Error ? err.message : 'Could not load Cricket requests')
      })
      .finally(() => {
        if (!cancel) setLoading(false)
      })
    return () => { cancel = true }
  }, [api, me?.id, prefillLeague])

  useEffect(() => {
    if (!leagueId) {
      setTeams([])
      setTeamId('')
      return
    }
    let cancel = false
    api.getTeams(leagueId)
      .then(list => {
        if (cancel) return
        setTeams(list)
        setTeamId(current => {
          if (prefillTeam && list.some(t => t.id === prefillTeam)) return prefillTeam
          if (current && list.some(t => t.id === current)) return current
          return list[0]?.id ?? ''
        })
      })
      .catch(err => {
        if (!cancel) setError(err instanceof Error ? err.message : 'Could not load teams')
      })
    return () => { cancel = true }
  }, [api, leagueId, prefillTeam])

  async function refreshClaims() {
    if (!me) return
    const mine = await api.getCricketClaims()
    setClaims(mine.claims)
    setDisputes(mine.disputes)
  }

  async function submitClaim(event: FormEvent) {
    event.preventDefault()
    if (!leagueId || !teamId || !playerUrl.trim()) return
    setSubmitting(true)
    setError(null)
    setSuccess(null)
    setConflict(null)
    try {
      const res = await api.claimTeam({
        league_id: leagueId,
        team_id: teamId,
        player_url: playerUrl.trim(),
      })
      await Promise.resolve(onAccountChange?.())
      await refreshClaims()
      setSuccess(`Verified and claimed ${res.claim.team_name || 'your team'}. Self-view scouting is unlocked now.`)
      setPlayerUrl('')
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409 && err.code === 'already_claimed') {
          setConflict({
            league_id: leagueId,
            team_id: teamId,
            player_url: playerUrl.trim(),
            message: err.message || 'This CricClubs player profile is already claimed by another account.',
          })
          return
        }
        if (err.status === 422 && err.code === 'roster_mismatch') {
          setError(err.message || 'Could not verify this CricClubs player profile on the selected team roster.')
          return
        }
        if (err.status === 503 && err.code === 'cricclubs_unavailable') {
          setError(err.message || 'CricClubs could not be reached right now. Please try again in a moment.')
          return
        }
        setError(err.message)
      } else {
        setError(err instanceof Error ? err.message : 'Could not verify your claim right now.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function submitReportFake(event: FormEvent) {
    event.preventDefault()
    if (!conflict) return
    setReporting(true)
    setError(null)
    try {
      await api.reportFakeClaim({
        league_id: conflict.league_id,
        team_id: conflict.team_id,
        player_url: conflict.player_url,
        note: disputeNote.trim() || null,
      })
      await refreshClaims()
      setConflict(null)
      setDisputeNote('')
      setSuccess('Escalated to Admin for review. We will transfer ownership if approved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit escalation.')
    } finally {
      setReporting(false)
    }
  }

  return (
    <Shell me={me} onSignOut={onSignOut}>
      <main>
        <section className="card claim-card">
          <div className="claim-head">
            <div>
              <h1>Cricket Requests</h1>
              <p className="hint">
                Verify your CricClubs player profile to unlock self-view scouting for your team immediately.
              </p>
            </div>
            <Link to="/" className="ghost">Back to Cricket</Link>
          </div>

          {!me ? (
            <div className="claim-signin">
              <p>Sign in to claim your Cricket team and unlock self-view scouting.</p>
              <Link to="/signin" className="btn">Sign in</Link>
            </div>
          ) : (
            <>
              {success ? (
                <div className="ok claim-notice" role="status">
                  <span>{success}</span>
                  {' '}
                  <Link to="/" className="claim-open-link">Open scouting →</Link>
                </div>
              ) : null}
              {error ? <div className="msg" role="alert">{error}</div> : null}

              <form className="claim-form" onSubmit={submitClaim}>
                <div className="claim-grid">
                  <div className="field">
                    <label htmlFor="claim-league">League</label>
                    <select
                      id="claim-league"
                      value={leagueId}
                      disabled={loading || leagues.length === 0}
                      onChange={e => setLeagueId(e.target.value)}
                    >
                      {leagues.map(l => (
                        <option key={l.id} value={l.id}>{l.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="claim-team">Team</label>
                    <select
                      id="claim-team"
                      value={teamId}
                      disabled={loading || teams.length === 0}
                      onChange={e => setTeamId(e.target.value)}
                    >
                      {teams.map(t => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="claim-url">CricClubs player profile URL</label>
                  <input
                    id="claim-url"
                    type="url"
                    required
                    value={playerUrl}
                    onChange={e => setPlayerUrl(e.target.value)}
                    placeholder="https://cricclubs.com/DDCL/viewPlayer.do?playerId=123456"
                  />
                  <span className="hint">
                    Supports both classic <code>viewPlayer.do?playerId=...</code> and <code>/player/...</code> URLs.
                  </span>
                </div>
                <div className="claim-actions">
                  <button type="submit" className="btn" disabled={submitting || !leagueId || !teamId}>
                    {submitting ? 'Verifying…' : 'Verify & claim team'}
                  </button>
                </div>
              </form>

              {conflict ? (
                <form className="claim-conflict" onSubmit={submitReportFake} aria-label="Report fake claim">
                  <p className="claim-conflict-msg">
                    <strong>Already claimed:</strong> {conflict.message}
                  </p>
                  <div className="field">
                    <label htmlFor="dispute-note">Optional note for Admin</label>
                    <textarea
                      id="dispute-note"
                      rows={2}
                      maxLength={500}
                      value={disputeNote}
                      onChange={e => setDisputeNote(e.target.value)}
                      placeholder="Add context to help an admin verify ownership (optional)"
                    />
                  </div>
                  <div className="claim-actions">
                    <button type="submit" className="btn danger" disabled={reporting}>
                      {reporting ? 'Submitting…' : 'Report fake'}
                    </button>
                    <button type="button" className="ghost" onClick={() => setConflict(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : null}
            </>
          )}
        </section>

        {me && claims.length > 0 ? (
          <section className="card claim-list">
            <h2>Your verified profile claims</h2>
            <ul className="claim-rows">
              {claims.map(claim => (
                <li key={claim.id} className="claim-row">
                  <div>
                    <strong>{claim.team_name || claim.team_id}</strong>
                    <span className="claim-meta">
                      {claim.league_name ? ` · ${claim.league_name}` : ''}
                      {claim.player_name ? ` · ${claim.player_name}` : ''}
                    </span>
                  </div>
                  <span className="claim-pill">
                    {claim.verified_via === 'db' ? 'Roster verified' : 'CricClubs verified'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {me && disputes.length > 0 ? (
          <section className="card claim-list">
            <h2>Your escalations</h2>
            <ul className="claim-rows">
              {disputes.map(dispute => (
                <li key={dispute.id} className="claim-row">
                  <div>
                    <strong>{dispute.team_name || dispute.team_id}</strong>
                    <span className="claim-meta">
                      {dispute.league_name ? ` · ${dispute.league_name}` : ''}
                      {dispute.note ? ` · "${dispute.note}"` : ''}
                    </span>
                  </div>
                  <span className={`claim-pill status-${dispute.status}`}>{dispute.status}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </Shell>
  )
}
