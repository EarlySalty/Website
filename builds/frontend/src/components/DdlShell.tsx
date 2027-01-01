import { type ReactNode, useEffect } from 'react'
import { Link, Outlet, useLocation, useOutletContext } from 'react-router-dom'
import { pickRefusal } from '@/api/refusal'
import { DdlRefusalPanel } from '@/components/DdlRefusalPanel'
import { useAuth } from '@/context/AuthContext'
import { ShellRefusalContext } from '@/context/ShellRefusalContext'
import '@/styles/ddl.css'

function useElevatorNav() {
  useEffect(() => {
    if (document.querySelector('script[src="/brand/nav.js"]')) return
    const script = document.createElement('script')
    script.src = '/brand/nav.js'
    script.defer = true
    document.body.appendChild(script)
  }, [])
}

function WorldHeader() {
  return (
    <header className="world-header">
      <a className="brand" href="/" aria-label="Deutsche Deadlock Community">
        <img src="/brand/logo/logo-192.png" className="brand-logo" alt="" width="54" height="54" />
        <img src="/brand/logo/wordmark.svg" className="brand-wordmark-img" alt="" width="220" height="48" />
      </a>
      <nav className="world-nav" aria-label="Community-Wege">
        <a href="/mitspieler/">Mitspieler</a>
        <a href="/coaching/">Coaching</a>
        <a href="/patch/">Patch-Verlauf</a>
        <a className="world-button" href="/beitreten/">Beitreten</a>
      </nav>
    </header>
  )
}

function WorldFooter() {
  return (
    <footer className="world-footer">
      <div className="world-footer-top">
        <div>
          <strong>Deutsche Deadlock Community</strong>
          <p>Mitspieler, Coaching und Deadlock auf Deutsch. Betrieben von EarlySalty.</p>
        </div>
        <nav aria-label="Seiten">
          <a href="/mitspieler/">Mitspieler</a>
          <a href="/coaching/">Coaching</a>
          <a href="/aktivitaet/">Aktivität &amp; Ränge</a>
          <a href="/patchnotes/">Patchnotes</a>
          <a href="/helden/">Helden</a>
          <a href="/streamer/">Streamer</a>
          <a href="/twitch/dashboard">Partner-Dashboard</a>
          <a href="/beitreten/">Beitreten</a>
          <a href="/builds/">Builds</a>
          <a href="/turnier/">Turnier</a>
        </nav>
        <nav aria-label="Weitere Links">
          <a href="https://discord.gg/PhkP3WgY7w" target="_blank" rel="noopener noreferrer">Discord</a>
          <a href="/patch/">Patch-Verlauf</a>
          <a href="/blog/">Blog</a>
          <a href="/twitch/impressum">Impressum</a>
          <a href="/twitch/datenschutz">Datenschutz</a>
        </nav>
      </div>
      <p className="world-footer-note">Betrieben von Nathanael Golla. Inoffizielles Community-Projekt. Nicht mit Valve verbunden. Deadlock und die Spielbilder gehören Valve. Informationen zur YouTube-Verbindung und zu Google-Daten stehen in der Datenschutzerklärung. © {new Date().getFullYear()} Deutsche Deadlock Community</p>
    </footer>
  )
}

function AccountBar({ back }: { back: boolean }) {
  const { user, isLoading, authError, login, logout } = useAuth()
  const canLogin = !user && !isLoading && !authError?.agent
  return (
    <div className="videos-bar">
      {back && <Link to="/videos" className="app-button">Zurück zur Bibliothek</Link>}
      {!back && canLogin && <p className="app-muted">Du machst Deadlock-Videos? Melde dich an und trag deinen Kanal ein.</p>}
      {user && <p className="app-muted">Angemeldet als {user.displayName || user.username}</p>}
      {user && <button type="button" className="app-button" onClick={() => { void logout() }}>Abmelden</button>}
      {canLogin && <button type="button" className="app-button" onClick={login}>Anmelden</button>}
    </div>
  )
}

export function WorldPage({ invitation, title, back = false, children }: { invitation: string; title: string; back?: boolean; children: ReactNode }) {
  const notices = useOutletContext<ReactNode>()
  return (
    <>
      <section className="world-hero world-poster world-small-hero world-head">
        <picture className="world-picture">
          <source type="image/avif" srcSet="/brand/world/square-960.avif 960w, /brand/world/square-1920.avif 1920w" sizes="100vw" />
          <img src="/brand/world/square-1920.webp" srcSet="/brand/world/square-960.webp 960w, /brand/world/square-1920.webp 1920w" sizes="100vw" width="1920" height="1080" fetchPriority="high" alt="" />
        </picture>
        <div className="world-wrap">
          <div className="world-copy">
            <p className="world-invitation">{invitation}</p>
            <h1>{title}</h1>
          </div>
        </div>
      </section>
      <div className="app-page">
        <AccountBar back={back} />
        {notices}
        {children}
      </div>
    </>
  )
}

export default function DdlShell() {
  useElevatorNav()
  const { authError, logoutError, clearLogoutError } = useAuth()
  const location = useLocation()
  const refusal = pickRefusal([authError, logoutError])

  useEffect(() => {
    clearLogoutError()
  }, [location.pathname, clearLogoutError])

  const notices = (
    <ShellRefusalContext.Provider value={false}>
      {!refusal && logoutError && <p className="videos-notice" role="alert">{logoutError.message}</p>}
      {refusal && <DdlRefusalPanel error={refusal} />}
    </ShellRefusalContext.Provider>
  )

  return (
    <>
      <WorldHeader />
      <main>
        <ShellRefusalContext.Provider value={refusal !== null}>
          <Outlet context={notices} />
        </ShellRefusalContext.Provider>
      </main>
      <WorldFooter />
    </>
  )
}

export function DdlPage() {
  return (
    <div className="ddl-page">
      <link rel="stylesheet" href="/brand/tokens.css" />
      <div className="ddl-main">
        <Outlet />
      </div>
    </div>
  )
}
