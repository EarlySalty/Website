import { useEffect } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { AGENT_END_URL, agentRefusalGuidance } from '@/api/refusal'
import { useAuth } from '@/context/AuthContext'
import '@/styles/ddl.css'

// Lädt das zentrale Marken-Paket (Fonts, Tokens, Fahrstuhl-Nav) der DDL-Domain.
function useBrandAssets() {
  useEffect(() => {
    document.title = 'Video-Bibliothek | Deutsche Deadlock Community'
    const head = document.head
    const added: HTMLElement[] = []
    for (const href of ['/brand/tokens.css', '/brand/nav.css']) {
      if (!head.querySelector(`link[href="${href}"]`)) {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = href
        head.appendChild(link)
        added.push(link)
      }
    }
    const favicon = head.querySelector<HTMLLinkElement>('link[rel~="icon"]')
    if (favicon) favicon.href = '/brand/logo/favicon-64.png'
    if (!document.querySelector('script[src="/brand/nav.js"]')) {
      const script = document.createElement('script')
      script.src = '/brand/nav.js'
      script.defer = true
      document.body.appendChild(script)
      added.push(script)
    }
    return () => added.forEach(el => el.remove())
  }, [])
}

export default function DdlShell() {
  useBrandAssets()
  const { user, authError, logoutError, clearLogoutError, login, logout } = useAuth()
  const location = useLocation()

  useEffect(() => {
    clearLogoutError()
  }, [location.pathname, clearLogoutError])

  return (
    <div className="ddl-shell">
      <header className="ddl-header">
        <a className="ddl-brand" href="/" aria-label="Deutsche Deadlock Community">
          <img className="logo" src="/brand/logo/logo-192.png" alt="" />
          <img className="wordmark" src="/brand/logo/wordmark.svg" alt="" />
        </a>
        <nav className="ddl-header-nav" aria-label="Bereichsnavigation">
          <a href="/">Empfang</a>
          <Link to="/videos" className="active">Videos</Link>
          {user ? (
            <a href="#" onClick={event => { event.preventDefault(); logout() }}>Abmelden</a>
          ) : authError?.agent ? null : (
            <a href="#" onClick={event => { event.preventDefault(); login() }}>Anmelden</a>
          )}
        </nav>
      </header>
      <main className="ddl-main">
        {logoutError && (
          <div className="ddl-notice" role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '.75rem' }}>
            <span>{logoutError}</span>
            <a className="ddl-link" href={AGENT_END_URL}>Agenten-Sitzung beenden</a>
          </div>
        )}
        {!logoutError && authError?.agent && (
          <section className="ddl-panel" role="alert" style={{ display: 'grid', gap: '.75rem' }}>
            <p className="ddl-kicker">Agenten-Sitzung</p>
            <p className="ddl-lead" style={{ margin: 0, color: 'var(--bone)' }}>{authError.message}</p>
            <p className="ddl-muted" style={{ margin: 0 }}>{agentRefusalGuidance(authError.status)}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.75rem', marginTop: '.25rem' }}>
              <a className="ddl-btn mini" href={AGENT_END_URL}>Agenten-Sitzung beenden</a>
              {authError.status !== 401 && <a className="ddl-btn-ghost mini" href="/">Zur Startseite</a>}
            </div>
          </section>
        )}
        <Outlet />
      </main>
      <footer className="ddl-footer">
        <img src="/brand/logo/wordmark.svg" alt="Deutsche Deadlock Community" />
        <p>Von der Community, für die Community</p>
      </footer>
    </div>
  )
}
