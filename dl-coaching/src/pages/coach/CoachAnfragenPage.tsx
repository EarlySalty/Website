import { coachingPlatform, type OpenRequest } from '@/api/client'
import { RequireCoach } from '@/components/coaching/Guards'
import Precheck from '@/components/coaching/Precheck'
import { EmptyState, PageIntro, PageSpinner, QueryNotice } from '@/components/ui'
import { fmtDateTime } from '@/lib/format'
import { useAppQuery } from '@/lib/useAppQuery'
import { useScrollToHash } from '@/lib/useScrollToHash'
import { PLAYER_EXPERIENCE, TIMES, label, labelList } from '@/lib/labels'

const TITLE = 'Offene Anfragen'
const PURPOSE = 'Hier liest du alle offenen Anfragen nach, übernommen wird eine Anfrage nur in Discord.'

function RequestCard({ request, highlighted }: { request: OpenRequest; highlighted: boolean }) {
  const rows: [string, string | null][] = [
    ['Rang', request.rank],
    ['Held', request.hero],
    ['Spielerfahrung', request.experience_key ? label(PLAYER_EXPERIENCE, request.experience_key) : null],
    ['Zeiten', labelList(TIMES, request.time_keys).join(', ') || null],
    ['Wunschcoach', request.wish_coach_display],
    ['Keine Zeit', (request.no_time ?? []).join(', ') || null],
  ]
  return (
    <li id={request.bot_request_id === null ? undefined : `anfrage-${request.bot_request_id}`} tabIndex={-1} className="card p-5" style={highlighted ? { borderColor: 'var(--amber-border)' } : undefined}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold text-white">Anfrage vom {fmtDateTime(request.created_at)}</h2>
        {request.card_url
          ? <a href={request.card_url} target="_blank" rel="noopener noreferrer" className="btn-ghost !px-3 !py-1.5 !text-xs">Karte in Discord öffnen</a>
          : <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Kein Link zur Karte vorhanden</span>}
      </div>
      <dl className="info-grid">
        {rows.filter(([, value]) => value).map(([term, value]) => (
          <div key={term}><dt className="info-label">{term}</dt><dd className="info-value">{value}</dd></div>
        ))}
      </dl>
      {request.current_problems && <p className="mt-3 text-sm" style={{ color: 'var(--text-secondary)' }}><b className="text-white">Thema: </b>{request.current_problems}</p>}
      <div className="mt-4"><Precheck botRequestId={request.bot_request_id} steamLinked={request.steam_linked} /></div>
    </li>
  )
}

function CoachAnfragen() {
  const requestsQuery = useAppQuery({ queryKey: ['coach-anfragen'], queryFn: () => coachingPlatform.openRequests() })
  const requests = requestsQuery.data
  const anchor = useScrollToHash(!!requests && requests.length > 0)
  const notice = <QueryNotice queries={[requestsQuery]} message="Die offenen Anfragen konnten nicht geladen werden." />
  if (requestsQuery.isPending) return <PageSpinner />
  if (!requests) return <div className="content-grid py-16">{notice}</div>
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={PURPOSE} />
      {notice}
      {requests.length > 0 ? (
        <ul className="space-y-3">
          {requests.map((r, i) => <RequestCard key={r.bot_request_id ?? `ohne-id-${i}`} request={r} highlighted={r.bot_request_id !== null && anchor === `anfrage-${r.bot_request_id}`} />)}
        </ul>
      ) : (
        <EmptyState title="Keine offenen Anfragen" copy="Gerade wartet niemand auf einen Coach. Neue Anfragen kommen als Karte in Discord und stehen dann auch hier." />
      )}
    </div>
  )
}

export default function CoachAnfragenPage() {
  return <RequireCoach title={TITLE} purpose={PURPOSE}><CoachAnfragen /></RequireCoach>
}
