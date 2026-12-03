import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { ApiError, api as defaultApi, type Api } from '../api/client'
import type { AdminEscalation, AdminLists, CreatedLeague, Grant, GrantInput, League, Me, Scope, TeamSummary } from '../api/types'
import { Shell } from '../components/Shell'
import { canAccessAdmin } from '../lib/access'

export function AdminPage({ api = defaultApi, me, onChanged, onSignOut, onAccountChange }: { api?: Api; me: Me; onChanged?: (me: Me) => void; onSignOut?: () => void; onAccountChange?: (me: Me) => void }) {
  const [lists, setLists] = useState<AdminLists | null>(null)
  const [escalations, setEscalations] = useState<AdminEscalation[]>([])
  const [resolvingId, setResolvingId] = useState<string | null>(null)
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
  const showEscalations = params.get('tab') === 'escalations' || location.hash === '#escalations'

  useEffect(() => {
    if (!allowed) return
    let cancel = false
    ;(async () => {
      const [users, leagueList, openEscalations] = await Promise.all([api.adminList(), api.getLeagues(), api.adminListEscalations('open')])
      const pairs = await Promise.all(leagueList.map(async league => [league.id, await api.getTeams(league.id)] as const))
      if (cancel) return
      const byLeague = Object.fromEntries(pairs)
      setLists(users)
      setEscalations(openEscalations)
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

  async function resolveEscalation(disputeId: string, action: 'approve' | 'reject') {
    setError(null)
    setResolvingId(disputeId)
    try {
      const resolved = await api.adminResolveEscalation(disputeId, action)
      setEscalations(current => current.filter(item => item.id !== disputeId))
      setMessage(
        action === 'approve'
          ? `Transferred ${resolved.team_name || resolved.team_id} claim to ${resolved.challenger_email}.`
          : `Rejected escalation for ${resolved.team_name || resolved.team_id}.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve escalation')
    } finally {
      setResolvingId(null)
    }
  }

  if (!allowed) {
    return (
      <Shell me={me} onSignOut={onSignOut} onAccountChange={onAccountChange}>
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
    <Shell me={me} onSignOut={onSignOut} onAccountChange={onAccountChange}>
      {error ? <div className="msg" role="alert">{error}</div> : null}
      <main>
        {message ? <p className="ok">{message}</p> : null}
        {showLeagues ? <LeaguesPanel api={api} leagues={leagues} ready={lists !== null} onLeagues={setLeagues} /> : null}
        {showEscalations ? (
          <EscalationsPanel
            escalations={escalations}
            ready={lists !== null}
            resolvingId={resolvingId}
            onResolve={resolveEscalation}
          />
        ) : null}
        {!showLeagues && !showEscalations && !lists ? <section className="card"><p className="note">Loading the queue…</p></section> : null}
        {!showLeagues && !showEscalations && lists ? <div id="users">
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
                {user.requested_fpl_team_id != null ? <p>FPL Team ID: <span>{user.requested_fpl_team_id}</span></p> : null}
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
    </Shell>
  )

  function updateGrant(userId: string, index: number, patch: Partial<GrantInput>) {
    setGrants(current => ({
      ...current,
      [userId]: (current[userId] ?? []).map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    }))
  }
}

function LeaguesPanel({
  api,
  leagues,
  ready,
  onLeagues,
}: {
  api: Api
  leagues: League[]
  ready: boolean
  onLeagues: (next: League[]) => void
}) {
  return (
    <section className="card" id="leagues">
      <div className="ch"><span className="ic" aria-hidden="true">🏆</span><h2>Leagues</h2></div>
      {!ready ? <p className="note">Loading leagues…</p> : <AddLeagueForm api={api} leagues={leagues} onLeagues={onLeagues} />}
      {ready && leagues.length === 0 ? <p className="note">No leagues yet.</p> : null}
      {ready && leagues.length > 0 ? <LeagueTable leagues={leagues} /> : null}
    </section>
  )
}

function LeagueTable({ leagues }: { leagues: League[] }) {
  return (
    <div className="league-table-wrap">
      <table className="league-table">
        <caption className="sr">League catalog</caption>
        <thead>
          <tr>
            <th>League</th>
            <th>Code</th>
            <th>CricClubs ID</th>
          </tr>
        </thead>
        <tbody>
          {leagues.map(league => (
            <tr key={league.id}>
              <td>
                <b>{league.name}</b>
                {league.seasons.length ? (
                  <span className="seasons">{league.seasons.map(season => season.label).join(' · ')}</span>
                ) : null}
              </td>
              <td>{league.cc_code || league.code}</td>
              <td>{league.cc_league_id || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function AddLeagueForm({
  api,
  leagues,
  onLeagues,
}: {
  api: Api
  leagues: League[]
  onLeagues: (next: League[]) => void
}) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [club, setClub] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedName = name.trim()
    const trimmedCode = code.trim()
    const trimmedClub = club.trim()
    const problem = leagueProblem(trimmedName, trimmedCode, trimmedClub)
    if (problem) {
      setNotice(null)
      setError(problem)
      return
    }

    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const created = await api.adminCreateLeague({
        name: trimmedName,
        cc_code: trimmedCode,
        cc_league_id: trimmedClub,
      })
      let next = leagues
      try {
        next = await api.getLeagues()
      } catch {
        next = leagues
      }
      if (!next.some(league => league.id === created.id)) next = [...next, leagueFromCreated(created)]
      onLeagues(next)
      if (!mounted.current) return
      setName('')
      setCode('')
      setClub('')
      setNotice(`Added ${created.name}.`)
    } catch (err) {
      if (!mounted.current) return
      setError(addLeagueError(err))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <form className="league-form" noValidate aria-label="Add league" onSubmit={event => { void onSubmit(event) }}>
      <h3>Add a league</h3>
      <label>
        League name
        <input
          value={name}
          onChange={event => { setName(event.target.value); setNotice(null) }}
          placeholder="Dublin & Danville Cricket League"
          autoComplete="off"
          disabled={busy}
        />
      </label>
      <label>
        Short code
        <input
          value={code}
          onChange={event => { setCode(event.target.value); setNotice(null) }}
          placeholder="DDCL"
          autoComplete="off"
          disabled={busy}
          spellCheck={false}
        />
      </label>
      <label>
        CricClubs club ID or URL
        <input
          value={club}
          onChange={event => { setClub(event.target.value); setNotice(null) }}
          placeholder="https://cricclubs.com/DDCL or 1234"
          autoComplete="off"
          disabled={busy}
          spellCheck={false}
        />
      </label>
      {error ? <div className="msg" role="alert">{error}</div> : null}
      {notice ? <p className="ok" role="status">{notice}</p> : null}
      <button type="submit" className="btn" disabled={busy} aria-busy={busy}>
        {busy ? 'Adding…' : 'Add league'}
      </button>
    </form>
  )
}

function leagueProblem(name: string, code: string, club: string): string | null {
  if (!name) return 'Enter a league name.'
  if (name.length > 120) return 'League name must be 120 characters or fewer.'
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(code)) {
    return 'Enter a short code using letters, numbers, hyphens, or underscores, up to 32 characters.'
  }
  if (!club) return 'Enter a CricClubs club ID or URL.'
  return null
}

function leagueFromCreated(created: CreatedLeague): League {
  return { ...created, seasons: [] }
}

function addLeagueError(err: unknown): string {
  if (err instanceof ApiError) {
    const code = errorCode(err.message)
    if (err.status === 409 || code === 'league_exists') {
      return 'A league with that short code or CricClubs ID already exists.'
    }
    if (err.status === 400 || code === 'invalid_field' || code === 'forbidden_field' || code === 'invalid_body') {
      return 'Check the league name, short code, and CricClubs ID.'
    }
    if (err.status === 403) return 'Only an approved admin can add a league.'
  }
  return 'Could not add the league.'
}

function errorCode(message: string): string | null {
  try {
    const body = JSON.parse(message) as { error?: unknown }
    return typeof body.error === 'string' ? body.error : null
  } catch {
    return null
  }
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


function EscalationsPanel({
  escalations,
  ready,
  resolvingId,
  onResolve,
}: {
  escalations: AdminEscalation[]
  ready: boolean
  resolvingId: string | null
  onResolve: (disputeId: string, action: 'approve' | 'reject') => Promise<void>
}) {
  return (
    <section className="card" id="escalations">
      <div className="ch">
        <span className="ic" aria-hidden="true">⚠️</span>
        <h2>Escalations</h2>
      </div>
      {!ready ? <p className="note">Loading escalations…</p> : null}
      {ready && escalations.length === 0 ? <p className="note">No open claim escalations.</p> : null}
      {escalations.map(item => (
        <article className="grant escalation-card" key={item.id}>
          <p className="who">
            <b>{item.team_name || item.team_id}</b>
            {item.league_name ? ` · ${item.league_name}` : ''}
          </p>
          <p>
            CricClubs profile:{' '}
            <a href={item.player_url} target="_blank" rel="noreferrer">
              {item.player_name || item.cricclubs_player_id}
            </a>
          </p>
          <p>Current holder: <span>{item.existing_holder_email}</span></p>
          <p>Challenger: <span>{item.challenger_email}</span></p>
          {item.note ? <p>Note: <span>{item.note}</span></p> : null}
          <div className="claim-actions">
            <button
              type="button"
              className="btn"
              disabled={resolvingId === item.id}
              onClick={() => { void onResolve(item.id, 'approve') }}
            >
              Approve transfer
            </button>
            <button
              type="button"
              className="ghost"
              disabled={resolvingId === item.id}
              onClick={() => { void onResolve(item.id, 'reject') }}
            >
              Reject
            </button>
          </div>
        </article>
      ))}
    </section>
  )
}
