import { useEffect, useState } from 'react'
import { api as defaultApi, type Api } from '../api/client'
import type { AdminLists, ApproveBody, GrantInput, League, Me, Scope, TeamSummary } from '../api/types'
import { Brand } from '../components/ui'
import { canAccessAdmin } from '../lib/access'

export function AdminPage({ api = defaultApi, me, onChanged, onSignOut }: { api?: Api; me: Me; onChanged?: (me: Me) => void; onSignOut?: () => void }) {
  const [lists, setLists] = useState<AdminLists | null>(null)
  const [leagues, setLeagues] = useState<League[]>([])
  const [teamsByLeague, setTeamsByLeague] = useState<Record<string, TeamSummary[]>>({})
  const [drafts, setDrafts] = useState<Record<string, ApproveBody>>({})
  const [grants, setGrants] = useState<Record<string, GrantInput[]>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const allowed = canAccessAdmin(me)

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
      setGrants(Object.fromEntries(users.active.map(user => [user.id, user.grants.map(item => ({
        league_id: item.league_id,
        team_id: item.team_id,
        is_tagged: item.is_tagged,
        scope: item.scope,
      }))])))
    })().catch(err => {
      if (!cancel) setError(err instanceof Error ? err.message : 'Could not load the admin queue')
    })
    return () => { cancel = true }
  }, [api, allowed])

  async function approve(userId: string) {
    const draft = drafts[userId]
    if (!draft?.team_id || !draft.league_id) return
    setError(null)
    const updated = await api.adminApprove(userId, draft)
    setLists(current => current && ({
      pending: current.pending.filter(user => user.id !== userId),
      active: [...current.active, updated],
    }))
    setGrants(current => ({
      ...current,
      [userId]: updated.grants.map(item => ({
        league_id: item.league_id,
        team_id: item.team_id,
        is_tagged: item.is_tagged,
        scope: item.scope,
      })),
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
      <>
        <div className="sticky" id="bar">
          <Brand />
          <div className="row"><a className="btn" href="/">Scout</a></div>
        </div>
        <main>
          <section className="card">
            <h1>Admin portal is only available to an approved admin.</h1>
            <p className="hint">Players and pending accounts stay on the scouting page or the approval form.</p>
          </section>
        </main>
      </>
    )
  }

  return (
    <>
      <div className="sticky" id="bar">
        <Brand league="Admin" />
        <div className="row">
          <a className="btn" href="/">Scout</a>
          <button type="button" className="ghost" onClick={() => onSignOut?.()}>Sign out</button>
        </div>
      </div>
      {error ? <div className="msg" role="alert">{error}</div> : null}
      <main>
        {message ? <p className="ok">{message}</p> : null}
        {!lists ? <section className="card"><p className="note">Loading the queue…</p></section> : null}
        {lists ? <section className="card">
          <div className="ch"><span className="ic" aria-hidden="true">📥</span><h2>Pending requests</h2></div>
          {lists.pending.length === 0 ? <p className="note">No pending requests.</p> : null}
          {lists.pending.map(user => {
            const draft = drafts[user.id]
            const teams = teamsByLeague[draft?.league_id ?? ''] ?? []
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
                      value={draft?.league_id ?? ''}
                      onChange={event => setDrafts(current => ({
                        ...current,
                        [user.id]: { ...(current[user.id] ?? emptyApprove()), league_id: event.target.value, team_id: '' },
                      }))}
                    >
                      {leagues.map(league => <option key={league.id} value={league.id}>{league.name}</option>)}
                    </select>
                  </label>
                  <label>
                    Team
                    <select
                      aria-label={`Team for ${user.email}`}
                      value={draft?.team_id ?? ''}
                      onChange={event => setDrafts(current => ({
                        ...current,
                        [user.id]: { ...(current[user.id] ?? emptyApprove()), team_id: event.target.value },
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
                        [user.id]: { ...(current[user.id] ?? emptyApprove()), is_tagged: event.target.checked },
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
                        [user.id]: { ...(current[user.id] ?? emptyApprove()), scope: event.target.value as Scope },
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
                const teams = teamsByLeague[item.league_id] ?? []
                return (
                  <div className="stack" key={`${user.id}-${index}`}>
                    <label>
                      League
                      <select
                        aria-label={`League grant ${index + 1} for ${user.email}`}
                        value={item.league_id}
                        onChange={event => updateGrant(user.id, index, { league_id: event.target.value, team_id: '' })}
                      >
                        {leagues.map(league => <option key={league.id} value={league.id}>{league.name}</option>)}
                      </select>
                    </label>
                    <label>
                      Team
                      <select
                        aria-label={`Team grant ${index + 1} for ${user.email}`}
                        value={item.team_id}
                        onChange={event => updateGrant(user.id, index, { team_id: event.target.value })}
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
      </main>
      <footer>© 2026 Cric Scout</footer>
    </>
  )

  function updateGrant(userId: string, index: number, patch: Partial<GrantInput>) {
    setGrants(current => ({
      ...current,
      [userId]: (current[userId] ?? []).map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    }))
  }
}

function emptyApprove(): ApproveBody {
  return { league_id: '', team_id: '', is_tagged: true, scope: 'team' }
}

function defaultApprove(user: Me, leagues: League[], teamsByLeague: Record<string, TeamSummary[]>): ApproveBody {
  const league = leagues.find(item => item.name.toLowerCase() === (user.requested_league ?? '').trim().toLowerCase()) ?? leagues[0]
  const teams = league ? teamsByLeague[league.id] ?? [] : []
  const wanted = (user.requested_team ?? '').trim().toLowerCase()
  const team = teams.find(item => item.name.toLowerCase() === wanted) ?? teams.find(item => item.group === 'mine') ?? teams[0]
  return {
    league_id: league?.id ?? '',
    team_id: team?.id ?? '',
    is_tagged: true,
    scope: 'team',
  }
}
