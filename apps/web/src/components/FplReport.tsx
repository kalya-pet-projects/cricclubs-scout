import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { PlayerCard, ScoutPlayer, ScoutReport, StandingRow } from '../api/fpl'
import {
  captainImpact,
  chipLabel,
  classLabel,
  fdrWidth,
  filterOwnership,
  formatLeagueSize,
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

export type FplTab = 'overview' | 'standings' | 'ownership' | 'rival' | 'plan'

const TABS: { id: FplTab; label: string; gated: boolean }[] = [
  { id: 'overview', label: 'Overview', gated: false },
  { id: 'standings', label: 'Standings', gated: false },
  { id: 'ownership', label: 'EO & Differentials', gated: true },
  { id: 'rival', label: 'Rival Scout', gated: true },
  { id: 'plan', label: 'Transfer & Chip Plan', gated: true },
]

const CHIP_SLOTS = [
  ['wildcard', 'Wildcard'],
  ['freehit', 'Free Hit'],
  ['bboost', 'Bench Boost'],
  ['3xc', 'Triple Captain'],
] as const

const FILTERS: { id: EoFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'threat', label: 'Threats' },
  { id: 'differential', label: 'Differentials' },
  { id: 'shield', label: 'Shields' },
]

const CHIP_SPLIT = /(\bwildcard\b|\bfreehit\b|\bbboost\b|\b3xc\b|\bWildcard\b|\bFree Hit\b|\bTriple Captain\b|\bBench Boost\b)/g
const CHIP_WORD = /^(?:wildcard|freehit|bboost|3xc|Wildcard|Free Hit|Triple Captain|Bench Boost)$/

export function FplReport({
  report,
  tab,
  refreshing,
  onTab,
  onScoutRival,
  signedIn = true,
}: {
  report: ScoutReport
  tab: FplTab
  refreshing: boolean
  onTab: (tab: FplTab) => void
  onScoutRival: (entryId: number) => void
  signedIn?: boolean
}) {
  const mine = report.standings.find(row => row.is_my_team)
  const gated = !signedIn && (TABS.find(item => item.id === tab)?.gated ?? false)
  const managers = report.league.league_size != null
    ? formatLeagueSize(report.league.league_size)
    : report.league.manager_count.toLocaleString('en-US')
  return (
    <>
      <div className="dock">
        <div className="dock-in">
          <div className="dock-id fpl-dock-id">
            <div className="dock-name" title={report.league.name}>{report.league.name}</div>
            <div className="dock-sub">
              {managers} managers
              {refreshing ? ' · Updating' : ''}
            </div>
          </div>
          <div className="page-tabs" role="tablist" aria-label="Mini-league sections">
            {TABS.map(item => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`fpl-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={`fpl-panel-${item.id}`}
                className={[tab === item.id ? 'on' : '', !signedIn && item.gated ? 'locked' : ''].filter(Boolean).join(' ') || undefined}
                title={!signedIn && item.gated ? 'Sign in to unlock' : undefined}
                onClick={() => {
                  onTab(item.id)
                  window.scrollTo(0, 0)
                }}
              >
                {item.label}
                {!signedIn && item.gated ? <span className="tab-lock" aria-hidden="true">🔒</span> : null}
              </button>
            ))}
          </div>
        </div>
      </div>
      <main className="fpl-main" id={`fpl-panel-${tab}`} role="tabpanel" aria-labelledby={`fpl-tab-${tab}`}>
        {gated ? <SignInToUnlock title={TABS.find(item => item.id === tab)?.label ?? 'Sign in'} /> : null}
        {!gated && tab === 'overview' ? <Overview report={report} /> : null}
        {!gated && tab === 'standings' ? <Standings report={report} onScoutRival={onScoutRival} /> : null}
        {!gated && tab === 'ownership' ? <Ownership report={report} activeChip={mine?.active_chip ?? null} /> : null}
        {!gated && tab === 'rival' ? <RivalScout report={report} /> : null}
        {!gated && tab === 'plan' ? <ChipPlan report={report} mine={mine} /> : null}
      </main>
    </>
  )
}

function Overview({ report }: { report: ScoutReport }) {
  const mine = report.standings.find(row => row.is_my_team)
  const gap = gapSummary(mine)
  const gw = report.league.current_gw == null ? '—' : `GW ${report.league.current_gw}`
  const note = overviewNote(report, mine)
  return (
    <section className="card fpl-summary" aria-label="Mini-league summary">
      <div className="fpl-metrics">
        <div className="fpl-metric">
          <div className="v">{gw}</div>
          <div className="k">Current GW</div>
        </div>
        <div className="fpl-metric">
          <div className="v">{formatRank(mine?.rank ?? null, report.league.league_size)}</div>
          <div className="k">My Rank</div>
        </div>
        <div className="fpl-metric">
          <div className="v">{gap.value}</div>
          <div className="k">{gap.label}</div>
        </div>
      </div>
      <div className="chips-remaining">
        <div className="k">Chips Remaining</div>
        <ChipSlots names={mine?.chips_remaining ?? []} />
      </div>
      {note ? <p className="fpl-takeaway">{note}</p> : null}
    </section>
  )
}

function Standings({ report, onScoutRival }: { report: ScoutReport; onScoutRival: (entryId: number) => void }) {
  return (
    <section className="card">
        <div className="ch">
          <span className="ic" aria-hidden="true">🏆</span>
          <h2>Mini-league standings</h2>
        </div>
        <div className="ps-scroll">
          <table>
            <caption className="sr">Mini-league standings</caption>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Team & manager</th>
                <th>GW pts</th>
                <th>Total pts</th>
                <th>Gap to #1</th>
                <th>Captain</th>
                <th>Active chip</th>
                <th>Chips remaining</th>
              </tr>
            </thead>
            <tbody>
              {report.standings.map(row => (
                <tr key={row.entry_id} className={row.is_my_team ? 'fpl-mine' : undefined}>
                  <td><RankCell row={row} /></td>
                  <td>
                    <div className="fpl-team">
                      {row.is_my_team ? <b>{row.team_name}</b> : (
                        <button type="button" className="fpl-jump" onClick={() => onScoutRival(row.entry_id)}>
                          {row.team_name}
                        </button>
                      )}
                      {row.is_my_team ? <span className="my-pill">My Team</span> : null}
                    </div>
                    <span className="fpl-manager">{row.manager_name}</span>
                  </td>
                  <td>{formatPoints(row.gw_points)}</td>
                  <td>{formatPoints(row.total_points)}</td>
                  <td>{formatPoints(row.gap_to_first)}</td>
                  <td>{row.captain_name ?? '—'}</td>
                  <td>{row.active_chip ? chipLabel(row.active_chip) : '—'}</td>
                  <td><ChipPills names={row.chips_remaining} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
      <div className="ps-scroll">
        <table>
          <caption className="sr">Effective ownership</caption>
          <thead>
            <tr>
              <th>Player</th>
              <th>Club / pos</th>
              <th>Price</th>
              <th>Form</th>
              <th>Owned %</th>
              <th>EO %</th>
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
      <td>{formatPrice(player.price)}</td>
      <td>{formatStat(player.form)}</td>
      <td>{player.ownership_pct}%</td>
      <td className={impact ? 'eo-hot' : undefined}>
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

function RivalScout({ report }: { report: ScoutReport }) {
  const comparison = report.rival_comparison
  const mine = report.standings.find(row => row.is_my_team)
  if (!comparison) {
    const message = mine
      ? 'No rival to compare in this mini-league.'
      : report.league.my_team_id != null
        ? 'Your team is not in this mini-league.'
        : 'Add your FPL team id to compare a rival in this mini-league.'
    return (
      <section className="card">
        <p>{message}</p>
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
          <div className="hsub">{comparison.my_team.manager_name} · #{comparison.my_team.rank.toLocaleString('en-US')}</div>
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

function ChipPlan({ report, mine }: { report: ScoutReport; mine: StandingRow | undefined }) {
  const lines = report.transfer_and_chip_plan.recommendations
  return (
    <section className="card">
      <div className="ch">
        <span className="ic" aria-hidden="true">⚡</span>
        <h2>Transfer & chip plan</h2>
      </div>
      {mine ? (
        <div className="fpl-plan-chips">
          <span className="k">Chips remaining</span>
          {mine.chips_remaining.length > 0 ? <ChipPills names={mine.chips_remaining} /> : <span className="hint">None left</span>}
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

function ChipSlots({ names }: { names: readonly string[] }) {
  return (
    <div className="chip-slots">
      {CHIP_SLOTS.map(([id, label]) => {
        const count = names.filter(name => name === id).length
        const state = count === 0 ? 'Used' : count > 1 ? `×${count}` : 'Left'
        return (
          <div key={id} className={count > 0 ? 'chip-slot' : 'chip-slot spent'}>
            <span className="chip-slot-name">{label}</span>
            <span className="chip-slot-state">{state}</span>
          </div>
        )
      })}
    </div>
  )
}

function overviewNote(report: ScoutReport, mine: StandingRow | undefined): string | null {
  if (!mine) {
    return report.league.my_team_id == null ? null : 'Your team is not in this mini-league.'
  }
  if (mine.rank === 1) return `You lead by ${formatPoints(mine.cushion_over_second)}.`
  if (mine.gap_to_first != null) return `You are ${formatPoints(mine.gap_to_first)} points off the lead.`
  return `You are ranked ${formatRank(mine.rank, report.league.league_size)} in this mini-league.`
}

function SignInToUnlock({ title }: { title: string }) {
  return (
    <section className="card">
      <div className="ch">
        <span className="ic" aria-hidden="true">🔒</span>
        <h2>{title}</h2>
      </div>
      <p>Sign in to unlock effective ownership, rival scouting, and the transfer and chip plan.</p>
      <p><Link className="btn" to="/signin">Sign in</Link></p>
    </section>
  )
}

function ChipPills({ names }: { names: readonly string[] }) {
  if (names.length === 0) return <span className="fpl-manager">—</span>
  return (
    <span className="fpl-pills">
      {names.map((name, index) => <span className="chip-pill" key={`${name}-${index}`}>{chipLabel(name)}</span>)}
    </span>
  )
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
