import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import { AdminPage } from './pages/AdminPage'
import { AuthPage } from './pages/AuthPage'
import { PendingPage, RevokedPage } from './pages/PendingPage'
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
  if (!auth.me) return <AuthPage />
  if (auth.me.status === 'pending') {
    return <PendingPage me={auth.me} onSaved={next => { void auth.refreshMe().catch(() => next) }} onSignOut={() => { void auth.signOut() }} />
  }
  if (auth.me.status === 'revoked') return <RevokedPage me={auth.me} onSignOut={() => { void auth.signOut() }} />
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/admin" element={<AdminPage me={auth.me} onChanged={() => { void auth.refreshMe() }} onSignOut={() => { void auth.signOut() }} />} />
        <Route path="*" element={<ScoutingPage me={auth.me} onSignOut={() => { void auth.signOut() }} />} />
      </Routes>
    </BrowserRouter>
  )
}
