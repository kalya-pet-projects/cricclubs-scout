import { useState, type FormEvent } from 'react'
import { api as defaultApi, type Api } from '../api/client'
import type { Me } from '../api/types'
import { AppFooter } from '../components/brand'
import { Brand } from '../components/ui'

export function PendingPage({ api = defaultApi, me, onSaved, onSignOut }: { api?: Api; me: Me; onSaved?: (me: Me) => void; onSignOut?: () => void }) {
  const [name, setName] = useState(me.requested_name ?? '')
  const [league, setLeague] = useState(me.requested_league ?? '')
  const [team, setTeam] = useState(me.requested_team ?? '')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setSaved(false)
    setError(null)
    try {
      const updated = await api.patchRequest({
        requested_name: name.trim() || null,
        requested_league: league.trim() || null,
        requested_team: team.trim() || null,
      })
      setSaved(true)
      onSaved?.(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the request')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="plain-page">
      <div className="sticky" id="bar"><Brand league="Pending approval" /></div>
      <main>
        <section className="card">
          <div className="ch"><span className="ic" aria-hidden="true">⏳</span><h2>Waiting for approval</h2></div>
          <p>Tell us who you are and which side you play for. Name, league, and team are optional. They let an admin recognize you and tag the team in one click.</p>
          <form className="stack" onSubmit={onSubmit}>
            <label>
              Name
              <input value={name} onChange={event => setName(event.target.value)} autoComplete="name" />
            </label>
            <label>
              League
              <input value={league} onChange={event => setLeague(event.target.value)} placeholder="DDCL" />
            </label>
            <label>
              Team
              <input value={team} onChange={event => setTeam(event.target.value)} placeholder="Bay Area Falcons" />
            </label>
            <button className="btn" type="submit" disabled={busy}>Save request</button>
          </form>
          {saved ? <p className="ok">Request saved. An admin can recognize and tag you from this.</p> : null}
          {error ? <p className="msg" role="alert">{error}</p> : null}
          <p className="hint">Signed in as {me.email}.</p>
          <button type="button" className="ghost" onClick={() => onSignOut?.()}>Sign out</button>
        </section>
      </main>
      <AppFooter />
    </div>
  )
}

export function RevokedPage({ me, onSignOut }: { me: Me; onSignOut?: () => void }) {
  return (
    <div className="plain-page">
      <div className="sticky" id="bar"><Brand league="Access revoked" /></div>
      <main>
        <section className="card">
          <div className="ch"><span className="ic" aria-hidden="true">🚫</span><h2>Access revoked</h2></div>
          <p>This account can no longer open team dossiers. Contact an admin if that is a mistake.</p>
          <p className="hint">Signed in as {me.email}.</p>
          <button type="button" className="ghost" onClick={() => onSignOut?.()}>Sign out</button>
        </section>
      </main>
      <AppFooter />
    </div>
  )
}
