import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { AGENT_END_URL, agentRefusalGuidance, pickRefusal } from '@/api/refusal'
import { useAuth } from '@/context/AuthContext'
import { ShellRefusalContext } from '@/context/ShellRefusalContext'

export function ScrollBox({ hint, label, className, children }: { hint: string; label: string; className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [overflowing, setOverflowing] = useState(false)

  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => setOverflowing(element.scrollWidth - element.clientWidth > 1))
    observer.observe(element)
    Array.from(element.children).forEach((child) => observer.observe(child))
    return () => observer.disconnect()
  }, [])

  return (
    <>
      {overflowing && <p className="mb-2 text-right text-xs font-semibold text-sky-300">{hint} →</p>}
      <div ref={box} className={`overflow-x-auto ${className}`} {...(overflowing ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {})}>
        {children}
      </div>
    </>
  )
}

export default function Layout() {
  const { user, authError, logoutError, clearLogoutError, login, logout, isAdmin, isCoach } = useAuth()
  const location = useLocation()
  const refusal = pickRefusal([authError, logoutError])
  const [menuPath, setMenuPath] = useState<string | null>(null)
  const menuOpen = menuPath === location.pathname

  useEffect(() => {
    clearLogoutError()
  }, [location.pathname, clearLogoutError])

  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(path + '/')
  const navigation = [
    { to: '/', label: 'Tier List', exact: true },
    { to: '/heroes', label: 'Heroes' },
    { to: '/tierlists', label: 'Tier Lists' },
    { to: '/patchnotes', label: 'Patch Notes' },
    { to: '/coaching', label: 'Coaching' },
    { to: '/videos', label: 'Videos' },
  ]

  const navLink = (item: { to: string; label: string; exact?: boolean }, extra: string) => {
    const active = item.exact ? location.pathname === item.to : isActive(item.to)
    return (
      <Link
        key={item.to}
        to={item.to}
        onClick={() => setMenuPath(null)}
        aria-current={active ? 'page' : undefined}
        className={`rounded-full px-4 py-2 text-sm font-medium transition ${extra} ${
          active ? 'bg-white text-slate-950' : 'text-slate-300 hover:bg-white/8 hover:text-white'
        }`}
      >
        {item.label}
      </Link>
    )
  }

  return (
    <div className="page-shell min-h-screen">
      <header className="sticky top-0 z-50 border-b border-white/5 bg-[#080a10]/85 backdrop-blur-xl">
        <div className="content-grid">
          <div className="flex min-h-[78px] flex-wrap items-center justify-between gap-x-4 gap-y-3 py-3">
            <div className="flex items-center gap-8">
              <Link to="/" className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-br from-[#84e4ff] via-[#7c6cff] to-[#ff9d66] text-sm font-black tracking-[0.24em] text-[#081019]">
                  DM
                </span>
                <div>
                  <p className="text-[0.68rem] uppercase tracking-[0.28em] text-slate-400">Deathy's</p>
                  <p className="text-lg font-semibold tracking-tight text-white">Deadlock Meta</p>
                </div>
              </Link>

              <nav className="hidden items-center gap-2 rounded-full border border-white/8 bg-white/5 p-1 md:flex">
                {navigation.map((item) => navLink(item, ''))}
              </nav>
            </div>

            <button
              type="button"
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMenuPath(menuOpen ? null : location.pathname)}
              className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-200 md:hidden"
            >
              {menuOpen ? 'Close' : 'Menu'}
            </button>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {user ? (
                <>
                  <div className="hidden rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300 sm:block">
                    {user.displayName}
                  </div>
                  <Link
                    to="/coaching/me"
                    className="hidden rounded-full border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/6 hover:text-white sm:block"
                  >
                    Mein Coaching
                  </Link>
                  {isCoach && (
                    <Link
                      to="/coaching/dashboard"
                      className="rounded-full border border-sky-400/25 bg-sky-400/10 px-4 py-2 text-sm font-semibold text-sky-200 transition hover:bg-sky-400/16"
                    >
                      Coach
                    </Link>
                  )}
                  {isAdmin && (
                    <Link
                      to="/admin"
                      className="rounded-full border border-violet-400/25 bg-violet-400/10 px-4 py-2 text-sm font-semibold text-violet-200 transition hover:bg-violet-400/16"
                    >
                      Admin
                    </Link>
                  )}
                  <button onClick={logout} className="rounded-full border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/6 hover:text-white">
                    Logout
                  </button>
                </>
              ) : authError?.agent ? (
                <a
                  href={AGENT_END_URL}
                  className="inline-flex items-center rounded-full border border-[#c9a86a]/50 bg-[#c9a86a]/15 px-4 py-2 text-sm font-semibold text-[#efd49d]"
                >
                  Agenten-Sitzung beenden
                </a>
              ) : (
                <button
                  onClick={login}
                  className="rounded-full bg-[#5865F2] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#4752C4]"
                >
                  Login with Discord
                </button>
              )}
            </div>
          </div>
          {menuOpen && (
            <nav id="mobile-navigation" aria-label="Main" className="grid grid-cols-2 gap-2 pb-3 text-center md:hidden">
              {navigation.map((item) => navLink(item, 'border border-white/10'))}
              {user && navLink({ to: '/coaching/me', label: 'Mein Coaching' }, 'border border-white/10 sm:hidden')}
            </nav>
          )}
        </div>
      </header>

      <main className="relative z-10 flex-1">
        {(refusal || logoutError) && (
          <div className="content-grid pt-5">
            <div role="alert" className="rounded-xl border border-[#c9a86a]/40 bg-[#161616]/95 px-5 py-4 text-[#f2eee6]">
              <p className="text-[0.95rem] font-semibold">{(refusal ?? logoutError)?.message}</p>
              {refusal && (
                <>
                  <p className="mt-1.5 text-sm text-[#b5aea2]">{agentRefusalGuidance(refusal.status)}</p>
                  <div className="mt-3 flex flex-wrap gap-2.5">
                    <a href={AGENT_END_URL} className="inline-flex min-h-10 items-center rounded-lg bg-[#c8a86b] px-4 py-2 text-sm font-bold text-[#0b0b0b]">
                      Agenten-Sitzung beenden
                    </a>
                    {refusal.status !== 401 && (
                      <a href="/" className="inline-flex min-h-10 items-center rounded-lg border border-[#c9a86a]/35 px-4 py-2 text-sm font-semibold text-[#f2eee6]">
                        Zur Startseite
                      </a>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        <ShellRefusalContext.Provider value={refusal !== null}>
          <Outlet />
        </ShellRefusalContext.Provider>
      </main>

      <footer className="relative z-10 mt-20 border-t border-white/6 bg-[#07090f]/80">
        <div className="content-grid py-10">
          <div className="glass-panel rounded-[1.75rem] px-6 py-8">
            <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.22em] text-slate-400">Weekly Updated Meta</p>
                <p className="mt-2 text-2xl font-semibold tracking-tight text-white">Deathy&apos;s Deadlock Meta</p>
                <p className="mt-2 max-w-2xl text-sm text-slate-400">
                  Tier lists, pro builds and patch snapshots focused on competitive Deadlock play.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 text-sm text-slate-300">
                <Link to="/history" className="rounded-full border border-white/10 px-4 py-2 transition hover:bg-white/6 hover:text-white">History</Link>
                <Link to="/heroes" className="rounded-full border border-white/10 px-4 py-2 transition hover:bg-white/6 hover:text-white">Heroes</Link>
              </div>
            </div>
          </div>
          <div className="mt-6 text-center text-xs uppercase tracking-[0.24em] text-slate-400">
            © {new Date().getFullYear()} Deadlock Meta
          </div>
        </div>
      </footer>
    </div>
  )
}
