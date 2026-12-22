import type { ReactNode } from 'react'
import type { ApiError } from '@/api/client'
import { useAuth } from '@/context/AuthContext'
import { AGENT_END_URL, agentRefusalGuidance, isAgentError } from '@/lib/apiError'

export function SectionHead({ label, count, action }: { label: string; count?: number; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <span className="font-mono-data text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--amber)' }}>
        {'// '}{label}
      </span>
      {count !== undefined && (
        <span
          className="font-mono-data rounded-sm px-1.5 py-0.5 text-[10px] font-bold"
          style={{ background: 'var(--amber-glow)', color: 'var(--amber)', border: '1px solid var(--amber-border)' }}
        >
          {String(count).padStart(2, '0')}
        </span>
      )}
      <div className="divider flex-1" />
      {action}
    </div>
  )
}

export function EmptyState({ title, copy, children }: { title: string; copy?: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-state-mark">◇ ◇ ◇</span>
      <p className="empty-state-title">{title}</p>
      {copy && <p className="empty-state-copy">{copy}</p>}
      {children && <div className="mt-4 flex justify-center">{children}</div>}
    </div>
  )
}

export function AgentRefusalNotice({ error }: { error: ApiError }) {
  return (
    <div className="empty-state" role="alert">
      <span className="empty-state-mark">◇ ◇ ◇</span>
      <p className="empty-state-title">Agenten-Sitzung</p>
      <p className="empty-state-copy">{error.message}</p>
      <p className="empty-state-copy mt-2" style={{ color: 'var(--text-muted)' }}>{agentRefusalGuidance(error.status)}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        <a href={AGENT_END_URL} className="btn-amber">Agenten-Sitzung beenden</a>
        {error.status !== 401 && <a href="/" className="btn-ghost">Zur Startseite</a>}
      </div>
    </div>
  )
}

export function AgentRefusalBanner({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <div
      className="route-notice flex flex-wrap items-center justify-between gap-3"
      role="alert"
      style={{ borderColor: 'var(--amber-border)' }}
    >
      <span>{message}</span>
      <div className="flex flex-wrap items-center gap-3">
        <a href={AGENT_END_URL} className="underline" style={{ color: 'var(--amber)' }}>Agenten-Sitzung beenden</a>
        {onDismiss && <button type="button" className="text-xs underline" onClick={onDismiss}>Schließen</button>}
      </div>
    </div>
  )
}

export function Avatar({ url, name, size = 48, className = '' }: { url?: string | null; name?: string | null; size?: number; className?: string }) {
  const initial = (name || '?').charAt(0).toUpperCase()
  return (
    <div className={`avatar-frame flex-shrink-0 overflow-hidden ${className}`} style={{ width: size, height: size }}>
      {url ? (
        <img src={url} alt={name || ''} className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <div
          className="font-display flex h-full w-full items-center justify-center font-bold"
          style={{ color: 'var(--amber)', fontSize: size * 0.42 }}
        >
          {initial}
        </div>
      )}
    </div>
  )
}

export function PageSpinner() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="spinner h-8 w-8" />
    </div>
  )
}

export function PageIntro({ title, purpose, children }: { title: string; purpose: string; children?: ReactNode }) {
  return (
    <div className="page-intro animate-in-left">
      <h1 className="section-title">{title}</h1>
      <p>{purpose}</p>
      {children}
    </div>
  )
}

export function LoginRequired({ title, purpose, onLogin }: { title: string; purpose: string; onLogin: () => void }) {
  const { authError } = useAuth()
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={title} purpose={purpose} />
      {authError?.agent ? (
        <AgentRefusalNotice error={authError} />
      ) : (
        <EmptyState title="Anmeldung nötig" copy="Melde dich mit deinem Discord-Konto an, um diese Seite zu sehen.">
          <button onClick={onLogin} className="btn-amber">Mit Discord einloggen</button>
        </EmptyState>
      )}
    </div>
  )
}

export function LoadError({ what, plural = false, error, onRetry }: { what: string; plural?: boolean; error?: unknown; onRetry?: () => void }) {
  if (isAgentError(error)) {
    return <AgentRefusalNotice error={error} />
  }
  return (
    <div className="empty-state" role="alert">
      <p className="empty-state-copy">{what} {plural ? 'konnten' : 'konnte'} nicht geladen werden. Bitte später erneut versuchen.</p>
      {onRetry && <button className="btn-ghost mt-3" onClick={onRetry}>Erneut laden</button>}
    </div>
  )
}

export function CoachOnly() {
  const { authError } = useAuth()
  return (
    <div className="content-grid py-16">
      {authError?.agent ? (
        <AgentRefusalNotice error={authError} />
      ) : (
        <EmptyState
          title="Nur für Coaches"
          copy="Dieser Bereich ist Mitgliedern mit der Coach-Rolle vorbehalten. Wenn du Coach bist, melde dich mit deinem Discord-Account an."
        />
      )}
    </div>
  )
}
