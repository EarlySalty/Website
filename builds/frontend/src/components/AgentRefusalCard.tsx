import { useContext } from 'react'
import { AGENT_END_URL, type ApiError, agentRefusalGuidance } from '@/api/refusal'
import { ShellRefusalContext } from '@/context/ShellRefusalContext'

export function AgentRefusalCard({ error }: { error: ApiError }) {
  const shownByShell = useContext(ShellRefusalContext)
  if (shownByShell) return null

  return (
    <div className="content-grid py-12">
      <div
        role="alert"
        style={{
          maxWidth: '34rem',
          margin: '0 auto',
          background: 'rgba(22, 22, 22, 0.94)',
          border: '1px solid rgba(201, 168, 106, 0.42)',
          borderRadius: '14px',
          padding: '2rem 1.75rem',
          textAlign: 'center',
          color: '#f2eee6',
        }}
      >
        <p style={{ margin: 0, fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: '#c8a86b' }}>
          Agenten-Sitzung
        </p>
        <p style={{ margin: '0.75rem 0 0', fontSize: '1.05rem', fontWeight: 600, color: '#f2eee6' }}>
          {error.message}
        </p>
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.92rem', color: '#b5aea2' }}>
          {agentRefusalGuidance(error.status)}
        </p>
        <div style={{ marginTop: '1.25rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0.75rem' }}>
          <a
            href={AGENT_END_URL}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: '42px',
              padding: '0.6rem 1.2rem',
              borderRadius: '9px',
              background: '#c8a86b',
              color: '#0b0b0b',
              fontSize: '0.9rem',
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            Agenten-Sitzung beenden
          </a>
          {error.status !== 401 && (
            <a
              href="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: '42px',
                padding: '0.6rem 1.2rem',
                borderRadius: '9px',
                border: '1px solid rgba(201, 168, 106, 0.42)',
                color: '#f2eee6',
                fontSize: '0.9rem',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              Zur Startseite
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
