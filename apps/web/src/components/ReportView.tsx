import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Dossier, Insight, PrepareNext, StatTable } from '../api/types'
import { beatAreas } from '../lib/tabs'
import { hue, initials } from '../lib/format'
import { Card, CupBadge, PlayerLine, ResultBadge, TeamBadge } from './ui'

export function ReportView({ dossier, tab }: { dossier: Dossier; tab: string }) {
  const view = dossier.view
  return (
    <div id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {tab === 'overview' ? <Overview dossier={dossier} /> : null}
      {tab === 'players' ? (view === 'anonymous' ? <SignInToUnlock title="Players" /> : <Players dossier={dossier} />) : null}
      {tab === 'stats' ? <PlayerStats dossier={dossier} /> : null}
      {tab === 'results' ? <Results dossier={dossier} /> : null}
      {tab === 'grounds' ? (view === 'anonymous' ? <SignInToUnlock title="Grounds" /> : <Grounds dossier={dossier} />) : null}
      {tab === 'beat' ? (view === 'anonymous' ? <SignInToUnlock title="How to Beat Them" /> : view === 'opponent' ? <HowToBeat dossier={dossier} /> : null) : null}
      {tab === 'strength' && view === 'self' ? <InsightCard icon="💪" title="Our Strength" insight={dossier.strength} empty="No strength is qualified in this window." /> : null}
      {tab === 'weakness' && view === 'self' ? <InsightCard icon="📉" title="Our Weakness" insight={dossier.weakness} empty="No weakness is qualified in this window." /> : null}
      {tab === 'prepare' && view === 'self' ? <Prepare insight={dossier.prepare} /> : null}
    </div>
  )
}

function Overview({ dossier }: { dossier: Dossier }) {
  const overview = dossier.overview
  const stand = overview.standings
  return (
    <>
      <Card icon="📈" title="Recent form" tag={dossier.period.label}>
        {overview.form.length ? (
          <div className="form" aria-label="Recent form">
            {overview.form.map((item, index) => (
              <ResultBadge key={`${item.tip}-${index}`} outcome={item.code} forfeit={item.code === 'FW' || item.code === 'FL'} tip={item.tip} />
            ))}
          </div>
        ) : <p className="note">No completed matches in this period.</p>}
        <p className="hsum">{overview.summary}</p>
      </Card>
      {stand ? (
        <Card icon="🏆" title="Standings" tag={stand.series}>
          <div className="st-pos">{stand.position}</div>
          <div className="st-line">
            <span><b>{stand.played}</b> Played</span>
            <span><b className="g">{stand.won}</b> W</span>
            <span><b className="r">{stand.lost}</b> L</span>
            <span><b>{stand.nr}</b> NR</span>
            <span><b className="y">{stand.points}</b> Total points</span>
            <span><b>{stand.nrr}</b> NRR</span>
          </div>
          {stand.playoff ? <p className={`st-po${stand.playoff_muted ? ' muted' : ''}`}>{stand.playoff}</p> : null}
        </Card>
      ) : null}
      <div className="tiles">
        <div className="tile"><div className="v"><span className="g">{overview.record_w}</span>–<span className="r">{overview.record_l}</span></div><div className="k">Record</div></div>
        <div className="tile"><div className="v y">{overview.win_rate}</div><div className="k">Win rate</div></div>
        <div className="tile"><div className="v">{overview.avg_score}</div><div className="k">Avg score</div><div className="s">conc. {overview.avg_conceded}</div></div>
        <div className="tile"><div className="v">{overview.bat_first}</div><div className="k">Bat first win</div><div className="s">{overview.bat_first_detail}</div></div>
        <div className="tile"><div className="v">{overview.chase}</div><div className="k">Chasing win</div><div className="s">{overview.chase_detail}</div></div>
        <div className="tile"><div className="v">{overview.tosses}</div><div className="k">Tosses won</div><div className="s">{overview.tosses_detail}</div></div>
      </div>
      <Card icon="📊" title="Match-ups & toss">
        <div className="vs">
          {overview.matchups.map(row => (
            <div className="vsr" key={row.label}>
              <div className="lab"><span>{row.label}</span><span><b>{row.won}</b>/{row.played} won</span></div>
              <div className="track">
                <i style={{ width: `${row.played ? 100 * row.won / row.played : 0}%`, background: 'var(--green)' }} />
                <i style={{ width: `${row.played ? 100 * (row.played - row.won) / row.played : 0}%`, background: 'var(--red)', opacity: 0.85 }} />
              </div>
            </div>
          ))}
        </div>
        <div className="charts" style={{ marginTop: 12 }}>
          <div className="chart">
            <div className="t">Toss decision</div>
            <Donut
              parts={[{ label: 'Bat', value: overview.toss_bat, color: '#4cc3ff' }, { label: 'Bowl', value: overview.toss_bowl, color: '#ff4d5e' }]}
              center={[String(overview.toss_bat + overview.toss_bowl), 'tosses won']}
            />
          </div>
          <div className="chart">
            <div className="t">Results</div>
            <Donut
              parts={[{ label: 'Won', value: overview.record_w, color: '#2fd27a' }, { label: 'Lost', value: overview.record_l, color: '#ff4d5e' }]}
              center={[overview.win_rate, 'win rate']}
            />
          </div>
        </div>
      </Card>
      {dossier.view === 'anonymous' ? null : (
        <Card icon="🧠" title="Strategy notes">
          {overview.notes.length ? (
            <ul className="notes">{overview.notes.map(note => <li key={note}>{note}</li>)}</ul>
          ) : <p className="note">No notes for this period.</p>}
        </Card>
      )}
    </>
  )
}

function SignInToUnlock({ title }: { title: string }) {
  return (
    <Card icon="🔒" title={title}>
      <p>Sign in to unlock full scouting for this team, including players to watch, grounds, and how to beat them.</p>
      <p><Link className="btn" to="/signin">Sign in</Link></p>
    </Card>
  )
}

function Players({ dossier }: { dossier: Dossier }) {
  const players = dossier.players
  return (
    <>
      <Card icon="⭐" title="Players to watch" tag={dossier.period.label}>
        <h3>Batters</h3>
        {players.batters.length ? players.batters.map((player, index) => <PlayerLine key={player.name} player={player} index={index} color="var(--sky)" />) : <p className="note">Nobody qualifies yet.</p>}
        <h3>Wicket takers</h3>
        {players.bowlers.length ? players.bowlers.map((player, index) => <PlayerLine key={player.name} player={player} index={index} color="var(--red)" />) : <p className="note">Nobody qualifies yet.</p>}
        <h3>Most economical</h3>
        {players.economical.length ? players.economical.map((player, index) => <PlayerLine key={`${player.name}-econ`} player={player} index={index} color="var(--green)" />) : <p className="note">Nobody qualifies yet.</p>}
        <div className="note">{players.qualifier_note}</div>
      </Card>
      {players.fielders.length ? (
        <Card icon="🧤" title="Fielders">
          <table>
            <tbody>
              <tr><th>Fielder</th><th>Ct</th><th>WK</th><th>RO</th><th>St</th><th>Tot</th></tr>
              {players.fielders.map(fielder => (
                <tr key={fielder.name}>
                  <td><span className="av" style={{ background: hue(fielder.name), width: 26, height: 26, fontSize: 10, display: 'inline-grid', verticalAlign: 'middle', marginRight: 6 }}>{initials(fielder.name)}</span>{fielder.name}</td>
                  <td>{fielder.ct}</td><td>{fielder.wk}</td><td>{fielder.ro}</td><td>{fielder.st}</td>
                  <td><b className="y">{fielder.ct + fielder.wk + fielder.ro + fielder.st}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
      <Card icon="📉" title="Weak spots">
        <h3>Slowest scorers</h3>
        {players.slow.length ? (
          <table>
            <tbody>
              <tr><th>Batter</th><th>SR</th><th>Runs</th><th>Balls</th></tr>
              {players.slow.map(row => <tr key={row.name}><td>{row.name}</td><td><b className="r">{row.sr}</b></td><td>{row.runs}</td><td>{row.balls}</td></tr>)}
            </tbody>
          </table>
        ) : <p className="note">Nobody under the strike-rate line.</p>}
        <h3>Most expensive</h3>
        {players.expensive.length ? (
          <table>
            <tbody>
              <tr><th>Bowler</th><th>Econ</th><th>Ov</th><th>Wkts</th></tr>
              {players.expensive.map(row => <tr key={row.name}><td>{row.name}</td><td><b className="r">{row.econ}</b></td><td>{row.overs}</td><td>{row.wickets}</td></tr>)}
            </tbody>
          </table>
        ) : <p className="note">Nobody qualifies yet.</p>}
        <h3>Lowest batting contribution</h3>
        {players.low.length ? (
          <table>
            <tbody>
              <tr><th>Batter</th><th>Runs</th><th>Inns</th><th>Avg</th><th>Share</th></tr>
              {players.low.map(row => <tr key={row.name}><td>{row.name}</td><td>{row.runs}</td><td>{row.inns}</td><td>{row.avg}</td><td><b className="r">{row.share}</b></td></tr>)}
            </tbody>
          </table>
        ) : <p className="note">Nobody qualifies yet.</p>}
      </Card>
    </>
  )
}

function PlayerStats({ dossier }: { dossier: Dossier }) {
  const tables = [
    ['bat', 'Batting', dossier.stats.batting],
    ['bowl', 'Bowling', dossier.stats.bowling],
    ['field', 'Fielding', dossier.stats.fielding],
    ['total', 'Total', dossier.stats.total],
  ] as const
  const [active, setActive] = useState<(typeof tables)[number][0]>('bat')
  const table = tables.find(item => item[0] === active)?.[2] ?? dossier.stats.batting
  return (
    <Card icon="📊" title="Player Stats" tag={dossier.period.label}>
      <div className="ps-tabs" role="tablist" aria-label="Stat sections">
        {tables.map(([id, label]) => (
          <button key={id} type="button" className={active === id ? 'on' : ''} aria-pressed={active === id} onClick={() => setActive(id)}>{label}</button>
        ))}
      </div>
      <SortableTable table={table} />
    </Card>
  )
}

function SortableTable({ table }: { table: StatTable }) {
  const [key, setKey] = useState(table.columns[1]?.key ?? 'name')
  const [dir, setDir] = useState<-1 | 1>(-1)
  const rows = useMemo(() => {
    const copy = [...table.rows]
    copy.sort((a, b) => {
      if (key === 'name') return dir * a.name.localeCompare(b.name)
      const left = a.sort[key]
      const right = b.sort[key]
      if (left == null && right == null) return a.name.localeCompare(b.name)
      if (left == null) return 1
      if (right == null) return -1
      if (left !== right) return dir * (left - right)
      return a.name.localeCompare(b.name)
    })
    return copy
  }, [table.rows, key, dir])
  return (
    <>
      <div className="ps-scroll">
        <table>
          <tbody>
            <tr>
              {table.columns.map(column => {
                const on = key === column.key
                return (
                  <th key={column.key} aria-sort={on ? (dir < 0 ? 'descending' : 'ascending') : undefined}>
                    <button
                      type="button"
                      className={`ps-sort${on ? ' on' : ''}`}
                      onClick={() => {
                        if (key === column.key) setDir(current => (current === -1 ? 1 : -1))
                        else {
                          setKey(column.key)
                          setDir(column.key === 'name' ? 1 : -1)
                        }
                      }}
                    >
                      {column.label}
                      {on ? <span className="ps-arrow" aria-hidden="true">{dir < 0 ? '▼' : '▲'}</span> : null}
                    </button>
                  </th>
                )
              })}
            </tr>
            {rows.map(row => (
              <tr key={row.name}>
                {table.columns.map(column => <td key={column.key}>{row.cells[column.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="note">{table.note}</div>
    </>
  )
}

function Results({ dossier }: { dossier: Dossier }) {
  const us = dossier.team.name
  return (
    <Card icon="📋" title="Last results" tag={dossier.period.label}>
      {dossier.results.length ? dossier.results.map(match => {
        const word = match.forfeit && match.outcome === 'W'
          ? 'Forfeited win'
          : match.forfeit && match.outcome === 'L'
            ? 'Forfeited loss'
            : match.outcome === 'W'
              ? 'Win'
              : match.outcome === 'L'
                ? 'Loss'
                : match.outcome === 'T'
                  ? 'Tie'
                  : 'No result'
        const tip = `${word} · ${match.date} vs ${match.opponent}`
        const winner = match.outcome === 'W' ? us : match.outcome === 'L' ? match.opponent : ''
        return (
          <div className="res" key={match.id}>
            <div className="res-h">
              <ResultBadge outcome={match.outcome} forfeit={match.forfeit} tip={tip} />
              <div className="res-opp">
                <b>vs {match.opponent}</b>
                <TeamBadge name={match.opponent} logo={match.opponent_logo} compact />
              </div>
              <div className="res-when">{[match.date, match.ground].filter(Boolean).join(' · ')}</div>
              {match.final_badge ? <CupBadge label={match.final_badge} /> : null}
            </div>
            {match.forfeit || match.innings.length === 0 ? (
              <div className="res-board"><div className="res-empty">{match.forfeit ? 'Forfeit – no play' : 'No scorecard'}</div></div>
            ) : (
              <div className="res-board">
                {match.innings.map((innings, index) => {
                  const mark = !winner ? '' : innings.team === winner ? 'is-win' : 'is-lose'
                  return (
                    <div className={mark ? `res-side ${mark}` : 'res-side'} key={`${innings.team}-${index}`}>
                      <TeamBadge name={innings.team} logo={innings.logo} compact />
                      <span className="res-name">{innings.team}</span>
                      <span className="res-score">{innings.runs}/{innings.wickets}</span>
                      <span className="res-ov">{innings.overs ? `${innings.overs} ov` : ''}</span>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="res-f">
              <span className="res-sum">{match.result}</span>
              {match.scorecard_url ? <a href={match.scorecard_url} target="_blank" rel="noopener noreferrer">Scorecard</a> : null}
            </div>
          </div>
        )
      }) : <p className="note">No completed matches in this period.</p>}
    </Card>
  )
}

function Grounds({ dossier }: { dossier: Dossier }) {
  return (
    <>
      <GroundList icon="🏟️" title="Favourite grounds" tag="best win %" rows={dossier.grounds.favourite} bad={false} />
      <GroundList icon="🙈" title="Jinxed grounds" tag="worst win %" rows={dossier.grounds.jinxed} bad />
    </>
  )
}

function GroundList({ icon, title, tag, rows, bad }: { icon: string; title: string; tag: string; rows: Dossier['grounds']['favourite']; bad: boolean }) {
  return (
    <Card icon={icon} title={title} tag={tag}>
      {rows.length ? (
        <div className="grounds">
          {rows.map(ground => (
            <div className={`gc${bad ? ' bad' : ''}`} key={ground.name}>
              <div className="gn">
                <b>{ground.name}{ground.thin || ground.played < 2 ? <span className="thin">THIN</span> : null}</b>
                <span>{ground.won}W · {ground.lost}L · {ground.played} played</span>
              </div>
              <div className={`gp ${bad ? 'r' : 'g'}`}>{ground.rate}</div>
            </div>
          ))}
        </div>
      ) : <p className="note">None.</p>}
    </Card>
  )
}

function HowToBeat({ dossier }: { dossier: Dossier }) {
  const areas = beatAreas(dossier.how_to_beat?.areas)
  return (
    <Card icon="🎯" title="How to Beat Them" tag="This season and the last 5">
      <ul className="notes">
        {areas.map(area => (
          <li key={area.id}>
            <h3>{area.title}</h3>
            <span>{area.body}</span>
            {area.thin ? <div className="note">{area.fallback ?? 'Limited data. The closest read is shown above.'}</div> : null}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function InsightCard({ icon, title, insight, empty }: { icon: string; title: string; insight: Insight | undefined; empty: string }) {
  return (
    <Card icon={icon} title={title}>
      <p>{insight?.lead ?? empty}</p>
      {insight?.players.length ? insight.players.map((player, index) => <PlayerLine key={player.name} player={player} index={index} color="var(--gold)" />) : null}
      {insight?.points.length ? <ul className="notes">{insight.points.map(point => <li key={point}>{point}</li>)}</ul> : null}
      {insight?.thin ? <div className="note">{insight.note ?? 'Limited data.'}</div> : null}
    </Card>
  )
}

function Prepare({ insight }: { insight: PrepareNext | undefined }) {
  if (!insight) {
    return (
      <Card icon="🗓️" title="Prepare Next Match">
        <p className="note">Limited data. No next opponent is on the card yet.</p>
      </Card>
    )
  }
  return (
    <Card icon="🗓️" title="Prepare Next Match" tag={insight.ground ?? undefined}>
      <div className="hname">{insight.opponent}</div>
      <p className="hsub">{insight.when}{insight.ground ? ` · ${insight.ground}` : ''}</p>
      <h3>Toss</h3>
      <p>{insight.toss}</p>
      <h3>Their threats</h3>
      {insight.threats.length ? <ul className="notes">{insight.threats.map(item => <li key={item}>{item}</li>)}</ul> : <p className="note">None named.</p>}
      <h3>Checklist</h3>
      {insight.checklist.length ? <ul className="notes">{insight.checklist.map(item => <li key={item}>{item}</li>)}</ul> : null}
      {insight.thin ? <div className="note">{insight.note ?? 'Limited data.'}</div> : null}
    </Card>
  )
}

function Donut({ parts, center }: { parts: Array<{ label: string; value: number; color: string }>; center: [string, string] }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0) || 1
  const radius = 40
  const circ = 2 * Math.PI * radius
  let offset = 0
  const arcs = parts.map(part => {
    const length = circ * part.value / total
    const node = (
      <circle
        key={part.label}
        r={radius}
        cx="50"
        cy="50"
        fill="none"
        stroke={part.color}
        strokeWidth="14"
        strokeDasharray={`${length} ${circ - length}`}
        strokeDashoffset={-offset}
        transform="rotate(-90 50 50)"
      />
    )
    offset += length
    return node
  })
  return (
    <>
      <svg className="donut" viewBox="0 0 100 100" role="img" aria-label={parts.map(part => `${part.label} ${part.value}`).join(', ')}>
        <circle r={radius} cx="50" cy="50" fill="none" stroke="#ffffff10" strokeWidth="14" />
        {arcs}
        <text x="50" y="49" textAnchor="middle" fill="#eef5f0" fontSize="20" fontFamily="Bebas Neue, Impact, sans-serif">{center[0]}</text>
        <text x="50" y="63" textAnchor="middle" fill="#9fb5a8" fontSize="8">{center[1]}</text>
      </svg>
      <div className="leg">{parts.map(part => <span key={part.label}><i style={{ background: part.color }} />{part.label} {part.value}</span>)}</div>
    </>
  )
}
