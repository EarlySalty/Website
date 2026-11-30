import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { coachingPlatform, type Appointment, type Goal, type MyRequest, type PlatformSession, type SessionNote } from '@/api/client'
import { useAuth } from '@/context/AuthContext'
import SessionStatusBadge from '@/components/SessionStatusBadge'
import { EmptyState, LoadError, LoginRequired, PageIntro, PageSpinner, SectionHead } from '@/components/ui'
import { GOAL_STATUS } from '@/lib/goals'
import { sortAppointments } from '@/lib/appointments'
import { fmtDate, fmtDateTime } from '@/lib/format'

const TITLE = 'Mein Coaching'
const PURPOSE = 'Hier siehst du deine Anfragen, deine Coachings, die Key Takeaways deines Coaches, deine Ziele und deine Termine.'

function RequestRow({ request }: { request: MyRequest }) {
  return (
    <li className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm font-bold text-white">Anfrage vom {fmtDate(request.created_at)}</p>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {[request.hero, request.rank].filter(Boolean).join(', ')}
          {request.coach_display ? `${request.hero || request.rank ? '. ' : ''}Coach: ${request.coach_display}` : ''}
        </p>
      </div>
      <SessionStatusBadge status={request.status} kind="request" />
      {request.thread_url && <a href={request.thread_url} target="_blank" rel="noopener noreferrer" className="btn-ghost !px-3 !py-1.5 !text-xs">Zum Thread</a>}
    </li>
  )
}

function SessionRow({ session }: { session: PlatformSession }) {
  return (
    <li className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm font-bold text-white">Coaching mit {session.coach_display || 'deinem Coach'}</p>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {session.started_at ? `Begonnen am ${fmtDate(session.started_at)}` : 'Noch nicht begonnen'}
          {session.completed_at ? `, abgeschlossen am ${fmtDate(session.completed_at)}` : ''}
        </p>
      </div>
      <SessionStatusBadge status={session.status} />
    </li>
  )
}

function TakeawayRow({ note }: { note: SessionNote }) {
  return (
    <li className="card p-4">
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmtDate(note.created_at)}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{note.content}</p>
    </li>
  )
}

function GoalView({ goal }: { goal: Goal }) {
  const status = GOAL_STATUS[goal.status] ?? GOAL_STATUS.open
  const milestones = goal.milestones ?? []
  const reached = milestones.filter((m) => m.achieved).length
  return (
    <li className="card p-5">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-display text-[15px] font-bold text-white">{goal.title}</h3>
        <span className="rounded-sm px-2 py-0.5 text-[11px] font-bold uppercase" style={{ color: status.color, background: status.bg }}>{status.label}</span>
      </div>
      {goal.description && <p className="mt-1.5 text-sm" style={{ color: 'var(--text-secondary)' }}>{goal.description}</p>}
      {milestones.length > 0 && (
        <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border-dim)' }}>
          <p className="stat-label mb-2">Meilensteine: {reached} von {milestones.length} erreicht</p>
          <ul className="checklist">
            {milestones.map((m) => (
              <li key={m.id}>
                <span className={`check-mark${m.achieved ? ' is-done' : ''}`} aria-hidden="true">{m.achieved ? '✓' : ''}</span>
                <span>{m.title}</span>
                <span className="sr-only">{m.achieved ? 'erreicht' : 'offen'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  )
}

function AppointmentView({ appt }: { appt: Appointment }) {
  return (
    <li className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm font-bold text-white">{fmtDateTime(appt.scheduled_at)}</p>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {appt.duration_minutes} Min.{appt.coach_display ? ` mit ${appt.coach_display}` : ''}{appt.title ? `. ${appt.title}` : ''}
        </p>
      </div>
      <SessionStatusBadge status={appt.status} kind="appointment" />
    </li>
  )
}

function Section({ label, count, empty, children }: { label: string; count: number; empty: string; children: ReactNode }) {
  return (
    <section className="mb-10">
      <SectionHead label={label} count={count} />
      {count > 0 ? <ul className="space-y-2">{children}</ul> : <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{empty}</p>}
    </section>
  )
}

export default function MyCoachingPage() {
  const { user, login, isLoading: authLoading } = useAuth()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['my-coaching'], queryFn: () => coachingPlatform.me(), enabled: !!user })

  if (authLoading) return <PageSpinner />
  if (!user) return <LoginRequired title={TITLE} purpose={PURPOSE} onLogin={login} />
  if (isLoading) return <PageSpinner />

  const requests = data?.requests ?? []
  const sessions = data?.sessions ?? []
  const takeaways = (data?.notes ?? []).filter((note) => note.visibility !== 'coach_only')
  const goals = data?.goals ?? []
  const { upcoming, past } = sortAppointments(data?.appointments ?? [])
  const empty = !isError && requests.length + sessions.length + takeaways.length + goals.length + upcoming.length + past.length === 0

  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={PURPOSE} />
      {isError ? <LoadError what="Dein Coaching" onRetry={() => refetch()} /> : empty ? (
        <EmptyState title="Noch nichts da" copy="Sobald du eine Anfrage stellst, siehst du hier ihren Stand und später dein Coaching.">
          <Link to="/anfrage" className="btn-amber">Coaching anfragen</Link>
        </EmptyState>
      ) : (
        <>
          <Section label="Meine Anfragen" count={requests.length} empty="Du hast noch keine Anfrage gestellt.">
            {requests.map((r) => <RequestRow key={r.id} request={r} />)}
          </Section>
          <Section label="Meine Coachings" count={sessions.length} empty="Sobald ein Coach deine Anfrage übernommen hat, steht dein Coaching hier.">
            {sessions.map((s, i) => <SessionRow key={s.id ?? i} session={s} />)}
          </Section>
          <Section label="Key Takeaways" count={takeaways.length} empty="Nach dem Coaching trägt dein Coach hier ein, was du mitnehmen sollst.">
            {takeaways.map((n) => <TakeawayRow key={n.id} note={n} />)}
          </Section>
          <Section label="Meine Ziele" count={goals.length} empty="Ziele legt dein Coach gemeinsam mit dir an.">
            {goals.map((g) => <GoalView key={g.id} goal={g} />)}
          </Section>
          <Section label="Termine" count={upcoming.length + past.length} empty="Es ist noch kein Termin eingetragen.">
            {[...upcoming, ...past].map((a) => <AppointmentView key={a.id} appt={a} />)}
          </Section>
        </>
      )}
    </div>
  )
}
