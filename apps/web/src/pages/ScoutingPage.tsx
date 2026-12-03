import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api as defaultApi, type Api } from '../api/client'
import type { Dossier, League, Me, TeamSummary } from '../api/types'
import { ComingSoon } from '../components/ComingSoon'
import { TabColorLegend } from '../components/TabLegend'
import { ReportView } from '../components/ReportView'
import { Shell } from '../components/Shell'
import { TeamPicker } from '../components/TeamPicker'
import { TeamBadge } from '../components/ui'
import {
  LEAGUE_KEY,
  TEAM_KEY,
  accessibleLeagues,
  initialTeamForLeague,
  pickInitialLeague,
  teamAfterLeagueChange,
  teamsForLeague,
} from '../lib/league'
import { periodOptions, tabsForView } from '../lib/tabs'
import type { FplApi } from '../api/fpl'
import { isFplPath, previewFromPath } from '../lib/sports'
import { FplPage } from './FplPage'

export function ScoutingPage({ api, me, onSignOut, onAccountChange, fplApi }: { api?: Api; me?: Me | null; onSignOut?: () => void; onAccountChange?: (me: Me) => void; fplApi?: FplApi }) {
  const location = useLocation()
  if (isFplPath(location.pathname)) return <FplPage me={me ?? null} onSignOut={onSignOut} onAccountChange={onAccountChange} api={fplApi} />
  return <CricketScouting api={api} me={me} onSignOut={onSignOut} onAccountChange={onAccountChange} />
}

function CricketScouting({ api = defaultApi, me: meProp, onSignOut, onAccountChange }: { api?: Api; me?: Me | null; onSignOut?: () => void; onAccountChange?: (me: Me) => void }) {
  const location = useLocation()
  const preview = previewFromPath(location.pathname)
  const guest = meProp === null
  const [me, setMe] = useState<Me | null>(meProp ?? null)
  const [leagues, setLeagues] = useState<League[]>([])
  const [teams, setTeams] = useState<TeamSummary[]>([])
  const [leagueId, setLeagueId] = useState<string | null>(null)
  const [teamId, setTeamId] = useState<string | null>(null)
  const [periodId, setPeriodId] = useState<string | null>(null)
  const [dossier, setDossier] = useState<Dossier | null>(null)
  const [tab, setTab] = useState('overview')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const request = useRef(0)
  const applied = useRef<string | null>(null)

  useEffect(() => {
    let cancel = false
    const token = ++request.current
    setLoading(true)
    setError(null)
    ;(async () => {
      const who = guest ? null : (meProp ?? await api.getMe())
      let fromApi: League[] = []
      try {
        fromApi = await api.getLeagues()
      } catch {
        fromApi = []
      }
      const leagueList = accessibleLeagues(who, fromApi)
      const groups = await Promise.all(leagueList.map(league => api.getTeams(league.id)))
      const list = dedupe(groups.flat())
      const savedLeague = sessionStorage.getItem(LEAGUE_KEY)
      const savedTeam = sessionStorage.getItem(TEAM_KEY)
      const nextLeague = pickInitialLeague(leagueList, list, who, savedLeague, savedTeam)
      const nextTeam = initialTeamForLeague(list, nextLeague, savedTeam)
      const next = nextTeam ? await api.getDossier(nextTeam) : null
      if (cancel || token !== request.current) return
      const period = next ? chosenPeriod(next) : null
      applied.current = `${nextTeam ?? ''}|${period ?? ''}`
      setMe(who)
      setLeagues(leagueList)
      setTeams(list)
      setLeagueId(nextLeague)
      setTeamId(nextTeam)
      setPeriodId(period)
      setDossier(next)
      if (nextLeague) sessionStorage.setItem(LEAGUE_KEY, nextLeague)
      if (nextTeam) sessionStorage.setItem(TEAM_KEY, nextTeam)
      if (next) setTab(current => tabsForView(next.view).some(item => item.id === current) ? current : 'overview')
      setLoading(false)
    })().catch(err => {
      if (cancel || token !== request.current) return
      setError(err instanceof Error ? err.message : 'Could not load the dossier')
      setLoading(false)
    })
    return () => { cancel = true }
  }, [api, guest, meProp])

  useEffect(() => {
    if (!teamId) return
    const key = `${teamId}|${periodId ?? ''}`
    if (applied.current === key) return
    const token = ++request.current
    let cancel = false
    api.getDossier(teamId, periodId ?? undefined).then(next => {
      if (cancel || token !== request.current) return
      const period = chosenPeriod(next)
      applied.current = `${teamId}|${period ?? ''}`
      setDossier(next)
      setTab(current => tabsForView(next.view).some(item => item.id === current) ? current : 'overview')
      if (period !== periodId) setPeriodId(period)
      setError(null)
      setLoading(false)
    }).catch(err => {
      if (cancel || token !== request.current) return
      setError(err instanceof Error ? err.message : 'Could not load the dossier')
      setLoading(false)
    })
    return () => { cancel = true }
  }, [api, teamId, periodId])

  const options = dossier ? periodOptions(dossier.periods) : []
  const periodValue = options.some(item => item.id === periodId) ? periodId ?? '' : options[0]?.id ?? ''
  const tabs = dossier ? tabsForView(dossier.view) : []
  const visible = teamsForLeague(teams, leagueId)
  const leagueName = leagues.find(league => league.id === leagueId)?.name

  function chooseTeam(id: string) {
    setTeamId(id)
    sessionStorage.setItem(TEAM_KEY, id)
    setTab('overview')
  }

  function chooseLeague(id: string) {
    if (!id || id === leagueId) return
    const nextTeam = teamAfterLeagueChange(teams, id)
    setLeagueId(id)
    sessionStorage.setItem(LEAGUE_KEY, id)
    setTab('overview')
    setDossier(null)
    setLoading(true)
    setError(null)
    setPeriodId(null)
    setTeamId(nextTeam)
    if (nextTeam) sessionStorage.setItem(TEAM_KEY, nextTeam)
    else {
      sessionStorage.removeItem(TEAM_KEY)
      setLoading(false)
    }
  }

  const picks = leagues.length || visible.length ? (
    <>
      {leagues.length ? (
        <div className="pick-field">
          <label className="pick-k" htmlFor="league">League</label>
          <select
            id="league"
            value={leagueId ?? ''}
            disabled={leagues.length < 2}
            className={leagues.length < 2 ? 'league-single' : undefined}
            title={leagueName}
            onChange={event => chooseLeague(event.target.value)}
          >
            {leagues.map(league => <option key={league.id} value={league.id}>{league.name}</option>)}
          </select>
        </div>
      ) : null}
      {visible.length ? <TeamPicker teams={visible} value={teamId} onChange={chooseTeam} /> : null}
    </>
  ) : null

  return (
    <Shell me={me} onSignOut={onSignOut} onAccountChange={onAccountChange} picks={preview ? undefined : picks}>
      {preview ? <ComingSoon sport={preview} /> : null}
      {!preview && error ? <div className="msg" role="alert">{error}</div> : null}
      {!preview && loading && !dossier ? (
        <main>
          <div className="prog">
            <div className="pitch" aria-hidden="true"><div className="pball" /></div>
            <b>Loading the dossier</b>
          </div>
        </main>
      ) : null}
      {!preview && !loading && !dossier && !error ? (
        <main>
          <section className="welcome">
            <div className="wball" aria-hidden="true" />
            <h1>No team <span>yet.</span></h1>
            <p>{leagues.length ? 'No teams are available in this league yet.' : guest ? 'No public leagues are available yet.' : 'An admin has to tag you to a team before scouting opens.'}</p>
          </section>
        </main>
      ) : null}
      {!preview && dossier && teamId ? (
        <>
          <div className="dock">
            <div className="dock-in">
              <div className="dock-team">
                <div className="dock-face"><TeamBadge name={dossier.team.name} logo={dossier.team.logo} /></div>
                <div className="dock-id">
                  <div className="dock-name" title={dossier.team.name}>{dossier.team.name}</div>
                  <div className="dock-sub">
                    {dossier.view === 'self' ? 'My Team' : dossier.view === 'anonymous' ? 'Guest' : 'Opponent'} · {dossier.period.label} · {dossier.match_count} matches
                    {dossier.view !== 'self' ? (
                      <>
                        {' · '}
                        <Link
                          to={`/cricket/requests?league=${encodeURIComponent(dossier.team.league_id)}&team=${encodeURIComponent(dossier.team.id)}`}
                          className="dock-claim-link"
                        >
                          Claim team
                        </Link>
                      </>
                    ) : null}
                  </div>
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
              <div className="tab-dock">
                <div className="page-tabs" role="tablist" aria-label="Team sections">
                  {tabs.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      id={`tab-${item.id}`}
                      aria-selected={tab === item.id}
                      aria-controls="panel"
                      className={[tab === item.id ? 'on' : '', item.locked ? 'locked' : '', item.ai ? 'ai' : ''].filter(Boolean).join(' ')}
                      title={item.locked ? 'Sign in to unlock' : undefined}
                      onClick={() => {
                        setTab(item.id)
                        window.scrollTo(0, 0)
                      }}
                    >
                      {item.label}
                      {item.locked ? <span className="tab-lock" aria-hidden="true">🔒</span> : null}
                    </button>
                  ))}
                </div>
                <TabColorLegend />
              </div>
            </div>
          </div>
          <main>
            <ReportView dossier={dossier} tab={tab} />
          </main>
        </>
      ) : null}
    </Shell>
  )
}

function chosenPeriod(dossier: Dossier): string | null {
  const options = periodOptions(dossier.periods)
  if (options.some(item => item.id === dossier.period.id)) return dossier.period.id
  return options[0]?.id ?? null
}

function dedupe(teams: TeamSummary[]): TeamSummary[] {
  const seen = new Set<string>()
  return teams.filter(team => {
    if (seen.has(team.id)) return false
    seen.add(team.id)
    return true
  })
}
