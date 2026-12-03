import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, setAccessToken, setApiTransport, setDemoPersona, setGuestApi, showDemoSwitcher, supabaseConfigured } from '../api/client'
import type { Me, Persona } from '../api/types'
import { getSupabase } from './supabase'

const PERSONA_KEY = 'cric-scout-persona'

interface AuthValue {
  ready: boolean
  me: Me | null
  error: string | null
  notice: string | null
  demoAvailable: boolean
  supabaseReady: boolean
  signInDemo: (persona: Persona) => Promise<void>
  signInGoogle: () => Promise<void>
  signInMagicLink: (email: string) => Promise<void>
  signOut: () => Promise<void>
  refreshMe: () => Promise<void>
  setNotice: (notice: string | null) => void
}

const AuthContext = createContext<AuthValue | null>(null)

function isPersona(value: string | null): value is Persona {
  return value === 'admin' || value === 'player' || value === 'pending'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const demoAvailable = showDemoSwitcher()
  const supabaseReady = supabaseConfigured()

  const refreshMe = useCallback(async () => {
    const supabase = await getSupabase()
    if (supabase && !sessionStorage.getItem(PERSONA_KEY)) {
      const { data } = await supabase.auth.refreshSession()
      if (data.session?.access_token) setAccessToken(data.session.access_token)
    }
    const next = await api.getMe()
    setMe(next)
  }, [])

  useEffect(() => {
    let ignore = false
    let unsubscribe = () => {}
    const saved = sessionStorage.getItem(PERSONA_KEY)
    void (async () => {
      const supabase = await getSupabase()
      if (ignore) return
      if (isPersona(saved) && (demoAvailable || !supabase)) {
        setApiTransport('mock')
        setDemoPersona(saved)
        setAccessToken(null)
        try {
          const next = await api.getMe()
          if (!ignore) setMe(next)
        } catch (err) {
          if (!ignore) setError(err instanceof Error ? err.message : 'Could not restore the demo session')
        } finally {
          if (!ignore) setReady(true)
        }
        return
      }
      if (!supabase) {
        setGuestApi()
        if (!ignore) setReady(true)
        return
      }
      try {
        const { data } = await supabase.auth.getSession()
        if (ignore) return
        const token = data.session?.access_token ?? null
        setAccessToken(token)
        setApiTransport(token ? 'live' : 'auto')
        if (token) {
          const next = await api.getMe()
          if (!ignore) setMe(next)
        }
      } catch (err) {
        if (!ignore) setError(err instanceof Error ? err.message : 'Could not restore the session')
      } finally {
        if (!ignore) setReady(true)
      }
      if (ignore) return
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        const token = session?.access_token ?? null
        setAccessToken(token)
        if (token) {
          sessionStorage.removeItem(PERSONA_KEY)
          setApiTransport('live')
          void api.getMe().then(next => { if (!ignore) setMe(next) }).catch(err => {
            if (!ignore) setError(err instanceof Error ? err.message : 'Could not load your account')
          })
        } else if (!sessionStorage.getItem(PERSONA_KEY)) {
          setGuestApi()
          setMe(null)
        }
      })
      const stop = () => data.subscription.unsubscribe()
      if (ignore) stop()
      else unsubscribe = stop
    })()
    return () => {
      ignore = true
      unsubscribe()
    }
  }, [demoAvailable])

  const signInDemo = useCallback(async (persona: Persona) => {
    const supabase = await getSupabase()
    if (supabase) await supabase.auth.signOut()
    sessionStorage.setItem(PERSONA_KEY, persona)
    setAccessToken(null)
    setApiTransport('mock')
    setDemoPersona(persona)
    setError(null)
    setNotice(null)
    setMe(await api.getMe())
  }, [])

  const signInGoogle = useCallback(async () => {
    const supabase = await getSupabase()
    if (!supabase) {
      setNotice('Google sign-in needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Use a demo role below to look around.')
      return
    }
    setNotice(null)
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (authError) setError(authError.message)
  }, [])

  const signInMagicLink = useCallback(async (email: string) => {
    const supabase = await getSupabase()
    if (!supabase) {
      setNotice('Magic links need VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Use a demo role below to look around.')
      return
    }
    const { error: authError } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    })
    if (authError) {
      setError(authError.message)
      return
    }
    setNotice('Check your email for the magic link.')
  }, [])

  const signOut = useCallback(async () => {
    sessionStorage.removeItem(PERSONA_KEY)
    setGuestApi()
    setApiTransport('auto')
    setAccessToken(null)
    setMe(null)
    setNotice(null)
    const supabase = await getSupabase()
    if (supabase) await supabase.auth.signOut()
  }, [])

  const value = useMemo<AuthValue>(() => ({
    ready,
    me,
    error,
    notice,
    demoAvailable,
    supabaseReady,
    signInDemo,
    signInGoogle,
    signInMagicLink,
    signOut,
    refreshMe,
    setNotice,
  }), [ready, me, error, notice, demoAvailable, supabaseReady, signInDemo, signInGoogle, signInMagicLink, signOut, refreshMe])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
