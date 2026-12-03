import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Persona } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { AppFooter } from '../components/brand'
import { Brand } from '../components/ui'

const DEMOS: Array<{ persona: Persona; label: string }> = [
  { persona: 'admin', label: 'Continue as Admin' },
  { persona: 'player', label: 'Continue as Approved Tagged Player' },
  { persona: 'pending', label: 'Continue as Pending User' },
]

export function AuthPage() {
  const auth = useAuth()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)

  async function onMagicLink(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await auth.signInMagicLink(email.trim())
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="plain-page">
      <div className="sticky" id="bar"><Brand /></div>
      <main>
        <section className="welcome">
          <div className="wball" aria-hidden="true" />
          <h1>Know your<br /><span>opponent.</span></h1>
          <p className="lead">Form, player stats, and results are open to everyone. Sign in to unlock players to watch, grounds, and how to beat them.</p>
        </section>
        <section className="card">
          <div className="ch"><span className="ic" aria-hidden="true">🔐</span><h2>Sign in</h2></div>
          <div className="stack">
            <button type="button" className="btn" onClick={() => { void auth.signInGoogle() }}>Continue with Google</button>
            <form className="stack" onSubmit={onMagicLink}>
              <label>
                Email
                <input type="email" required value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" />
              </label>
              <button type="submit" className="ghost" disabled={busy}>Email me a magic link</button>
            </form>
          </div>
          {auth.notice ? <p className="ok">{auth.notice}</p> : null}
          {auth.error ? <p className="msg" role="alert">{auth.error}</p> : null}
        </section>
        <p className="guest-return"><Link to="/" className="ghost">Continue as guest</Link></p>
        {auth.demoAvailable ? (
          <section className="card">
            <div className="ch"><span className="ic" aria-hidden="true">🧪</span><h2>Local demo</h2></div>
            <p>No Supabase project is required. Open the app as an admin, an approved tagged player, or a pending user.</p>
            <div className="demo-actions">
              {DEMOS.map(demo => (
                <button key={demo.persona} type="button" className="btn" onClick={() => { void auth.signInDemo(demo.persona) }}>{demo.label}</button>
              ))}
            </div>
          </section>
        ) : null}
      </main>
      <AppFooter />
    </div>
  )
}
