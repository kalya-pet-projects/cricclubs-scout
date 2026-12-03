import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import { AdminPage } from './pages/AdminPage'
import { AuthPage } from './pages/AuthPage'
import { PendingPage, RevokedPage } from './pages/PendingPage'
import { FplPage } from './pages/FplPage'
import { ScoutingPage } from './pages/ScoutingPage'

export function App() {
  const auth = useAuth()
  if (!auth.ready) {
    return (
      <main>
        <div className="prog">
          <div className="pitch" aria-hidden="true"><div className="pball" /></div>
          <b>Loading</b>
        </div>
      </main>
    )
  }
  if (auth.me?.status === 'pending') {
    return <PendingPage me={auth.me} onSaved={next => { void auth.refreshMe().catch(() => next) }} onSignOut={() => { void auth.signOut() }} />
  }
  if (auth.me?.status === 'revoked') return <RevokedPage me={auth.me} onSignOut={() => { void auth.signOut() }} />
  const me = auth.me
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/signin" element={<AuthPage />} />
        {me ? <Route path="/admin" element={<AdminPage me={me} onChanged={() => { void auth.refreshMe() }} onSignOut={() => { void auth.signOut() }} />} /> : null}
        <Route path="/fpl" element={<FplPage me={me} onSignOut={me ? () => { void auth.signOut() } : undefined} />} />
        <Route path="/fantasy/premier-league" element={<FplPage me={me} onSignOut={me ? () => { void auth.signOut() } : undefined} />} />
        <Route path="*" element={<ScoutingPage me={me} onSignOut={me ? () => { void auth.signOut() } : undefined} />} />
      </Routes>
    </BrowserRouter>
  )
}
