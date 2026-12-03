import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { api as defaultApi, type Api } from '../api/client'
import type { Me } from '../api/types'
import { AppFooter } from '../components/brand'
import { Brand } from '../components/ui'

const MAX_FPL_TEAM_ID = 2_147_483_647

export function PendingBanner({
  api = defaultApi,
  me,
  onSaved,
}: {
  api?: Api
  me: Me
  onSaved?: (me: Me) => void
}) {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState(me)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const hasRequest = Boolean(
    current.requested_name
    || current.requested_league
    || current.requested_team
    || current.requested_fpl_team_id != null,
  )

  useEffect(() => {
    setCurrent(me)
  }, [me])

  function close() {
    setOpen(false)
    openButton.current?.focus()
  }

  async function checkStatus() {
    setStatusNote(null)
    try {
      const next = await api.getMe()
      setCurrent(next)
      onSaved?.(next)
      setStatusNote(next.status === 'pending'
        ? 'Still waiting for admin approval.'
        : 'Your account is approved.')
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Could not check approval status')
    }
  }

  return (
    <div className="pending-banner" role="status">
      <p>
        <b>Pending approval.</b>{' '}
        You are browsing public Cricket and FPL views while an admin reviews your account.
      </p>
      <div className="pending-actions">
        <button
          ref={openButton}
          type="button"
          className="btn"
          onClick={() => {
            setStatusNote(null)
            setOpen(true)
          }}
        >
          {hasRequest ? 'Edit request' : 'Request access'}
        </button>
        <button type="button" className="ghost" onClick={() => { void checkStatus() }}>Check status</button>
      </div>
      {statusNote ? <p className="pending-note">{statusNote}</p> : null}
      {open ? (
        <RequestModal
          api={api}
          me={current}
          onClose={close}
          onSaved={next => {
            setCurrent(next)
            onSaved?.(next)
          }}
        />
      ) : null}
    </div>
  )
}

function RequestModal({
  api,
  me,
  onClose,
  onSaved,
}: {
  api: Api
  me: Me
  onClose: () => void
  onSaved?: (me: Me) => void
}) {
  const titleId = useId()
  const closeButton = useRef<HTMLButtonElement>(null)
  const [name, setName] = useState(me.requested_name ?? '')
  const [league, setLeague] = useState(me.requested_league ?? '')
  const [team, setTeam] = useState(me.requested_team ?? '')
  const [fplTeamId, setFplTeamId] = useState(me.requested_fpl_team_id == null ? '' : String(me.requested_fpl_team_id))
  const [saved, setSaved] = useState(false)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    closeButton.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const requestedFplTeamId = parseOptionalTeamId(fplTeamId)
    if (requestedFplTeamId === 'invalid') {
      setSaved(false)
      setError('Enter a positive FPL team id, or leave it blank.')
      return
    }
    setBusy(true)
    setSaved(false)
    setError(null)
    setStatusNote(null)
    try {
      const updated = await api.patchRequest({
        requested_name: name.trim() || null,
        requested_league: league.trim() || null,
        requested_team: team.trim() || null,
        requested_fpl_team_id: requestedFplTeamId,
      })
      setSaved(true)
      onSaved?.(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the request')
    } finally {
      setBusy(false)
    }
  }

  async function checkStatus() {
    setError(null)
    setStatusNote(null)
    try {
      const next = await api.getMe()
      onSaved?.(next)
      setStatusNote(next.status === 'pending'
        ? 'Still waiting for admin approval.'
        : 'Your account is approved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check approval status')
    }
  }

  return createPortal(
    <div className="pending-back" onClick={onClose}>
      <div
        className="pending-dialog card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={event => event.stopPropagation()}
      >
        <button ref={closeButton} type="button" className="pending-x" aria-label="Close" onClick={onClose}>×</button>
        <h2 id={titleId}>Request access</h2>
        <p>Tell us who you are and which side you play for. Every field is optional. An admin uses them to recognize you.</p>
        <form className="stack" onSubmit={onSubmit}>
          <label>
            Name
            <input value={name} onChange={event => setName(event.target.value)} autoComplete="name" />
          </label>
          <label>
            Cricket League
            <input value={league} onChange={event => setLeague(event.target.value)} placeholder="DDCL" />
          </label>
          <label>
            Cricket Team
            <input value={team} onChange={event => setTeam(event.target.value)} placeholder="Bay Area Falcons" />
          </label>
          <label>
            FPL Team ID
            <input
              value={fplTeamId}
              onChange={event => setFplTeamId(event.target.value)}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Optional"
              aria-describedby="fpl-team-hint"
            />
          </label>
          <p id="fpl-team-hint" className="hint">Optional. Numbers only, from your Fantasy Premier League entry URL.</p>
          <button className="btn" type="submit" disabled={busy}>Save request</button>
        </form>
        {saved ? <p className="ok">Request saved. An admin can recognize you from this.</p> : null}
        {statusNote ? <p className="ok">{statusNote}</p> : null}
        {error ? <p className="msg" role="alert">{error}</p> : null}
        <p className="hint">Signed in as {me.email}.</p>
        <button type="button" className="ghost" onClick={() => { void checkStatus() }}>Check status</button>
      </div>
    </div>,
    document.body,
  )
}

function parseOptionalTeamId(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^[1-9]\d*$/.test(trimmed)) return 'invalid'
  const value = Number(trimmed)
  if (!Number.isSafeInteger(value) || value > MAX_FPL_TEAM_ID) return 'invalid'
  return value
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
