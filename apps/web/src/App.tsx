import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import { AdminPage } from './pages/AdminPage'
import { CricketRequestsPage } from './pages/CricketRequestsPage'
import { AuthPage } from './pages/AuthPage'
import { RevokedPage } from './pages/PendingPage'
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
  if (auth.me?.status === 'revoked') return <RevokedPage me={auth.me} onSignOut={() => { void auth.signOut() }} />
  const me = auth.me
  const onSignOut = me ? () => { void auth.signOut() } : undefined
  const onAccountChange = () => { void auth.refreshMe() }
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/signin" element={<AuthPage />} />
        {me ? <Route path="/admin" element={<AdminPage me={me} onChanged={() => { void auth.refreshMe() }} onSignOut={onSignOut} onAccountChange={onAccountChange} />} /> : null}
        <Route path="/cricket/requests" element={<CricketRequestsPage me={me} onSignOut={onSignOut} onAccountChange={onAccountChange} />} />
        <Route path="/fpl" element={<FplPage me={me} onSignOut={onSignOut} onAccountChange={onAccountChange} />} />
        <Route path="/fantasy/premier-league" element={<FplPage me={me} onSignOut={onSignOut} onAccountChange={onAccountChange} />} />
        <Route path="*" element={<ScoutingPage me={me} onSignOut={onSignOut} onAccountChange={onAccountChange} />} />
      </Routes>
    </BrowserRouter>
  )
}
