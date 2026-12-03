import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { fplApi, type FplApi, type FplDiscoveredLeague, type FplProfileResponse, type ScoutReport, type StandingRow } from '../api/fpl'
import type { Me } from '../api/types'
import { FplLeagueHeader, FplReport, type FplTab, type StandingsPager } from '../components/FplReport'
import { Shell } from '../components/Shell'
import {
  FPL_LEAGUE_KEY,
  SAMPLE_LEAGUE_ID,
  defaultLeagueId,
  defaultRivalId,
  fplErrorMessage,
  initialLeagueId,
  leagueLabel,
  parsePositiveInt,
  rivalLabel,
  uniquePins,
} from '../lib/fpl'

export function FplPage({
  me,
  onSignOut,
  onAccountChange,
  api = fplApi,
}: {
  me: Me | null
  onSignOut?: () => void
  onAccountChange?: (me: Me) => void
  api?: FplApi
}) {
  const [profile, setProfile] = useState<FplProfileResponse | null>(null)
  const [profileLoading, setProfileLoading] = useState(me != null && me.status === 'approved')
  const [profileError, setProfileError] = useState<string | null>(null)
  const [leagueId, setLeagueId] = useState<number | null>(null)
  const [report, setReport] = useState<ScoutReport | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [reportError, setReportError] = useState<string | null>(null)
  const [rivalId, setRivalId] = useState<number | null>(null)
  const [rivalExplicit, setRivalExplicit] = useState(false)
  const [tab, setTab] = useState<FplTab>('overview')
  const [panel, setPanel] = useState<'add' | 'settings' | null>(null)
  const [guestLeague, setGuestLeague] = useState<number | null>(null)
  const [guestTeamId, setGuestTeamId] = useState<number | null>(null)
  const [previewLeagues, setPreviewLeagues] = useState<FplDiscoveredLeague[]>([])
  const [standingsPage, setStandingsPage] = useState(1)
  const [standingsCache, setStandingsCache] = useState<Record<number, Record<number, { has_next: boolean; page_size: number; standings: StandingRow[] }>>>({})
  const [standingsLoading, setStandingsLoading] = useState(false)
  const [standingsError, setStandingsError] = useState<string | null>(null)
  const [standingsTarget, setStandingsTarget] = useState<number | null>(null)
  const [pinnedRival, setPinnedRival] = useState<StandingRow | null>(null)
  const scoutSeq = useRef(0)
  const standingsSeq = useRef(0)
  const closePanel = useCallback(() => setPanel(null), [])
  const member = me != null && me.status === 'approved'
  const activeLeague = member ? leagueId : guestLeague
  const profileTeamId = profile?.profile?.fpl_team_id ?? null

  useEffect(() => {
    if (!member) return
    let cancel = false
    setProfileLoading(true)
    api.getProfile().then(next => {
      if (cancel) return
      setProfile(next)
      setLeagueId(current => current ?? initialLeagueId(next))
      setProfileError(null)
    }).catch(err => {
      if (cancel) return
      setProfileError(fplErrorMessage(err))
    }).finally(() => {
      if (!cancel) setProfileLoading(false)
    })
    return () => { cancel = true }
  }, [api, member])

  useEffect(() => {
    if (activeLeague == null) return
    const token = ++scoutSeq.current
    let cancel = false
    setReportLoading(true)
    setReportError(null)
    const query: { myTeamId?: number; rivalTeamId?: number } = {}
    if (!member && guestTeamId != null) query.myTeamId = guestTeamId
    if (rivalExplicit && rivalId != null) query.rivalTeamId = rivalId
    api.getScout(activeLeague, query).then(next => {
      if (cancel || token !== scoutSeq.current) return
      setReport(next)
      setPreviewLeagues(current => current.map(league => (
        league.id === next.league.id ? { ...league, name: next.league.name } : league
      )))
      setReportLoading(false)
    }).catch(err => {
      if (cancel || token !== scoutSeq.current) return
      setReportError(fplErrorMessage(err))
      setReportLoading(false)
    })
    return () => { cancel = true }
  }, [api, activeLeague, guestTeamId, rivalExplicit, rivalId, member, profileTeamId])

  useEffect(() => {
    standingsSeq.current += 1
    setStandingsPage(1)
    setStandingsError(null)
    setStandingsLoading(false)
    setStandingsTarget(null)
    setPinnedRival(null)
  }, [activeLeague])

  const leagues = member ? (profile?.discovered_leagues ?? []) : previewLeagues
  const linked = Boolean(profile?.linked && profile.profile)
  const mine = report?.standings.find(row => row.is_my_team)
  const selectedRival = rivalExplicit && rivalId != null
    ? rivalId
    : (report?.rival_comparison?.rival_team.entry_id ?? (report ? defaultRivalId(report.standings) : null))
  const showBar = linked || (!member && guestLeague != null)

  function rememberLeague(id: number) {
    setRivalExplicit(false)
    setRivalId(null)
    if (id !== leagueId) {
      setReport(null)
      setReportLoading(true)
    }
    setLeagueId(id)
    sessionStorage.setItem(FPL_LEAGUE_KEY, String(id))
  }

  function chooseLeague(id: number) {
    if (member) {
      rememberLeague(id)
      return
    }
    setRivalExplicit(false)
    setRivalId(null)
    if (id !== guestLeague) {
      setReport(null)
      setReportLoading(true)
    }
    setGuestLeague(id)
  }

  function loadStandingsPage(page: number) {
    if (activeLeague == null || page < 1 || !report) return
    if (page === 1) {
      standingsSeq.current += 1
      setStandingsPage(1)
      setStandingsError(null)
      setStandingsLoading(false)
      setStandingsTarget(null)
      return
    }
    const cached = standingsCache[activeLeague]?.[page]
    if (cached) {
      standingsSeq.current += 1
      setStandingsPage(page)
      setStandingsError(null)
      setStandingsLoading(false)
      setStandingsTarget(null)
      return
    }
    const token = ++standingsSeq.current
    const leagueId = activeLeague
    setStandingsLoading(true)
    setStandingsTarget(page)
    setStandingsError(null)
    api.getStandings(leagueId, page).then(next => {
      if (token !== standingsSeq.current) return
      setStandingsCache(current => ({
        ...current,
        [leagueId]: {
          ...current[leagueId],
          [page]: { has_next: next.has_next, page_size: next.page_size, standings: next.standings },
        },
      }))
      setStandingsPage(page)
      setStandingsLoading(false)
      setStandingsTarget(null)
    }).catch(err => {
      if (token !== standingsSeq.current) return
      setStandingsError(fplErrorMessage(err))
      setStandingsLoading(false)
      setStandingsTarget(null)
    })
  }

  function chooseRival(row: StandingRow) {
    setTab('rival')
    setRivalExplicit(true)
    setRivalId(row.entry_id)
    if (!row.is_my_team) setPinnedRival(row)
  }

  function chooseRivalId(id: number) {
    const fromPage = report?.standings.find(row => row.entry_id === id)
    const fromPin = pinnedRival?.entry_id === id ? pinnedRival : null
    const fromComparison = report?.rival_comparison?.rival_team.entry_id === id ? report.rival_comparison.rival_team : null
    const row = fromPage ?? fromPin ?? fromComparison
    if (row) {
      chooseRival(row)
      return
    }
    setTab('rival')
    setRivalExplicit(true)
    setRivalId(id)
  }

  async function linkTeam(teamId: number) {
    const next = await api.putProfile({ fpl_team_id: teamId })
    setProfile(next)
    setProfileError(null)
    const nextLeague = initialLeagueId(next)
    if (nextLeague != null) rememberLeague(nextLeague)
  }

  async function addLeague(id: number) {
    if (!member || !profile?.profile) {
      setPreviewLeagues(current => (
        current.some(league => league.id === id)
          ? current
          : [...current, { id, name: null, entry_rank: null, entry_last_rank: null, pinned: false }]
      ))
      setRivalExplicit(false)
      setRivalId(null)
      if (id !== guestLeague) setReport(null)
      setGuestLeague(id)
      setPanel(null)
      return
    }
    if (profile.profile.pinned_league_ids.includes(id)) {
      rememberLeague(id)
      setPanel(null)
      return
    }
    const next = await api.putProfile({
      fpl_team_id: profile.profile.fpl_team_id,
      pinned_league_ids: uniquePins([...profile.profile.pinned_league_ids, id]),
    })
    setProfile(next)
    rememberLeague(id)
    setPanel(null)
  }

  async function saveSettings(teamId: number | null, pins: number[]) {
    if (!member || !profile?.profile) {
      setGuestTeamId(teamId)
      setRivalExplicit(false)
      setRivalId(null)
      setPanel(null)
      return
    }
    if (teamId == null) return
    const next = await api.putProfile({ fpl_team_id: teamId, pinned_league_ids: uniquePins(pins) })
    setProfile(next)
    const ids = next.discovered_leagues.map(league => league.id)
    const resolved = leagueId != null && ids.includes(leagueId) ? leagueId : defaultLeagueId(next)
    if (resolved !== leagueId) setReport(null)
    setLeagueId(resolved)
    setRivalExplicit(false)
    setRivalId(null)
    setPanel(null)
  }

  const cachedPage = activeLeague == null ? undefined : standingsCache[activeLeague]?.[standingsPage]
  const standingsRows = !report
    ? []
    : standingsPage === 1
      ? report.standings
      : cachedPage?.standings ?? []
  const standingsHasNext = standingsPage === 1
    ? report?.standings_has_next === true
    : cachedPage?.has_next === true
  const standingsPageSize = standingsPage === 1
    ? (report?.standings_page_size ?? 50)
    : (cachedPage?.page_size ?? report?.standings_page_size ?? 50)
  function standingsPager(current: ScoutReport): StandingsPager {
    return {
      rows: current.league.id === activeLeague && standingsPage > 1 ? standingsRows : current.standings,
      page: current.league.id === activeLeague ? standingsPage : 1,
      pageSize: current.league.id === activeLeague ? standingsPageSize : (current.standings_page_size ?? 50),
      hasNext: current.league.id === activeLeague ? standingsHasNext : current.standings_has_next === true,
      loading: standingsLoading,
      loadingPage: standingsTarget,
      error: standingsError,
      onPrevious: () => loadStandingsPage(standingsPage - 1),
      onNext: () => loadStandingsPage(standingsPage + 1),
    }
  }

  const picks = showBar ? (
    <FplSelects
      leagues={leagues}
      leagueId={activeLeague}
      standings={report?.standings ?? []}
      mine={mine}
      rivalId={selectedRival}
      extraRival={pinnedRival && pinnedRival.entry_id === selectedRival ? pinnedRival : (report?.rival_comparison?.rival_team.entry_id === selectedRival ? report.rival_comparison.rival_team : null)}
      onLeague={chooseLeague}
      onRival={chooseRivalId}
    />
  ) : null
  const actions = showBar ? (
    <FplActions panel={panel} onPanel={next => setPanel(current => current === next ? null : next)} />
  ) : null

  const guestPrompt = !member && guestLeague == null
  const linkPrompt = member && !profileLoading && !profileError && !linked

  return (
    <Shell me={me} onSignOut={onSignOut} onAccountChange={onAccountChange} picks={picks}>
      {profileError ? <div className="msg" role="alert">{profileError}</div> : null}
      {reportError ? <div className="msg" role="alert">{reportError}</div> : null}
      {panel === 'add' ? <AddLeagueForm guest={!member} onAdd={addLeague} onClose={closePanel} /> : null}
      {panel === 'settings' ? (
        <SettingsForm
          key={`${profileTeamId ?? 'guest'}-${guestTeamId ?? 'none'}`}
          profile={profile}
          guest={!member}
          guestTeamId={guestTeamId}
          onSave={saveSettings}
          onClose={closePanel}
        />
      ) : null}
      {me == null ? <GuestSignIn /> : null}
      {member && profileLoading ? <Loading label="Loading your FPL profile" /> : null}
      {linkPrompt ? <LinkTeamForm onSave={linkTeam} /> : null}
      {guestPrompt ? <GuestPreviewForm onPreview={(league, team) => {
        setPreviewLeagues([{ id: league, name: null, entry_rank: null, entry_last_rank: null, pinned: false }])
        setGuestTeamId(team)
        setGuestLeague(league)
        setRivalExplicit(false)
        setRivalId(null)
      }} /> : null}
      {linked && !profileLoading && activeLeague == null ? (
        <main>
          <section className="card fpl-onboard">
            <h1>Pin a <span>mini-league</span></h1>
            <p className="hint">Add a mini-league id to load standings.</p>
          </section>
        </main>
      ) : null}
      {activeLeague != null && reportLoading && !report ? <Loading label="Loading the mini-league" /> : null}
      {showBar ? (
        <FplLeagueHeader
          refreshing={Boolean(report) && reportLoading}
          tab={report ? tab : null}
          actions={actions}
          guest={!member}
          onTab={setTab}
        />
      ) : null}
      {report ? (
        <FplReport
          report={report}
          tab={tab}
          guest={!member}
          teamLinked={linked}
          standingsPager={standingsPager(report)}
          onScoutRival={chooseRival}
        />
      ) : null}
    </Shell>
  )
}

function FplSelects({
  leagues,
  leagueId,
  standings,
  mine,
  rivalId,
  extraRival,
  onLeague,
  onRival,
}: {
  leagues: readonly FplDiscoveredLeague[]
  leagueId: number | null
  standings: readonly StandingRow[]
  mine: StandingRow | undefined
  rivalId: number | null
  extraRival: StandingRow | null
  onLeague: (id: number) => void
  onRival: (id: number) => void
}) {
  const listed = standings.filter(row => !row.is_my_team && row.entry_id !== extraRival?.entry_id)
  if (extraRival && !extraRival.is_my_team && extraRival.entry_id !== mine?.entry_id) listed.push(extraRival)
  const rivals = listed.sort((a, b) => a.rank - b.rank || a.entry_id - b.entry_id)
  return (
    <div className="fpl-picks">
      <div className="pick-field">
        <div className="fpl-kicker">
          <label className="pick-k" htmlFor="fpl-league">Mini-league</label>
        </div>
        <select
          id="fpl-league"
          value={leagueId ?? ''}
          onChange={event => {
            const id = parsePositiveInt(event.target.value)
            if (id != null) onLeague(id)
          }}
        >
          {leagues.map(league => <option key={league.id} value={league.id}>{leagueLabel(league)}</option>)}
        </select>
      </div>
      <div className="pick-field">
        <div className="fpl-kicker">
          <label className="pick-k" htmlFor="fpl-rival">Manager / Rival</label>
          <span className="my-pill">My Team</span>
        </div>
        <select
          id="fpl-rival"
          value={rivalId ?? ''}
          disabled={rivals.length === 0}
          onChange={event => {
            const id = parsePositiveInt(event.target.value)
            if (id != null) onRival(id)
          }}
        >
          {mine ? <option value={mine.entry_id} disabled>{`My Team · ${mine.team_name}`}</option> : null}
          {rivals.map(row => <option key={row.entry_id} value={row.entry_id}>{rivalLabel(row)}</option>)}
        </select>
      </div>
    </div>
  )
}

function FplActions({
  panel,
  onPanel,
}: {
  panel: 'add' | 'settings' | null
  onPanel: (panel: 'add' | 'settings') => void
}) {
  return (
    <div className="fpl-actions">
      <button type="button" className="ghost" aria-expanded={panel === 'add'} onClick={() => onPanel('add')}>
        + Add Mini-League ID
      </button>
      <button type="button" className="ghost" aria-expanded={panel === 'settings'} onClick={() => onPanel('settings')}>
        Team ID / Settings
      </button>
    </div>
  )
}

function LinkTeamForm({ onSave }: { onSave: (teamId: number) => Promise<void> }) {
  return (
    <main>
      <IdForm
        title={<>Link your <span>FPL team</span></>}
        lede="Find it in the URL on fantasy.premierleague.com/entry/<ID>/event/..."
        fieldLabel="FPL Team ID"
        fieldId="fpl-team-id"
        submitLabel="Save team"
        onSubmit={onSave}
      />
    </main>
  )
}

function GuestPreviewForm({ onPreview }: { onPreview: (leagueId: number, teamId: number | null) => void }) {
  const [league, setLeague] = useState('')
  const [team, setTeam] = useState('')
  const [error, setError] = useState<string | null>(null)

  function submit(event: FormEvent) {
    event.preventDefault()
    const leagueId = parsePositiveInt(league)
    if (leagueId == null) {
      setError('Enter a valid mini-league id.')
      return
    }
    const trimmed = team.trim()
    if (trimmed === '') {
      setError(null)
      onPreview(leagueId, null)
      return
    }
    const teamId = parsePositiveInt(trimmed)
    if (teamId == null) {
      setError('Enter a valid FPL team id.')
      return
    }
    setError(null)
    onPreview(leagueId, teamId)
  }

  return (
    <main>
      <form className="card fpl-onboard" onSubmit={submit}>
        <p className="soon-kicker"><span className="my-pill">Premier League</span> Fantasy</p>
        <h1>Preview a <span>mini-league</span></h1>
        <p className="hint">Public mini-league standings load without an account. A team id highlights your row.</p>
        <label htmlFor="guest-league">Mini-league ID</label>
        <input id="guest-league" inputMode="numeric" autoComplete="off" value={league} onChange={event => setLeague(event.target.value)} />
        <label htmlFor="guest-team">Team ID</label>
        <input id="guest-team" inputMode="numeric" autoComplete="off" placeholder="Optional" value={team} onChange={event => setTeam(event.target.value)} />
        {error ? <div className="msg" role="alert">{error}</div> : null}
        <div className="fpl-guest-actions">
          <button className="btn" type="submit">Preview mini-league</button>
          <button
            className="ghost"
            type="button"
            onClick={() => {
              setError(null)
              onPreview(SAMPLE_LEAGUE_ID, null)
            }}
          >
            Try a sample league
          </button>
        </div>
      </form>
    </main>
  )
}

function GuestSignIn() {
  return (
    <p className="hint fpl-signin">
      Sign in to save your team and pinned leagues. <Link to="/signin">Sign in</Link>
    </p>
  )
}

function FplDialog({
  labelId,
  onClose,
  children,
}: {
  labelId: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [onClose])

  return (
    <div className="fpl-dialog-back" onClick={onClose}>
      <div
        className="fpl-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
        onClick={event => event.stopPropagation()}
      >
        <button type="button" className="fpl-dialog-x" aria-label="Close" onClick={onClose}>×</button>
        {children}
      </div>
    </div>
  )
}

function AddLeagueForm({ guest, onAdd, onClose }: { guest: boolean; onAdd: (id: number) => Promise<void>; onClose: () => void }) {
  return (
    <FplDialog labelId="add-league-title" onClose={onClose}>
      <IdForm
        titleId="add-league-title"
        title={guest ? 'Preview another mini-league' : 'Add a mini-league'}
        lede={guest ? 'Sign in to pin this league to your account.' : 'The id is pinned to your FPL profile.'}
        fieldLabel="Mini-league ID"
        fieldId="add-league-id"
        submitLabel="Add mini-league"
        onSubmit={onAdd}
      />
    </FplDialog>
  )
}

function SettingsForm({
  profile,
  guest,
  guestTeamId,
  onSave,
  onClose,
}: {
  profile: FplProfileResponse | null
  guest: boolean
  guestTeamId: number | null
  onSave: (teamId: number | null, pins: number[]) => Promise<void>
  onClose: () => void
}) {
  const starting = profile?.profile?.fpl_team_id ?? guestTeamId
  const [team, setTeam] = useState(starting ? String(starting) : '')
  const [pins, setPins] = useState<number[]>(() => profile?.profile ? [...profile.profile.pinned_league_ids] : [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const leagues = profile?.discovered_leagues ?? []

  async function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = team.trim()
    const teamId = trimmed === '' ? null : parsePositiveInt(trimmed)
    if (trimmed !== '' && teamId == null) {
      setError('Enter a valid FPL team id.')
      return
    }
    if (!guest && teamId == null) {
      setError('Enter a valid FPL team id.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSave(teamId, pins)
    } catch (err) {
      setError(fplErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  function toggle(id: number) {
    setPins(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])
  }

  return (
    <FplDialog labelId="fpl-settings-title" onClose={onClose}>
      <form className="card fpl-onboard" onSubmit={submit}>
        <h2 id="fpl-settings-title">Team ID / Settings</h2>
        <label htmlFor="settings-team">FPL Team ID</label>
        <input id="settings-team" inputMode="numeric" autoComplete="off" value={team} onChange={event => setTeam(event.target.value)} />
        {guest ? null : (
          <fieldset className="fpl-pins">
            <legend>Pinned mini-leagues</legend>
            {leagues.length === 0 ? <p className="hint">No mini-leagues discovered yet.</p> : leagues.map(league => (
              <label key={league.id} className="check">
                <input
                  type="checkbox"
                  checked={pins.includes(league.id)}
                  onChange={() => toggle(league.id)}
                />
                {leagueLabel(league)}
              </label>
            ))}
          </fieldset>
        )}
        {error ? <div className="msg" role="alert">{error}</div> : null}
        <button className="btn" type="submit" disabled={busy}>Save settings</button>
      </form>
    </FplDialog>
  )
}

function IdForm({
  title,
  titleId,
  lede,
  fieldLabel,
  fieldId,
  submitLabel,
  onSubmit,
}: {
  title: ReactNode
  titleId?: string
  lede: string
  fieldLabel: string
  fieldId: string
  submitLabel: string
  onSubmit: (id: number) => Promise<void> | void
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const id = parsePositiveInt(value)
    if (id == null) {
      setError(fieldId === 'fpl-team-id' ? 'Enter a valid FPL team id.' : 'Enter a valid mini-league id.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit(id)
    } catch (err) {
      setError(fplErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card fpl-onboard" onSubmit={submit}>
      <p className="soon-kicker"><span className="my-pill">Premier League</span> Fantasy</p>
      <h1 id={titleId}>{title}</h1>
      <p className="hint">{lede}</p>
      <label htmlFor={fieldId}>{fieldLabel}</label>
      <input id={fieldId} inputMode="numeric" autoComplete="off" value={value} onChange={event => setValue(event.target.value)} />
      {error ? <div className="msg" role="alert">{error}</div> : null}
      <button className="btn" type="submit" disabled={busy}>{submitLabel}</button>
    </form>
  )
}

function Loading({ label }: { label: string }) {
  return (
    <main>
      <div className="prog">
        <div className="pitch" aria-hidden="true"><div className="pball" /></div>
        <b>{label}</b>
      </div>
    </main>
  )
}

