import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { coachingPlatform, type CoachCoaching } from '@/api/client'
import { RequireCoach } from '@/components/coaching/Guards'
import { useAuth } from '@/context/AuthContext'
import SessionStatusBadge from '@/components/SessionStatusBadge'
import { EmptyState, LoadError, PageIntro, PageSpinner } from '@/components/ui'
import { fmtDate } from '@/lib/format'

const TITLE = 'Meine Coachings'
const PURPOSE = 'Hier findest du alle Coachings, die du übernommen hast, und öffnest jedes für Takeaways und Ziele.'
const OWNER_PURPOSE = 'Als Leitung siehst du hier die Coachings aller Coaches. Takeaways, Ziele und Termine trägst du nur mit eigenem Coach-Profil ein.'

function CoachingRow({ coaching }: { coaching: CoachCoaching }) {
  const started = coaching.started_at ?? coaching.created_at
  return (
    <li className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <div className="min-w-0 flex-1 basis-48">
        <Link to={`/coach/coachings/${encodeURIComponent(coaching.session_id)}`} className="text-sm font-bold text-white hover:underline">
          {coaching.player_display || 'Spieler'}
        </Link>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {started ? `Seit ${fmtDate(started)}` : 'Noch nicht begonnen'}
          {coaching.completed_at ? `, abgeschlossen am ${fmtDate(coaching.completed_at)}` : ''}
          {coaching.has_takeaways ? '. Takeaways eingetragen' : '. Noch keine Takeaways'}
        </p>
      </div>
      <SessionStatusBadge status={coaching.status} />
      {coaching.thread_url && <a href={coaching.thread_url} target="_blank" rel="noopener noreferrer" className="btn-ghost !px-3 !py-1.5 !text-xs">Thread</a>}
      <Link to={`/coach/coachings/${encodeURIComponent(coaching.session_id)}`} className="btn-amber !px-3 !py-1.5 !text-xs">Öffnen</Link>
    </li>
  )
}

function CoachCoachings() {
  const { isOwner } = useAuth()
  const [params, setParams] = useSearchParams()
  const player = params.get('spieler')
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['coach-coachings'], queryFn: () => coachingPlatform.coachCoachings() })
  const all = data ?? []
  const shown = player ? all.filter((c) => c.coachee_id === player) : all
  const playerName = player ? all.find((c) => c.coachee_id === player)?.player_display : null

  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={isOwner ? OWNER_PURPOSE : PURPOSE} />
      {player && (
        <p className="route-notice mb-4 flex flex-wrap items-center gap-3" role="status">
          <span>Gefiltert auf {playerName || 'einen Spieler'}.</span>
          <button className="underline" onClick={() => { const next = new URLSearchParams(params); next.delete('spieler'); setParams(next) }}>Alle zeigen</button>
        </p>
      )}
      {isLoading ? <PageSpinner /> : isError ? <LoadError what="Deine Coachings" plural onRetry={() => refetch()} /> : shown.length > 0 ? (
        <ul className="space-y-2">{shown.map((c) => <CoachingRow key={c.session_id} coaching={c} />)}</ul>
      ) : (
        <EmptyState
          title={player ? 'Kein Coaching mit diesem Spieler' : 'Noch keine Coachings'}
          copy={player ? 'Mit diesem Spieler hast du kein Coaching. Über „Alle zeigen“ siehst du deine anderen Coachings.' : 'Übernimmst du in Discord eine Anfrage, steht das Coaching hier.'}
        >
          {!player && <Link to="/coach/anfragen" className="btn-ghost">Offene Anfragen</Link>}
        </EmptyState>
      )}
    </div>
  )
}

export default function CoachCoachingsPage() {
  return <RequireCoach title={TITLE} purpose={PURPOSE}><CoachCoachings /></RequireCoach>
}
