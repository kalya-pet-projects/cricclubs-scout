import { useState, type ReactNode } from 'react'
import type { PlayerCard } from '../api/types'
import { hue, initials, resultMark } from '../lib/format'

const ROLE_LABEL = { bat: 'Batter', bowl: 'Bowler', wk: 'WK', ar: 'All-rounder' } as const

export function Card({ icon, title, tag, children }: { icon: string; title: string; tag?: string; children: ReactNode }) {
  return (
    <section className="card">
      <div className="ch">
        <span className="ic" aria-hidden="true">{icon}</span>
        <h2>{title}</h2>
        {tag ? <span className="tag">{tag}</span> : null}
      </div>
      {children}
    </section>
  )
}

export function TeamBadge({ name, logo, compact = false }: { name: string; logo?: string | null; compact?: boolean }) {
  const letters = initials(name)
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null)
  const src = logo && brokenSrc !== logo ? logo : null
  if (compact) {
    if (!src) return <span className="av res-logo" style={{ background: hue(name) }}>{letters}</span>
    return <img className="res-logo" alt="" src={src} onError={() => setBrokenSrc(src)} />
  }
  if (!src) return <div className="badge">{letters}</div>
  return (
    <div className="badge has-logo">
      <img className="logo-img" alt="" src={src} onError={event => {
        const image = event.currentTarget
        image.classList.add('broken')
        image.closest('.badge')?.classList.add('show-fallback')
        setBrokenSrc(src)
      }} />
      <span className="fallback">{letters}</span>
    </div>
  )
}

export function FormPill({ form, note }: { form: PlayerCard['form']; note: string | null }) {
  if (form !== 'hot' && form !== 'cold') return null
  const label = form === 'hot' ? 'Hot' : 'Cold'
  return <span className={`form-badge ${form}`} title={note ?? `Last 5 compared with the season baseline`}>{label}</span>
}

export function PlayerLine({ player, index, color }: { player: PlayerCard; index: number; color: string }) {
  return (
    <div className="pl">
      <span className="rank">{index + 1}</span>
      <span className="av" style={{ background: hue(player.name) }}>{initials(player.name)}</span>
      <div className="pn">
        <b>
          {player.name}
          <FormPill form={player.form} note={player.form_note} />
        </b>
        <div className="roles">
          {player.roles.map(role => <span key={role} className={`role ${role}`}>{ROLE_LABEL[role]}</span>)}
        </div>
        <span>{player.detail}</span>
        <div className="mbar"><i style={{ width: `${Math.max(4, player.bar)}%`, background: color }} /></div>
      </div>
      <div className="big">
        <div className="v">{player.value}</div>
        <div className="k">{player.unit}</div>
      </div>
    </div>
  )
}

export function ResultBadge({ outcome, forfeit, tip }: { outcome: string; forfeit: boolean; tip: string }) {
  const mark = resultMark(outcome, forfeit)
  return <span className={`fc ${mark.code}`} title={tip} aria-label={tip}>{mark.code}</span>
}

export function CupBadge({ label }: { label: 'Gold Cup' | 'Silver Cup' }) {
  return <span className={`cup ${label === 'Gold Cup' ? 'gold' : 'silver'}`}>{label}</span>
}

export function Brand({ league, compact = false }: { league?: string; compact?: boolean }) {
  return (
    <div className="brand">
      <span className="ball" aria-hidden="true" />
      <span className="logo">CRIC<b>SCOUT</b></span>
      {compact ? null : league ? <span className="lgname">{league}</span> : <span className="lgname">Opponent scouting</span>}
    </div>
  )
}
