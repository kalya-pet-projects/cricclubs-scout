import { useEffect, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { api as defaultApi, type Api } from '../api/client'
import type { AdminLists, Grant, GrantInput, League, Me, Scope, TeamSummary } from '../api/types'
import { Shell } from '../components/Shell'
import { canAccessAdmin } from '../lib/access'

export function AdminPage({ api = defaultApi, me, onChanged, onSignOut }: { api?: Api; me: Me; onChanged?: (me: Me) => void; onSignOut?: () => void }) {
  const [lists, setLists] = useState<AdminLists | null>(null)
  const [leagues, setLeagues] = useState<League[]>([])
  const [teamsByLeague, setTeamsByLeague] = useState<Record<string, TeamSummary[]>>({})
  const [drafts, setDrafts] = useState<Record<string, GrantInput>>({})
  const [grants, setGrants] = useState<Record<string, GrantInput[]>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const location = useLocation()
  const [params] = useSearchParams()
  const allowed = canAccessAdmin(me)
  const showLeagues = params.get('tab') === 'leagues' || location.hash === '#leagues'

  useEffect(() => {
    if (!allowed) return
    let cancel = false
    ;(async () => {
      const [users, leagueList] = await Promise.all([api.adminList(), api.getLeagues()])
      const pairs = await Promise.all(leagueList.map(async league => [league.id, await api.getTeams(league.id)] as const))
      if (cancel) return
      const byLeague = Object.fromEntries(pairs)
      setLists(users)
      setLeagues(leagueList)
      setTeamsByLeague(byLeague)
      setDrafts(Object.fromEntries(users.pending.map(user => [user.id, defaultApprove(user, leagueList, byLeague)])))
      setGrants(Object.fromEntries(users.active.map(user => [user.id, user.grants.map(toGrantInput)])))
    })().catch(err => {
      if (!cancel) setError(err instanceof Error ? err.message : 'Could not load the admin queue')
    })
    return () => { cancel = true }
  }, [api, allowed])

  async function approve(userId: string) {
    const draft = drafts[userId]
    if (!draft?.league) return
    if (draft.scope === 'team' && !draft.team) return
    setError(null)
    const updated = await api.adminApprove(userId, { grants: [draft] })
    setLists(current => current && ({
      pending: current.pending.filter(user => user.id !== userId),
      active: [...current.active, updated],
    }))
    setGrants(current => ({
      ...current,
      [userId]: updated.grants.map(toGrantInput),
    }))
    setMessage(`Approved and tagged ${updated.email}.`)
    if (updated.id === me.id) onChanged?.(updated)
  }

  async function saveGrants(userId: string) {
    setError(null)
    const updated = await api.adminGrants(userId, { grants: grants[userId] ?? [] })
    setLists(current => current && ({
      ...current,
      active: current.active.map(user => user.id === userId ? updated : user),
    }))
    setMessage(`Saved grants for ${updated.email}.`)
    if (updated.id === me.id) onChanged?.(updated)
  }

  async function revoke(userId: string) {
    setError(null)
    const updated = await api.adminRevoke(userId)
    setLists(current => current && ({
      ...current,
      active: current.active.filter(user => user.id !== userId),
    }))
    setMessage(`Revoked ${updated.email}.`)
    if (updated.id === me.id) onChanged?.(updated)
  }

  if (!allowed) {
    return (
      <Shell me={me} onSignOut={onSignOut}>
        <main>
          <section className="card">
            <h1>Admin portal is only available to an approved admin.</h1>
            <p className="hint">Players and pending accounts stay on the scouting page or the approval form.</p>
          </section>
        </main>
      </Shell>
    )
  }

  return (
    <Shell me={me} onSignOut={onSignOut}>
      {error ? <div className="msg" role="alert">{error}</div> : null}
      <main>
        {message ? <p className="ok">{message}</p> : null}
        {showLeagues ? <LeaguesPanel leagues={leagues} ready={lists !== null} /> : null}
        {!showLeagues && !lists ? <section className="card"><p className="note">Loading the queue…</p></section> : null}
        {!showLeagues && lists ? <div id="users">
        {lists ? <section className="card">
          <div className="ch"><span className="ic" aria-hidden="true">📥</span><h2>Pending requests</h2></div>
          {lists.pending.length === 0 ? <p className="note">No pending requests.</p> : null}
          {lists.pending.map(user => {
            const draft = drafts[user.id]
            const teams = teamsByLeague[draft?.league ?? ''] ?? []
            return (
              <article className="grant" key={user.id}>
                <p className="who"><b>{user.email}</b></p>
                <p>Name: <span>{user.requested_name || '—'}</span></p>
                <p>League: <span>{user.requested_league || '—'}</span></p>
                <p>Team: <span>{user.requested_team || '—'}</span></p>
                <div className="stack">
                  <label>
                    League
                    <select
                      aria-label={`League for ${user.email}`}
                      value={draft?.league ?? ''}
                      onChange={event => setDrafts(current => ({
                        ...current,
                        [user.id]: { ...(current[user.id] ?? emptyGrant()), league: event.target.value, team: '' },
                      }))}
                    >
                      {leagues.map(league => <option key={league.id} value={league.id}>{league.name}</option>)}
                    </select>
                  </label>
                  <label>
                    Team
                    <select
                      aria-label={`Team for ${user.email}`}
                      value={draft?.team ?? ''}
                      onChange={event => setDrafts(current => ({
                        ...current,
                        [user.id]: { ...(current[user.id] ?? emptyGrant()), team: event.target.value },
                      }))}
                    >
                      <option value="">Select a team</option>
                      {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
                    </select>
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={draft?.is_tagged ?? true}
                      onChange={event => setDrafts(current => ({
                        ...current,
                        [user.id]: { ...(current[user.id] ?? emptyGrant()), is_tagged: event.target.checked },
                      }))}
                    />
                    Tagged as their team
                  </label>
                  <label>
                    Scope
                    <select
                      aria-label={`Scope for ${user.email}`}
                      value={draft?.scope ?? 'team'}
                      onChange={event => setDrafts(current => ({
                        ...current,
                        [user.id]: { ...(current[user.id] ?? emptyGrant()), scope: event.target.value as Scope },
                      }))}
                    >
                      <option value="team">team</option>
                      <option value="league">league</option>
                    </select>
                  </label>
                  <button type="button" className="btn" onClick={() => { void approve(user.id) }}>Approve & Tag</button>
                </div>
              </article>
            )
          })}
        </section> : null}
        {lists ? <section className="card">
          <div className="ch"><span className="ic" aria-hidden="true">👥</span><h2>Active users</h2></div>
          {lists.active.map(user => (
            <article className="grant" key={user.id}>
              <p className="who"><b>{user.email}</b><span>{user.role} · {user.status}</span></p>
              {(grants[user.id] ?? []).map((item, index) => {
                const teams = teamsByLeague[item.league] ?? []
                return (
                  <div className="stack" key={`${user.id}-${index}`}>
                    <label>
                      League
                      <select
                        aria-label={`League grant ${index + 1} for ${user.email}`}
                        value={item.league}
                        onChange={event => updateGrant(user.id, index, { league: event.target.value, team: '' })}
                      >
                        {leagues.map(league => <option key={league.id} value={league.id}>{league.name}</option>)}
                      </select>
                    </label>
                    <label>
                      Team
                      <select
                        aria-label={`Team grant ${index + 1} for ${user.email}`}
                        value={item.team}
                        onChange={event => updateGrant(user.id, index, { team: event.target.value })}
                      >
                        {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
                      </select>
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={item.is_tagged}
                        onChange={event => updateGrant(user.id, index, { is_tagged: event.target.checked })}
                      />
                      Tagged as their team
                    </label>
                    <label>
                      Scope
                      <select
                        aria-label={`Scope grant ${index + 1} for ${user.email}`}
                        value={item.scope}
                        onChange={event => updateGrant(user.id, index, { scope: event.target.value as Scope })}
                      >
                        <option value="team">team</option>
                        <option value="league">league</option>
                      </select>
                    </label>
                  </div>
                )
              })}
              <div className="row">
                <button type="button" className="btn" onClick={() => { void saveGrants(user.id) }}>Save grants</button>
                <button type="button" className="ghost danger" onClick={() => { void revoke(user.id) }}>Revoke</button>
              </div>
            </article>
          ))}
        </section> : null}
        </div> : null}
      </main>
      <footer>© 2026 Cric Scout</footer>
    </Shell>
  )

  function updateGrant(userId: string, index: number, patch: Partial<GrantInput>) {
    setGrants(current => ({
      ...current,
      [userId]: (current[userId] ?? []).map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    }))
  }
}

function LeaguesPanel({ leagues, ready }: { leagues: League[]; ready: boolean }) {
  return (
    <section className="card" id="leagues">
      <div className="ch"><span className="ic" aria-hidden="true">🏆</span><h2>Leagues</h2></div>
      {!ready ? <p className="note">Loading leagues…</p> : null}
      {ready && leagues.length === 0 ? <p className="note">No leagues yet.</p> : null}
      {ready && leagues.length > 0 ? (
        <ul className="league-list">
          {leagues.map(league => (
            <li key={league.id}>
              <b>{league.name}</b>
              <span className="code">{league.code}</span>
              {league.seasons.length ? (
                <span className="seasons">{league.seasons.map(season => season.label).join(' · ')}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {ready ? <p className="note">Adding a league is coming next. This list is read-only for now.</p> : null}
    </section>
  )
}

function emptyGrant(): GrantInput {
  return { league: '', team: '', is_tagged: true, scope: 'team' }
}

function toGrantInput(item: Grant): GrantInput {
  return { league: item.league_id, team: item.team_id, is_tagged: item.is_tagged, scope: item.scope }
}

function defaultApprove(user: Me, leagues: League[], teamsByLeague: Record<string, TeamSummary[]>): GrantInput {
  const league = leagues.find(item => item.name.toLowerCase() === (user.requested_league ?? '').trim().toLowerCase()) ?? leagues[0]
  const teams = league ? teamsByLeague[league.id] ?? [] : []
  const wanted = (user.requested_team ?? '').trim().toLowerCase()
  const team = teams.find(item => item.name.toLowerCase() === wanted) ?? teams.find(item => item.view === 'self') ?? teams[0]
  return {
    league: league?.id ?? '',
    team: team?.id ?? '',
    is_tagged: true,
    scope: 'team',
  }
}
