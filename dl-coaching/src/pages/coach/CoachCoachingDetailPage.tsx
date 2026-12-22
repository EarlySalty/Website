import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { coachingPlatform, type CoachCoachingDetail, type CoachProtocol } from '@/api/client'
import { isNotFound } from '@/lib/apiError'
import { useAuthoring } from '@/lib/authoring'
import { useAppQuery } from '@/lib/useAppQuery'
import { useFirstSettle } from '@/lib/useFirstSettle'
import { RequireCoach } from '@/components/coaching/Guards'
import GoalsEditor from '@/components/coaching/GoalsEditor'
import Precheck from '@/components/coaching/Precheck'
import Takeaways from '@/components/coaching/Takeaways'
import SessionStatusBadge from '@/components/SessionStatusBadge'
import { EmptyState, PageIntro, PageSpinner, QueryNotice, SectionHead } from '@/components/ui'
import { fmtDate } from '@/lib/format'
import { PLAYER_EXPERIENCE, TIMES, label, labelList } from '@/lib/labels'

const TITLE = 'Coaching'
const PURPOSE = 'Hier trägst du für dieses Coaching Key Takeaways, Ziele und Meilensteine ein.'
const READ_PURPOSE = 'Hier siehst du Key Takeaways, Ziele und Meilensteine dieses Coachings.'

function RequestFacts({ detail }: { detail: CoachCoachingDetail }) {
  const request = detail.request
  const rows: [string, string | null | undefined][] = [
    ['Rang', request?.rank ?? detail.player.rank],
    ['Held', request?.hero],
    ['Spielerfahrung', request?.experience_key ? label(PLAYER_EXPERIENCE, request.experience_key) : null],
    ['Zeiten', labelList(TIMES, request?.time_keys).join(', ') || null],
    ['Begonnen', detail.session.started_at ? fmtDate(detail.session.started_at) : null],
  ]
  return (
    <section className="card mb-10 p-5">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <SessionStatusBadge status={detail.session.status} />
        {detail.thread_url && <a href={detail.thread_url} target="_blank" rel="noopener noreferrer" className="btn-ghost !px-3 !py-1.5 !text-xs">Coaching-Thread in Discord</a>}
      </div>
      <dl className="info-grid">
        {rows.filter(([, value]) => value).map(([term, value]) => (
          <div key={term}><dt className="info-label">{term}</dt><dd className="info-value">{value}</dd></div>
        ))}
      </dl>
      {request?.current_problems && <p className="mt-3 text-sm" style={{ color: 'var(--text-secondary)' }}><b className="text-white">Thema: </b>{request.current_problems}</p>}
      {request && <div className="mt-4"><Precheck botRequestId={request.bot_request_id} steamLinked={request.steam_linked} /></div>}
    </section>
  )
}

function EarlierProtocols({ focus, protocols }: { focus: string | null; protocols: CoachProtocol[] }) {
  return (
    <section className="mt-10">
      <SectionHead label="Frühere Protokolle" count={protocols.length} />
      <p className="mb-4 text-sm" style={{ color: 'var(--text-secondary)' }}>Nur zum Nachlesen. Diese internen Notizen sieht der Spieler nicht.</p>
      {focus && <p className="card mb-4 p-4 text-sm" style={{ color: 'var(--text-secondary)' }}><b className="text-white">Aktueller Fokus: </b>{focus}</p>}
      {protocols.length > 0 ? (
        <ul className="space-y-2">
          {protocols.map((note) => (
            <li key={note.id} className="card p-4">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{[note.created_at ? fmtDate(note.created_at) : null, note.coach_display].filter(Boolean).join(' · ')}</span>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{note.content}</p>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Keine internen Protokolle" copy="Zu diesem Spieler gibt es keine internen Notizen aus früheren Sessions." />
      )}
    </section>
  )
}

function CoachCoachingDetailView() {
  const { sessionId = '' } = useParams()
  const qc = useQueryClient()
  const { summary, canAuthor } = useAuthoring()
  const key = ['coach-coaching', sessionId]
  const detailQuery = useAppQuery({ queryKey: key, queryFn: () => coachingPlatform.coachCoaching(sessionId), retry: false })
  const ready = useFirstSettle(!detailQuery.isPending && !summary.isPending, sessionId)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['coach-coachings'] })
  }

  const data = detailQuery.data
  const notice = <QueryNotice queries={[detailQuery]} silent={[summary]} message="Das Coaching konnte nicht geladen werden." />
  if (!ready || detailQuery.isPending) return <PageSpinner />
  if (!data && isNotFound(detailQuery.error)) return (
    <div className="content-grid py-16">
      <EmptyState title="Coaching nicht gefunden" copy="Dieses Coaching gibt es nicht oder es gehört zu einem anderen Coach.">
        <Link to="/coach/coachings" className="btn-ghost">Zu meinen Coachings</Link>
      </EmptyState>
    </div>
  )
  if (!data) return <div className="content-grid py-16">{notice}</div>

  const coacheeId = data.player.coachee_id
  const profileMissing = data.player.profile_missing === true
  const canCreate = profileMissing ? undefined : canAuthor
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <Link to="/coach/coachings" className="mb-6 inline-block text-xs uppercase tracking-[0.16em]" style={{ color: 'var(--text-muted)' }}>Meine Coachings</Link>
      <PageIntro title={`${TITLE} mit ${data.player.display_name || 'Spieler'}`} purpose={canAuthor === false || profileMissing ? READ_PURPOSE : PURPOSE} />
      {notice}
      <RequestFacts detail={data} />
      {coacheeId || profileMissing ? (
        <>
          {profileMissing && <p className="card mb-10 p-4 text-sm" style={{ color: 'var(--text-secondary)' }}>Für diesen Spieler ist noch kein Profil gespeichert. Es entsteht, sobald ein Coach dieses Coaching öffnet. Bis dahin kannst du hier nichts Neues eintragen.</p>}
          <section className="mb-10">
            <SectionHead label="Key Takeaways" count={(data.takeaways ?? []).length} />
            <Takeaways coacheeId={coacheeId ?? ''} sessionId={sessionId} notes={data.takeaways ?? []} canCreate={canCreate} onChange={refresh} />
          </section>
          <section>
            <SectionHead label="Ziele" count={(data.goals ?? []).length} />
            <GoalsEditor coacheeId={coacheeId ?? ''} sessionId={sessionId} goals={data.goals ?? []} canCreate={canCreate} onChange={refresh} />
          </section>
          <EarlierProtocols focus={data.player.current_focus} protocols={data.protocols ?? []} />
        </>
      ) : (
        <EmptyState title="Kein Spieler zugeordnet" copy={canAuthor === false ? 'Zu diesem Coaching ist kein Discord-Konto hinterlegt.' : 'Zu diesem Coaching ist kein Discord-Konto hinterlegt. Takeaways und Ziele kannst du erst eintragen, wenn der Spieler zugeordnet ist.'} />
      )}
    </div>
  )
}

export default function CoachCoachingDetailPage() {
  return <RequireCoach title={TITLE} purpose={PURPOSE}><CoachCoachingDetailView /></RequireCoach>
}
