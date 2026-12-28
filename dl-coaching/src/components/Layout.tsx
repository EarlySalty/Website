import { Link, Outlet, useLocation, useNavigationType } from 'react-router-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import { RefusalNoticeProvider } from '@/context/RefusalNoticeProvider'
import { AgentRefusalNotice, Avatar, DismissibleAlert } from '@/components/ui'
import { AGENT_END_URL, pickRefusal } from '@/lib/apiError'
import communityWordmark from '@/assets/brand/community-wordmark.svg'
import { coachingPageMetadata } from '@/seo'

interface MenuItem {
  to: string
  label: string
  exact?: boolean
  also?: string[]
}

interface MenuGroup {
  title: string
  items: MenuItem[]
}

interface MenuRoles {
  loggedIn: boolean
  isCoach: boolean
  isScrimCoach: boolean
  isOwner: boolean
}

function menuGroups({ loggedIn, isCoach, isScrimCoach, isOwner }: MenuRoles): MenuGroup[] {
  const groups: MenuGroup[] = [{
    title: 'Coaching',
    items: [
      { to: '/', label: 'Coaches', exact: true, also: ['/coaches'] },
      { to: '/anfrage', label: 'Coaching anfragen' },
      { to: '/so-laeufts', label: 'So läuft’s' },
    ],
  }]
  if (loggedIn) groups.push({
    title: 'Mein Bereich',
    items: [
      { to: '/mein-coaching', label: 'Mein Coaching' },
      { to: '/me/scrims', label: 'Mein Team' },
    ],
  })
  if (isCoach) groups.push({
    title: 'Coach-Bereich',
    items: [
      { to: '/coach', label: 'Übersicht', exact: true },
      { to: '/coach/coachings', label: 'Meine Coachings' },
      { to: '/coach/anfragen', label: 'Offene Anfragen' },
      { to: '/coach/termine', label: 'Termine' },
      ...(isScrimCoach ? [{ to: '/coach/profil', label: 'Mein Profil' }] : []),
      { to: '/coach/hilfe', label: 'Coach-Hilfe' },
    ],
  })
  if (isOwner) groups.push({ title: 'Leitung', items: [{ to: '/leitung', label: 'Gesamtübersicht' }] })
  groups.push({
    title: 'Scrims',
    items: [
      { to: '/scrims/signup', label: 'Scrims' },
      ...(isScrimCoach ? [
        { to: '/scrims', label: 'Scrim-Pool', exact: true, also: ['/scrims/teams'] },
        { to: '/scrims/lage', label: 'Scrim-Lage' },
      ] : []),
    ],
  })
  return groups
}

const communityLinks = [
  { href: '/', label: 'Startseite' },
  { href: '/mitspieler/', label: 'Mitspieler finden' },
  { href: '/patchnotes/', label: 'Patchnotes' },
  { href: '/beitreten/', label: 'Discord beitreten' },
]

function menuGroupId(title: string): string {
  return `menu-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
}

function matches(pathname: string, path: string, exact: boolean): boolean {
  if (exact) return pathname === path
  return pathname === path || pathname.startsWith(path + '/')
}

function isItemActive(pathname: string, item: MenuItem): boolean {
  return matches(pathname, item.to, !!item.exact) || (item.also ?? []).some((path) => matches(pathname, path, false))
}

function routeNotice(state: unknown): string | null {
  if (state && typeof state === 'object' && 'notice' in state && typeof state.notice === 'string') return state.notice
  return null
}

function useDocumentMetadata(pathname: string) {
  useEffect(() => {
    const metadata = coachingPageMetadata(pathname)
    document.body.classList.toggle('deadlock-world', metadata.isPublicOverview)
    document.title = metadata.title
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', metadata.canonical)
    for (const [selector, value] of [
      ['meta[name="description"]', metadata.description],
      ['meta[name="robots"]', metadata.robots],
      ['meta[property="og:title"]', metadata.title],
      ['meta[property="og:description"]', metadata.description],
      ['meta[property="og:url"]', metadata.canonical],
      ['meta[name="twitter:title"]', metadata.title],
      ['meta[name="twitter:description"]', metadata.description],
    ]) document.querySelector(selector)?.setAttribute('content', value)
    return () => document.body.classList.remove('deadlock-world')
  }, [pathname])
}

export default function Layout() {
  const { user, authError, logoutError, clearLogoutError, login, logout, isCoach, isScrimCoach, isOwner } = useAuth()
  const location = useLocation()
  const navigationType = useNavigationType()
  const [open, setOpen] = useState<'account' | 'navigation' | null>(null)
  const header = useRef<HTMLElement>(null)
  const sideMenu = useRef<HTMLElement>(null)
  const accountButton = useRef<HTMLButtonElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const notice = routeNotice(location.state)
  const refusal = pickRefusal([authError, logoutError])
  const groups = menuGroups({ loggedIn: !!user, isCoach, isScrimCoach, isOwner })

  useDocumentMetadata(location.pathname)

  useEffect(() => {
    setOpen(null)
    clearLogoutError()
  }, [location.pathname, clearLogoutError])

  useLayoutEffect(() => {
    if (navigationType !== 'POP' && !location.hash) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [location.pathname, location.hash, navigationType])

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      const target = event.target as Node
      if (!header.current?.contains(target) && !sideMenu.current?.contains(target)) setOpen(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (open === 'account') accountButton.current?.focus()
      if (open === 'navigation') menuButton.current?.focus()
      setOpen(null)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div className="page-shell flex min-h-screen flex-col">
      <a href="#inhalt" className="skip-link">Zum Inhalt springen</a>
      <header ref={header} className="coaching-header z-50">
        <div className="content-grid header-row">
          <Link to="/" className="brand-wordmark" aria-label="Deutsche Deadlock Community">
            <img src="/brand/logo/logo-192.png" className="brand-logo" alt="" />
            <img src={communityWordmark} className="brand-wordmark-img" alt="" />
          </Link>
          <div className="header-actions">
            {user ? <div className="account-wrapper">
              <button ref={accountButton} className="account-toggle" aria-label={`Konto von ${user.displayName}`} aria-expanded={open === 'account'} aria-controls="account-navigation" onClick={() => setOpen(open === 'account' ? null : 'account')}>
                <Avatar url={user.avatarUrl} name={user.displayName} size={32} />
                <span className="account-name">{user.displayName}</span>
                <span className="account-chevron" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="none"><path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </span>
              </button>
              {open === 'account' && <div id="account-navigation" className="account-panel">
                <p className="account-heading">{user.displayName}</p>
                <button className="account-logout" onClick={() => { setOpen(null); logout() }}>Abmelden</button>
              </div>}
            </div> : authError?.agent ? (
              <a className="header-login" href={AGENT_END_URL}>Agenten-Sitzung beenden</a>
            ) : <button className="header-login" onClick={login}>Einloggen</button>}
            <button ref={menuButton} className="mobile-menu-toggle" aria-expanded={open === 'navigation'} aria-controls="seitenmenue" onClick={() => setOpen(open === 'navigation' ? null : 'navigation')}>
              {open === 'navigation' ? 'Schließen' : 'Menü'}
            </button>
          </div>
        </div>
      </header>
      <div className="app-frame">
        <aside ref={sideMenu} id="seitenmenue" className={`side-menu${open === 'navigation' ? ' is-open' : ''}`}>
          <nav aria-label="Coaching-Menü">
            {groups.map((group) => (
              <div key={group.title} className="side-menu-group">
                <p className="side-menu-title" id={menuGroupId(group.title)}>{group.title}</p>
                <ul aria-labelledby={menuGroupId(group.title)}>
                  {group.items.map((item) => {
                    const active = isItemActive(location.pathname, item)
                    return (
                      <li key={item.to}>
                        <Link to={item.to} className={`side-menu-link${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}>{item.label}</Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
            <div className="side-menu-group side-menu-community">
              <p className="side-menu-title" id="menu-Community">Community</p>
              <ul aria-labelledby="menu-Community">
                {communityLinks.map((link) => (
                  <li key={link.href}><a href={link.href} className="side-menu-link">{link.label}</a></li>
                ))}
              </ul>
            </div>
          </nav>
        </aside>
        <main id="inhalt" className="app-main" tabIndex={-1}>
          {refusal ? (
            <div className="content-grid pt-6"><AgentRefusalNotice error={refusal} onDismiss={refusal === logoutError ? clearLogoutError : undefined} /></div>
          ) : logoutError && (
            <div className="content-grid pt-6"><DismissibleAlert message={logoutError.message} onDismiss={clearLogoutError} /></div>
          )}
          {notice && <div className="content-grid pt-6"><p className="route-notice" role="status">{notice}</p></div>}
          <RefusalNoticeProvider shellRefused={refusal !== null}><Outlet /></RefusalNoticeProvider>
        </main>
      </div>
      <footer className="relative z-10 mt-auto py-8" style={{ borderTop: '1px solid var(--border-dim)' }}>
        <div className="content-grid flex flex-wrap justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <p>Deutsche Deadlock Community · Coaching</p><p>© {new Date().getFullYear()} Deutsche Deadlock Community</p>
          <nav className="flex flex-wrap gap-4" aria-label="Community und Rechtliches"><a href="/">Start</a><a href="/mitspieler/">Mitspieler</a><a href="/patch/">Patch-Verlauf</a><a href="/beitreten/">Discord</a><a href="/twitch/impressum">Impressum</a><a href="/twitch/datenschutz">Datenschutz</a></nav>
          <p>Inoffizielles Community-Projekt. Nicht mit Valve verbunden.</p>
        </div>
      </footer>
    </div>
  )
}
