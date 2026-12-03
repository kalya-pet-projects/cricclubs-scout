import { Link } from 'react-router-dom'
import type { LeagueNavItem } from '../lib/sports'
import { TrophyMark } from './brand'

export function ComingSoon({ sport }: { sport: LeagueNavItem }) {
  const group = sport.group === 'fantasy' ? 'Fantasy Leagues' : 'Sports Leagues'
  return (
    <main>
      <section className="welcome soon-panel">
        <TrophyMark />
        <p className="soon-kicker"><span className="soon-pill">Soon</span> {group}</p>
        <h1>Coming Soon — <span>{sport.headline}</span></h1>
        <p>{sport.lede}</p>
        <ul className="soon-points">
          {sport.points.map(point => <li key={point}>{point}</li>)}
        </ul>
        <p className="soon-back"><Link to="/" className="ghost">Back to Cricket</Link></p>
      </section>
    </main>
  )
}
