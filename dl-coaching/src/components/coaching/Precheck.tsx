import { useState } from 'react'
import { coachingPlatform } from '@/api/client'
import { AGENT_END_URL, isAgentError } from '@/lib/apiError'
import { useAppQuery } from '@/lib/useAppQuery'
import { fmtDate } from '@/lib/format'
import { MATCH_RESULT, label } from '@/lib/labels'
import { minutes, percent } from '@/lib/numbers'

function PrecheckBody({ botRequestId }: { botRequestId: number }) {
  const { data, isLoading, isError, error, refetch } = useAppQuery({
    queryKey: ['precheck', botRequestId],
    queryFn: () => coachingPlatform.precheck(botRequestId),
    retry: false,
  })
  if (isLoading) return <div className="flex justify-center py-4"><div className="spinner h-6 w-6" /></div>
  if (isError) {
    if (isAgentError(error)) {
      return (
        <p className="text-sm" role="alert" style={{ color: 'var(--text-secondary)' }}>
          {error.message}{' '}
          <a href={AGENT_END_URL} className="underline" style={{ color: 'var(--amber)' }}>Agenten-Sitzung beenden</a>
        </p>
      )
    }
    return (
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        Der Pre-Check konnte nicht geladen werden. <button className="underline" onClick={() => refetch()}>Erneut versuchen</button>
      </p>
    )
  }
  if (!data?.available || !data.summary) return <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Gerade sind keine Matchdaten verfügbar.</p>
  const summary = data.summary
  const matches = data.matches ?? []
  return (
    <div className="space-y-3">
      <dl className="info-grid">
        <div><dt className="info-label">Matches</dt><dd className="info-value">{summary.matches}</dd></div>
        <div><dt className="info-label">Siegquote</dt><dd className="info-value">{percent(summary.win_rate)}</dd></div>
        <div><dt className="info-label">KDA im Schnitt</dt><dd className="info-value">{summary.avg_kda}</dd></div>
        <div><dt className="info-label">Meistgespielt</dt><dd className="info-value">{(summary.top_heroes ?? []).join(', ') || 'Keine Daten'}</dd></div>
      </dl>
      {matches.length > 0 && (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead><tr><th>Held</th><th>Ergebnis</th><th>KDA</th><th className="num">Dauer</th><th>Gespielt</th></tr></thead>
            <tbody>
              {matches.map((m, i) => (
                <tr key={`${m.played_at}-${i}`}>
                  <td>{m.hero}</td>
                  <td>{label(MATCH_RESULT, m.result)}</td>
                  <td>{m.kda}</td>
                  <td className="num">{minutes(m.duration_s)}</td>
                  <td>{fmtDate(m.played_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function Precheck({ botRequestId, steamLinked }: { botRequestId: number | null; steamLinked: boolean }) {
  const [open, setOpen] = useState(false)
  if (botRequestId === null) return <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Kein Pre-Check, solange die Anfrage noch nicht in Discord angekommen ist.</p>
  if (!steamLinked) return <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Kein Pre-Check, weil der Spieler Steam nicht verknüpft hat.</p>
  return (
    <details className="disclosure" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Pre-Check anzeigen</summary>
      <div className="mt-3">{open && <PrecheckBody botRequestId={botRequestId} />}</div>
    </details>
  )
}
