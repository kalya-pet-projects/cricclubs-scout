import { useEffect, useRef, useState } from 'react'
import { api as defaultApi, type Api } from '../api/client'
import type { Dossier, Me, TeamSummary } from '../api/types'
import { ReportView } from '../components/ReportView'
import { Brand, TeamBadge } from '../components/ui'
import { canAccessAdmin } from '../lib/access'
import { periodOptions, tabsForView } from '../lib/tabs'
import { initialTeamId } from '../lib/teams'

const TEAM_KEY = 'cric-scout-team'

export function ScoutingPage({ api = defaultApi, me: meProp, onSignOut }: { api?: Api; me?: Me; onSignOut?: () => void }) {
  const [me, setMe] = useState<Me | null>(meProp ?? null)
  const [teams, setTeams] = useState<TeamSummary[]>([])
  const [teamId, setTeamId] = useState<string | null>(null)
  const [periodId, setPeriodId] = useState<string | null>(null)
  const [dossier, setDossier] = useState<Dossier | null>(null)
  const [tab, setTab] = useState('overview')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const request = useRef(0)
  const ready = useRef(false)

  useEffect(() => {
    const bar = document.getElementById('bar')
    if (bar) document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`)
  })

  useEffect(() => {
    let cancel = false
    ready.current = false
    setLoading(true)
    setError(null)
    ;(async () => {
      const who = meProp ?? await api.getMe()
      const leagueIds = who.role === 'admin' && who.status === 'approved'
        ? (await api.getLeagues()).map(league => league.id)
        : [...new Set(who.grants.map(item => item.league_id).filter(Boolean))]
      const groups = await Promise.all(leagueIds.map(id => api.getTeams(id)))
      const list = dedupe(groups.flat())
      const initial = initialTeamId(list, sessionStorage.getItem(TEAM_KEY))
      const next = initial ? await api.getDossier(initial) : null
      if (cancel) return
      setMe(who)
      setTeams(list)
      setTeamId(initial)
      setDossier(next)
      if (next) {
        const options = periodOptions(next.periods)
        const period = options.some(item => item.id === next.period.id) ? next.period.id : options[0]?.id ?? null
        setPeriodId(period)
        setTab(current => tabsForView(next.view).some(item => item.id === current) ? current : 'overview')
      }
      ready.current = true
      setLoading(false)
    })().catch(err => {
      if (cancel) return
      setError(err instanceof Error ? err.message : 'Could not load the dossier')
      setLoading(false)
    })
    return () => { cancel = true }
  }, [api, meProp])

  useEffect(() => {
    if (!ready.current || !teamId) return
    const token = ++request.current
    let cancel = false
    api.getDossier(teamId, periodId ?? undefined).then(next => {
      if (cancel || token !== request.current) return
      setDossier(next)
      setTab(current => tabsForView(next.view).some(item => item.id === current) ? current : 'overview')
      setError(null)
    }).catch(err => {
      if (!cancel) setError(err instanceof Error ? err.message : 'Could not load the dossier')
    })
    return () => { cancel = true }
  }, [api, teamId, periodId])

  const options = dossier ? periodOptions(dossier.periods) : []
  const periodValue = options.some(item => item.id === periodId) ? periodId ?? '' : options[0]?.id ?? ''
  const tabs = dossier ? tabsForView(dossier.view) : []
  const mine = teams.filter(team => team.group === 'mine')
  const opponents = teams.filter(team => team.group === 'opponent')

  function chooseTeam(id: string) {
    setTeamId(id)
    sessionStorage.setItem(TEAM_KEY, id)
    setTab('overview')
  }

  return (
    <>
      <div className="sticky" id="bar">
        <Brand league={dossier?.team.league_name ?? me?.requested_league ?? undefined} />
        <div className="row">
          {teams.length ? (
            <>
              <label className="sr" htmlFor="team">Team</label>
              <select id="team" value={teamId ?? ''} onChange={event => chooseTeam(event.target.value)}>
                {mine.length ? (
                  <optgroup label="My Team">
                    {mine.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
                  </optgroup>
                ) : null}
                {opponents.length ? (
                  <optgroup label="Opponents">
                    {opponents.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
                  </optgroup>
                ) : null}
              </select>
            </>
          ) : null}
          {canAccessAdmin(me) ? <a className="btn" href="/admin">Admin</a> : null}
          <button type="button" className="ghost" onClick={() => onSignOut?.()}>Sign out</button>
        </div>
      </div>
      {error ? <div className="msg" role="alert">{error}</div> : null}
      {loading && !dossier ? (
        <main>
          <div className="prog">
            <div className="pitch" aria-hidden="true"><div className="pball" /></div>
            <b>Loading the dossier</b>
          </div>
        </main>
      ) : null}
      {!loading && !dossier ? (
        <main>
          <section className="welcome">
            <div className="wball" aria-hidden="true" />
            <h1>No team <span>yet.</span></h1>
            <p>An admin has to tag you to a team before scouting opens.</p>
          </section>
        </main>
      ) : null}
      {dossier && teamId ? (
        <>
          <div className="dock">
            <div className="dock-in">
              <div className="dock-team">
                <div className="dock-face"><TeamBadge name={dossier.team.name} logo={dossier.team.logo} /></div>
                <div className="dock-id">
                  <div className="dock-name" title={dossier.team.name}>{dossier.team.name}</div>
                  <div className="dock-sub">{dossier.view === 'self' ? 'My Team' : 'Opponent'} · {dossier.period.label} · {dossier.match_count} matches</div>
                  <div className="scan-when">{dossier.scan_line}</div>
                </div>
                <div className="dock-period">
                  <label className="sr" htmlFor="period">Period</label>
                  <select
                    id="period"
                    value={periodValue}
                    onChange={event => {
                      const next = event.target.value
                      if (options.some(item => item.id === next)) setPeriodId(next)
                    }}
                  >
                    {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </div>
              </div>
              <div className="page-tabs" role="tablist" aria-label="Team sections">
                {tabs.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`tab-${item.id}`}
                    aria-selected={tab === item.id}
                    aria-controls="panel"
                    className={tab === item.id ? 'on' : ''}
                    onClick={() => {
                      setTab(item.id)
                      window.scrollTo(0, 0)
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <main>
            <ReportView dossier={dossier} tab={tab} />
          </main>
        </>
      ) : null}
      <footer>© 2026 Cric Scout</footer>
    </>
  )
}

function dedupe(teams: TeamSummary[]): TeamSummary[] {
  const seen = new Set<string>()
  return teams.filter(team => {
    if (seen.has(team.id)) return false
    seen.add(team.id)
    return true
  })
}
