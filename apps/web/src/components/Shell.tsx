import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { Me } from '../api/types'
import { canAccessAdmin } from '../lib/access'
import { FANTASY_LEAGUES, SPORTS_LEAGUES, type LeagueNavItem } from '../lib/sports'
import { AppFooter, TrophyMark, Wordmark } from './brand'
import { Brand } from './ui'

const RAIL_KEY = 'cric-scout-rail'
const DESKTOP_QUERY = '(min-width: 900px)'

function useDesktop(): boolean {
  const [desktop, setDesktop] = useState(() => {
    if (typeof window.matchMedia !== 'function') return false
    return window.matchMedia(DESKTOP_QUERY).matches
  })

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(DESKTOP_QUERY)
    const onChange = () => setDesktop(media.matches)
    onChange()
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  return desktop
}

export function Shell({
  me,
  onSignOut,
  picks,
  children,
}: {
  me: Me | null
  onSignOut?: () => void
  picks?: ReactNode
  children: ReactNode
}) {
  const desktop = useDesktop()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => sessionStorage.getItem(RAIL_KEY) === '1')
  const [sportsOpen, setSportsOpen] = useState(true)
  const [fantasyOpen, setFantasyOpen] = useState(true)

  useEffect(() => {
    if (desktop) setMobileOpen(false)
  }, [desktop])

  useEffect(() => {
    if (!mobileOpen || desktop) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false)
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKey)
    }
  }, [mobileOpen, desktop])

  useEffect(() => {
    const bar = document.getElementById('bar')
    if (!bar) return
    const apply = () => {
      document.documentElement.style.setProperty('--bar-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`)
    }
    apply()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(apply) : null
    observer?.observe(bar)
    window.addEventListener('resize', apply)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', apply)
    }
  }, [])

  function dismiss() {
    setMobileOpen(false)
  }

  function toggle() {
    if (desktop) {
      setCollapsed(current => {
        const next = !current
        sessionStorage.setItem(RAIL_KEY, next ? '1' : '0')
        return next
      })
      return
    }
    setMobileOpen(current => !current)
  }

  const admin = canAccessAdmin(me)
  const onAdmin = location.pathname === '/admin'
  const params = new URLSearchParams(location.search)
  const leaguesOn = onAdmin && (params.get('tab') === 'leagues' || location.hash === '#leagues')
  const usersOn = onAdmin && !leaguesOn
  const rail = desktop && collapsed
  const showSports = rail || sportsOpen
  const showFantasy = rail || fantasyOpen
  const drawerOpen = !desktop && mobileOpen
  const menuLabel = desktop ? (collapsed ? 'Expand navigation' : 'Collapse navigation') : 'Menu'
  const name = me?.requested_name?.trim() || me?.email || ''
  const email = me && me.email && me.email !== name ? me.email : ''
  const role = me?.role === 'admin' ? 'Admin' : 'Player'

  return (
    <div className={`app-shell${desktop && collapsed ? ' is-collapsed' : ''}`}>
      {drawerOpen ? <button type="button" className="backdrop" aria-label="Dismiss menu" onClick={dismiss} /> : null}
      <aside
        id="app-nav"
        className={`sidebar${drawerOpen ? ' is-open' : ''}${desktop && collapsed ? ' is-collapsed' : ''}`}
        aria-label="Primary"
        aria-hidden={desktop || drawerOpen ? undefined : true}
      >
        <div className="side-head">
          <Link to="/" className="side-brand" onClick={dismiss}>
            <TrophyMark />
            <Wordmark className="side-word" />
          </Link>
          {desktop ? null : (
            <button type="button" className="side-close" aria-label="Close menu" onClick={dismiss}>×</button>
          )}
        </div>
        <div className="side-scroll">
          <section className="side-group" aria-label="Sports Leagues">
            <button type="button" className="side-toggle" aria-expanded={sportsOpen} onClick={() => setSportsOpen(open => !open)}>
              <span className="nav-text">Sports Leagues</span>
              <span className="chev" aria-hidden="true">{sportsOpen ? '▾' : '▸'}</span>
            </button>
            {showSports ? <div className="side-items">{SPORTS_LEAGUES.map(item => sportLink(item, sportOn(item, onAdmin, location.pathname), dismiss))}</div> : null}
          </section>
          <section className="side-group" aria-label="Fantasy Leagues">
            <button type="button" className="side-toggle" aria-expanded={fantasyOpen} onClick={() => setFantasyOpen(open => !open)}>
              <span className="nav-text">Fantasy Leagues</span>
              <span className="chev" aria-hidden="true">{fantasyOpen ? '▾' : '▸'}</span>
            </button>
            {showFantasy ? <div className="side-items">{FANTASY_LEAGUES.map(item => sportLink(item, sportOn(item, onAdmin, location.pathname), dismiss))}</div> : null}
          </section>
          {admin ? (
            <>
              <p className="side-label">Admin</p>
              <Link
                to="/admin#users"
                className={usersOn ? 'nav-link on' : 'nav-link'}
                aria-current={usersOn ? 'page' : undefined}
                onClick={dismiss}
              >
                <span className="nav-mark" aria-hidden="true">U</span>
                <span className="nav-text">Users & Grants</span>
              </Link>
              <Link
                to="/admin?tab=leagues"
                className={leaguesOn ? 'nav-link on' : 'nav-link'}
                aria-current={leaguesOn ? 'page' : undefined}
                onClick={dismiss}
              >
                <span className="nav-mark" aria-hidden="true">L</span>
                <span className="nav-text">Leagues</span>
              </Link>
            </>
          ) : null}
        </div>
        <div className="side-foot">
          {me ? (
            <>
              <div className="side-id">
                <b className="side-name">{name}</b>
                <span className={`role-badge ${me.role === 'admin' ? 'admin' : 'player'}`}>{role}</span>
                {email ? <span className="side-email">{email}</span> : null}
              </div>
              <button type="button" className="ghost side-out" onClick={() => { dismiss(); onSignOut?.() }}>
                <span className="nav-mark" aria-hidden="true">↪</span>
                <span className="nav-text">Sign out</span>
              </button>
            </>
          ) : (
            <Link to="/signin" className="ghost side-out" onClick={dismiss}>
              <span className="nav-mark" aria-hidden="true">→</span>
              <span className="nav-text">Sign in</span>
            </Link>
          )}
        </div>
      </aside>
      <div className="shell-main">
        <div className={`sticky${picks ? ' has-picks' : ''}`} id="bar">
          <div className="bar-top">
            <button
              type="button"
              className="menu-btn"
              aria-label={menuLabel}
              aria-expanded={desktop ? !collapsed : mobileOpen}
              aria-controls="app-nav"
              onClick={toggle}
            >
              <span aria-hidden="true">☰</span>
            </button>
            <Brand compact />
            {me ? null : <Link to="/signin" className="btn bar-signin">Sign in</Link>}
          </div>
          {picks ? <div className="bar-picks">{picks}</div> : null}
        </div>
        {children}
        <AppFooter />
      </div>
    </div>
  )
}

function sportOn(item: LeagueNavItem, onAdmin: boolean, pathname: string): boolean {
  if (onAdmin) return false
  return pathname === item.href
}

function sportLink(item: LeagueNavItem, on: boolean, onNavigate: () => void) {
  return (
    <Link
      key={item.id}
      to={item.href}
      className={on ? 'nav-link on' : 'nav-link'}
      aria-current={on ? 'page' : undefined}
      onClick={onNavigate}
    >
      <span className="nav-mark" aria-hidden="true">{item.mark}</span>
      <span className="nav-text">{item.label}</span>
      {item.soon ? <span className="soon-pill">Soon</span> : null}
    </Link>
  )
}
