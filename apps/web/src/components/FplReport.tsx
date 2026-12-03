import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { PlayerCard, ScoutPlayer, ScoutReport, StandingRow } from '../api/fpl'
import {
  FPL_CHIPS,
  captainImpact,
  chipLabel,
  classLabel,
  fdrWidth,
  filterOwnership,
  formatPoints,
  formatPrice,
  formatRank,
  formatStat,
  gapSummary,
  pointsGapText,
  rankMove,
  swingText,
  type EoFilter,
} from '../lib/fpl'
import { TabColorLegend } from './TabLegend'
import { Card } from './ui'

export type FplTab = 'overview' | 'standings' | 'ownership' | 'rival' | 'plan'

const TABS: { id: FplTab; label: string; gated: boolean; ai: boolean }[] = [
  { id: 'overview', label: 'Overview', gated: false, ai: false },
  { id: 'standings', label: 'Standings', gated: false, ai: false },
  { id: 'ownership', label: 'EO & Differentials', gated: true, ai: true },
  { id: 'rival', label: 'Rival Scout', gated: true, ai: true },
  { id: 'plan', label: 'Transfer & Chip Plan', gated: true, ai: true },
]

const FILTERS: { id: EoFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'threat', label: 'Threats' },
  { id: 'differential', label: 'Differentials' },
  { id: 'shield', label: 'Shields' },
]

const CHIP_SPLIT = /(\bwildcard\b|\bfreehit\b|\bbboost\b|\b3xc\b|\bWildcard\b|\bFree Hit\b|\bTriple Captain\b|\bBench Boost\b)/g
const CHIP_WORD = /^(?:wildcard|freehit|bboost|3xc|Wildcard|Free Hit|Triple Captain|Bench Boost)$/

export function FplLeagueHeader({
  refreshing,
  tab,
  actions,
  guest = false,
  onTab,
}: {
  refreshing: boolean
  tab: FplTab | null
  actions?: ReactNode
  guest?: boolean
  onTab: (tab: FplTab) => void
}) {
  return (
    <div className="dock fpl-dock">
      <div className="dock-in">
        <div className="fpl-head">
          <div className="tab-dock" hidden={tab == null}>
            <div className="page-tabs" role="tablist" aria-label="Mini-league sections" aria-busy={refreshing}>
              {tab ? TABS.map(item => {
                const locked = Boolean(guest) && item.gated
                const className = [tab === item.id ? 'on' : '', locked ? 'locked' : '', item.ai ? 'ai' : ''].filter(Boolean).join(' ')
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`fpl-tab-${item.id}`}
                    aria-selected={tab === item.id}
                    aria-controls={`fpl-panel-${item.id}`}
                    className={className || undefined}
                    title={locked ? 'Sign in to unlock' : undefined}
                    onClick={() => {
                      onTab(item.id)
                      window.scrollTo(0, 0)
                    }}
                  >
                    {item.label}
                    {locked ? <span className="tab-lock" aria-hidden="true">🔒</span> : null}
                  </button>
                )
              }) : null}
            </div>
            {tab ? <TabColorLegend /> : null}
          </div>
          {refreshing ? <span className="sr">Updating</span> : null}
          {actions}
        </div>
      </div>
    </div>
  )
}

const LOCKED_TITLES: Record<'ownership' | 'rival' | 'plan', string> = {
  ownership: 'EO & Differentials',
  rival: 'Rival Scout',
  plan: 'Transfer & Chip Plan',
}

export interface StandingsPager {
  rows: readonly StandingRow[]
  page: number
  pageSize: number
  hasNext: boolean
  loading: boolean
  loadingPage: number | null
  error: string | null
  onPrevious: () => void
  onNext: () => void
}

export function FplReport({
  report,
  tab,
  guest = false,
  teamLinked = false,
  standingsPager,
  onScoutRival,
}: {
  report: ScoutReport
  tab: FplTab
  guest?: boolean
  teamLinked?: boolean
  standingsPager: StandingsPager
  onScoutRival: (row: StandingRow) => void
}) {
  const mine = report.standings.find(row => row.is_my_team)
  const locked = guest && tab !== 'overview' && tab !== 'standings'
  const activeChip = mine?.active_chip ?? report.my_team?.active_chip ?? null
  const chips = chipNames(report)
  return (
    <main className="fpl-main" id={`fpl-panel-${tab}`} role="tabpanel" aria-labelledby={`fpl-tab-${tab}`}>
      {locked ? <SignInToUnlock title={LOCKED_TITLES[tab as 'ownership' | 'rival' | 'plan']} /> : null}
      {!locked && tab === 'overview' ? <Overview report={report} /> : null}
      {!locked && tab === 'standings' ? (
        <Standings
          rows={standingsPager.rows}
          page={standingsPager.page}
          pageSize={standingsPager.pageSize}
          hasNext={standingsPager.hasNext}
          loading={standingsPager.loading}
          loadingPage={standingsPager.loadingPage}
          error={standingsPager.error}
          myTeamId={report.league.my_team_id}
          onPrevious={standingsPager.onPrevious}
          onNext={standingsPager.onNext}
          onScoutRival={onScoutRival}
        />
      ) : null}
      {!locked && tab === 'ownership' ? <Ownership report={report} activeChip={activeChip} /> : null}
      {!locked && tab === 'rival' ? <RivalScout report={report} teamLinked={teamLinked} /> : null}
      {!locked && tab === 'plan' ? <ChipPlan report={report} chips={chips} /> : null}
    </main>
  )
}

function chipNames(report: ScoutReport): readonly string[] | null {
  const mine = report.standings.find(row => row.is_my_team)
  if (mine) return mine.chips_remaining
  if (report.my_team) return report.my_team.chips_remaining
  return null
}

function teamKnown(report: ScoutReport, teamLinked: boolean): boolean {
  return teamLinked || report.league.my_team_id != null || report.my_team != null || report.standings.some(row => row.is_my_team)
}

function SignInToUnlock({ title }: { title: string }) {
  return (
    <Card icon="🔒" title={title}>
      <p>Sign in to unlock effective ownership, rival scouting, and the transfer and chip plan for this mini-league.</p>
      <p><Link className="btn" to="/signin">Sign in</Link></p>
    </Card>
  )
}

function Overview({ report }: { report: ScoutReport }) {
  const mine = report.standings.find(row => row.is_my_team)
  const outside = !mine && report.my_team != null && report.my_team.in_league === false
  const gap = outside
    ? null
    : mine
      ? gapSummary(mine)
      : report.my_team
        ? { label: 'Gap to #1', value: formatPoints(report.my_team.gap_to_first) }
        : gapSummary(undefined)
  const gw = report.league.current_gw == null ? '—' : `GW ${report.league.current_gw}`
  const rank = mine
    ? formatRank(mine.rank, report.league.league_size)
    : outside
      ? '—'
      : formatRank(report.my_team?.rank ?? null, report.league.league_size)
  return (
    <section className="card fpl-summary" aria-label="Mini-league summary">
      <div className={outside ? 'fpl-metrics is-pair' : 'fpl-metrics'}>
        <div className="fpl-metric">
          <div className="v">{gw}</div>
          <div className="k">Current GW</div>
        </div>
        <div className="fpl-metric">
          <div className="v">{rank}</div>
          <div className="k">{outside ? 'Not in league' : 'My Rank'}</div>
        </div>
        {gap ? (
          <div className="fpl-metric">
            <div className="v">{gap.value}</div>
            <div className="k">{gap.label}</div>
          </div>
        ) : null}
      </div>
      <div className="chips-remaining">
        <div className="k">Chips Remaining</div>
        <ChipSlots names={chipNames(report)} />
      </div>
    </section>
  )
}

function Standings({
  rows,
  page,
  pageSize,
  hasNext,
  loading,
  loadingPage,
  error,
  myTeamId,
  onPrevious,
  onNext,
  onScoutRival,
}: {
  rows: readonly StandingRow[]
  page: number
  pageSize: number
  hasNext: boolean
  loading: boolean
  loadingPage: number | null
  error: string | null
  myTeamId: number | null
  onPrevious: () => void
  onNext: () => void
  onScoutRival: (row: StandingRow) => void
}) {
  const shown = rows.map(row => myTeamId != null && row.entry_id === myTeamId ? { ...row, is_my_team: true } : row)
  const size = pageSize > 0 ? pageSize : 50
  const start = (page - 1) * size + 1
  const end = shown.length > 0 ? start + shown.length - 1 : start + size - 1
  const range = `${start.toLocaleString('en-US')}\u2013${end.toLocaleString('en-US')}`
  return (
    <section className="card fpl-standings" aria-busy={loading}>
        <div className="ch">
          <span className="ic" aria-hidden="true">🏆</span>
          <h2>Mini-league standings</h2>
        </div>
        <div className="fpl-scroll">
          <table>
            <caption className="sr">Mini-league standings</caption>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Team & manager</th>
                <th className="num">GW pts</th>
                <th className="num">Total pts</th>
                <th className="num">Gap to #1</th>
                <th>Captain</th>
                <th>Active chip</th>
                <th>Chips remaining</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(row => (
                <tr key={row.entry_id} className={row.is_my_team ? 'fpl-mine' : undefined}>
                  <td><RankCell row={row} /></td>
                  <td>
                    <div className="fpl-team">
                      {row.is_my_team ? <b>{row.team_name}</b> : (
                        <button type="button" className="fpl-jump" onClick={() => onScoutRival(row)}>
                          {row.team_name}
                        </button>
                      )}
                      {row.is_my_team ? <span className="my-pill">My Team</span> : null}
                    </div>
                    <span className="fpl-manager">{row.manager_name}</span>
                  </td>
                  <td className="num">{formatPoints(row.gw_points)}</td>
                  <td className="num">{formatPoints(row.total_points)}</td>
                  <td className="num">{formatPoints(row.gap_to_first)}</td>
                  <td>{row.captain_name ?? '—'}</td>
                  <td>{row.active_chip ? chipLabel(row.active_chip) : '—'}</td>
                  <td className="chips-cell"><CompactChipPills names={row.chips_remaining} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <nav className="fpl-pager" aria-label="Standings pages">
          <button type="button" className="ghost" onClick={onPrevious} disabled={page <= 1 || loading}>Previous</button>
          <div className="fpl-pager-label">
            <b>Page {page}</b>
            <span>{range}</span>
          </div>
          <button type="button" className="ghost" onClick={onNext} disabled={!hasNext || loading}>Next</button>
        </nav>
        {loading ? <p className="fpl-pager-loading" role="status">Loading page {loadingPage ?? page}</p> : null}
        {error ? <div className="msg" role="alert">{error}</div> : null}
      </section>
  )
}

function RankCell({ row }: { row: StandingRow }) {
  const move = rankMove(row.rank, row.last_rank)
  return (
    <span className="fpl-rank">
      {row.rank.toLocaleString('en-US')}
      {move.dir === 'up' ? <span className="rank-up" aria-label={`Up ${move.delta}`}>▲{move.delta}</span> : null}
      {move.dir === 'down' ? <span className="rank-down" aria-label={`Down ${move.delta}`}>▼{move.delta}</span> : null}
    </span>
  )
}

function Ownership({ report, activeChip }: { report: ScoutReport; activeChip: string | null }) {
  const [filter, setFilter] = useState<EoFilter>('all')
  const [query, setQuery] = useState('')
  const rows = filterOwnership(report.effective_ownership, filter, query)
  return (
    <section className="card">
      <div className="ch">
        <span className="ic" aria-hidden="true">◎</span>
        <h2>Effective ownership</h2>
      </div>
      <div className="fpl-filters" role="toolbar" aria-label="Ownership filters">
        {FILTERS.map(item => (
          <button
            key={item.id}
            type="button"
            className={filter === item.id ? 'chip on' : 'chip'}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <label className="sr" htmlFor="eo-search">Search players</label>
      <input
        id="eo-search"
        type="search"
        placeholder="Search players"
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      <p className="note">Captain counts as 2× effective ownership. Triple Captain counts as 3×.</p>
      <div className="fpl-scroll">
        <table>
          <caption className="sr">Effective ownership</caption>
          <thead>
            <tr>
              <th>Player</th>
              <th>Club / pos</th>
              <th className="num">Price</th>
              <th className="num">Form</th>
              <th className="num">Owned %</th>
              <th className="num">EO %</th>
              <th>Me</th>
              <th>Class</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(player => <OwnershipRow key={player.id} player={player} activeChip={activeChip} />)}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? <p className="hint">No players match that filter.</p> : null}
    </section>
  )
}

function OwnershipRow({ player, activeChip }: { player: ScoutPlayer; activeChip: string | null }) {
  const impact = captainImpact(player, activeChip)
  const club = [player.team_short, player.position].filter(Boolean).join(' · ')
  return (
    <tr>
      <td>{player.name}</td>
      <td>{club || '—'}</td>
      <td className="num">{formatPrice(player.price)}</td>
      <td className="num">{formatStat(player.form)}</td>
      <td className="num">{player.ownership_pct}%</td>
      <td className={impact ? 'num eo-hot' : 'num'}>
        {player.effective_ownership_pct}%
        {impact === '2x' ? <span className="fpl-impact">2×</span> : null}
        {impact === '3x' ? <span className="fpl-impact">3×</span> : null}
      </td>
      <td>
        {player.owned_by_me ? <span className="my-pill">Owned</span> : null}
        {player.captained_by_me ? <span className="my-pill">Captained</span> : null}
        {!player.owned_by_me && !player.captained_by_me ? '—' : null}
      </td>
      <td><span className={`class-badge ${player.classification}`}>{classLabel(player.classification)}</span></td>
    </tr>
  )
}

function RivalScout({ report, teamLinked }: { report: ScoutReport; teamLinked: boolean }) {
  const comparison = report.rival_comparison
  if (!comparison) {
    return (
      <section className="card">
        <p>{teamKnown(report, teamLinked) ? 'No rival to compare in this mini-league.' : 'Add your FPL team id to compare a rival in this mini-league.'}</p>
      </section>
    )
  }
  const shield = comparison.captain_shield_vs_sword.shield_pick
  const sword = comparison.captain_shield_vs_sword.sword_pick
  const swing = comparison.fixture_swing
  const weeks = swing.gameweeks
  return (
    <>
      <section className="card fpl-vs">
        <div>
          <div className="k">My Team</div>
          <div className="fpl-side">{comparison.my_team.team_name}</div>
          <div className="hsub">{comparison.my_team.manager_name} · {comparison.my_team.in_league === false ? 'Not in league' : `#${comparison.my_team.rank.toLocaleString('en-US')}`}</div>
        </div>
        <div className="fpl-gap">{pointsGapText(comparison.points_gap)}</div>
        <div>
          <div className="k">Rival</div>
          <div className="fpl-side">{comparison.rival_team.team_name}</div>
          <div className="hsub">{comparison.rival_team.manager_name} · #{comparison.rival_team.rank.toLocaleString('en-US')}</div>
        </div>
      </section>
      <section className="card">
        <div className="ch">
          <span className="ic" aria-hidden="true">⚔</span>
          <h2>Captain shield vs sword</h2>
        </div>
        <div className="fpl-split">
          <article className="fpl-pick shield">
            <div className="k">Shield</div>
            <b>{shield?.name ?? 'No shield'}</b>
            <p>Protect the lead with a player you both start.</p>
            {shield ? <p className="hint">{pickMeta(shield.position, shield.form)}</p> : null}
          </article>
          <article className="fpl-pick sword">
            <div className="k">Sword</div>
            <b>{sword?.name ?? 'No sword'}</b>
            <p>Chase or attack with a differential captain.</p>
            {sword ? <p className="hint">{pickMeta(sword.position, sword.form)}</p> : null}
          </article>
        </div>
        <p>{comparison.captain_shield_vs_sword.reasoning}</p>
      </section>
      <section className="card">
        <div className="ch">
          <span className="ic" aria-hidden="true">📅</span>
          <h2>Fixture swing</h2>
          <span className="tag">{weeks.length > 0 ? `Next ${weeks.length} GWs` : 'Next GWs'}</span>
        </div>
        <div className="vs">
          <div className="vsr">
            <div className="lab"><span>My differentials</span><b>{formatStat(swing.my_avg_fdr)}</b></div>
            <div className="track" aria-hidden="true"><i style={{ width: fdrWidth(swing.my_avg_fdr), background: '#7ce81a' }} /></div>
          </div>
          <div className="vsr">
            <div className="lab"><span>Rival differentials</span><b>{formatStat(swing.rival_avg_fdr)}</b></div>
            <div className="track" aria-hidden="true"><i style={{ width: fdrWidth(swing.rival_avg_fdr), background: '#ffc83d' }} /></div>
          </div>
        </div>
        <p>{swingText(swing.advantage)}</p>
        {weeks.length > 0 ? <p className="note">GW {weeks.join(', ')}</p> : null}
      </section>
      <div className="fpl-split">
        <PlayerList title="My differentials" players={comparison.my_differentials} />
        <PlayerList title="Rival differentials" players={comparison.rival_differentials} />
      </div>
      <SharedCore players={comparison.shared_players} />
    </>
  )
}

function ChipPlan({ report, chips }: { report: ScoutReport; chips: readonly string[] | null }) {
  const lines = report.transfer_and_chip_plan?.recommendations ?? []
  return (
    <section className="card">
      <div className="ch">
        <span className="ic" aria-hidden="true">⚡</span>
        <h2>Transfer & chip plan</h2>
      </div>
      {chips != null ? (
        <div className="fpl-plan-chips">
          <span className="k">Chips remaining</span>
          {chips.length > 0 ? <ChipPills names={chips} /> : <span className="hint">None left</span>}
        </div>
      ) : null}
      <ul className="notes">
        {lines.map(line => <li key={line}>{highlightChips(line)}</li>)}
      </ul>
    </section>
  )
}

function SharedCore({ players }: { players: readonly PlayerCard[] }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="card fpl-shared">
      <button type="button" className="fpl-disclosure" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        Shared core ({players.length})
      </button>
      {open ? (
        players.length === 0 ? <p className="hint">No shared starters.</p> : (
          <ul className="fpl-core">
            {players.map(player => (
              <li key={player.id}>{player.name}<span>{cardMeta(player)}</span></li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  )
}

function PlayerList({ title, players }: { title: string; players: readonly PlayerCard[] }) {
  return (
    <section className="card">
      <div className="ch"><h2>{title}</h2></div>
      {players.length === 0 ? <p className="hint">None.</p> : players.map(player => (
        <div className="pl" key={player.id}>
          <div className="pn">
            <b>{player.name}</b>
            <span>{cardMeta(player)}</span>
          </div>
          <div className="big">
            <div className="v">{formatStat(player.form)}</div>
            <div className="k">Form</div>
          </div>
        </div>
      ))}
    </section>
  )
}

function ChipSlots({ names }: { names: readonly string[] | null }) {
  if (names == null) return <span className="hint">—</span>
  const counts = chipCounts(names)
  return (
    <div className="chip-slots" aria-label="Chip slots">
      {FPL_CHIPS.map(chip => {
        const count = counts.get(chip.id) ?? 0
        const available = count > 0
        const text = available && count > 1 ? `${chip.label} ×${count}` : chip.label
        return (
          <span key={chip.id} className={available ? 'chip-slot is-available' : 'chip-slot is-spent'} title={chip.label}>
            {text}
          </span>
        )
      })}
    </div>
  )
}

function CompactChipPills({ names }: { names: readonly string[] }) {
  const counts = chipCounts(names)
  const slots = FPL_CHIPS.filter(chip => (counts.get(chip.id) ?? 0) > 0)
  if (slots.length === 0) return <span className="fpl-manager">—</span>
  return (
    <span className="fpl-pills">
      {slots.map(chip => {
        const count = counts.get(chip.id) ?? 0
        return (
          <span className="chip-pill is-compact" key={chip.id} title={chip.label}>
            {count > 1 ? `${chip.code} ×${count}` : chip.code}
          </span>
        )
      })}
    </span>
  )
}

function chipCounts(names: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return counts
}

function ChipPills({ names }: { names: readonly string[] }) {
  const groups = groupChips(names)
  if (groups.length === 0) return <span className="fpl-manager">—</span>
  return (
    <span className="fpl-pills">
      {groups.map(group => (
        <span className="chip-pill" key={group.label}>
          {group.count > 1 ? `${group.label} ×${group.count}` : group.label}
        </span>
      ))}
    </span>
  )
}

function groupChips(names: readonly string[]): { label: string; count: number }[] {
  const groups: { label: string; count: number }[] = []
  for (const name of names) {
    const label = chipLabel(name)
    const found = groups.find(group => group.label.toLowerCase() === label.toLowerCase())
    if (found) found.count += 1
    else groups.push({ label, count: 1 })
  }
  return groups
}

function cardMeta(player: PlayerCard): string {
  return [player.team_short, player.position, formatPrice(player.price)].filter(part => part && part !== '—').join(' · ')
}

function pickMeta(position: string | null, form: number | null): string {
  return [position, form == null ? null : `form ${formatStat(form)}`].filter(Boolean).join(' · ')
}

function highlightChips(line: string): ReactNode {
  return line.split(CHIP_SPLIT).map((part, index) => (
    CHIP_WORD.test(part) ? <mark key={`${part}-${index}`} className="fpl-mark">{part}</mark> : part
  ))
}
