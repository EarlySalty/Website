import { useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { coachingPlatform, type Appointment, type Goal, type MyRequest, type PlatformSession, type SessionNote } from '@/api/client'
import { useAuth } from '@/context/AuthContext'
import SessionStatusBadge from '@/components/SessionStatusBadge'
import { EmptyState, LoginRequired, PageIntro, PageSpinner, QueryNotice, SectionHead } from '@/components/ui'
import { agentErrorText } from '@/lib/apiError'
import { useAppQuery } from '@/lib/useAppQuery'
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

function TakeawayRow({ note, onDeleted }: { note: SessionNote; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const remove = useMutation({ mutationFn: () => coachingPlatform.deleteMyNote(note.id), onSuccess: onDeleted })
  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmtDate(note.created_at)}</span>
        {!confirming && <button type="button" className="btn-danger-ghost !px-2.5 !py-1 !text-xs" onClick={() => setConfirming(true)}>Notiz löschen</button>}
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{note.content}</p>
      {confirming && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border-dim)' }} role="group" aria-label="Löschen bestätigen">
          <p className="min-w-0 flex-1 basis-48 text-sm" style={{ color: 'var(--text-secondary)' }}>Die Notiz verschwindet für dich und deinen Coach. Das lässt sich nicht rückgängig machen.</p>
          <button type="button" className="btn-danger-ghost !px-2.5 !py-1 !text-xs" onClick={() => remove.mutate()} disabled={remove.isPending}>Ja, löschen</button>
          <button type="button" className="btn-ghost !px-2.5 !py-1 !text-xs" onClick={() => setConfirming(false)} disabled={remove.isPending}>Abbrechen</button>
        </div>
      )}
      {remove.isError && <p className="request-error mt-2" role="alert">{agentErrorText(remove.error, 'Die Notiz konnte nicht gelöscht werden. Bitte erneut versuchen.')}</p>}
    </li>
  )
}

interface TakeawayGroup {
  key: string
  label: string
  notes: SessionNote[]
}

function sessionLabel(session: PlatformSession): string {
  const when = session.started_at ?? session.created_at
  return `Coaching mit ${session.coach_display || 'deinem Coach'}${when ? ` vom ${fmtDate(when)}` : ''}`
}

function groupTakeaways(notes: SessionNote[], sessions: PlatformSession[]): TakeawayGroup[] {
  const groups: TakeawayGroup[] = sessions
    .filter((s): s is PlatformSession & { id: string } => !!s.id)
    .map((s) => ({ key: s.id, label: sessionLabel(s), notes: notes.filter((n) => n.session_id === s.id) }))
    .filter((g) => g.notes.length > 0)
  const known = new Set(groups.map((g) => g.key))
  const rest = notes.filter((n) => !n.session_id || !known.has(n.session_id))
  if (rest.length > 0) groups.push({ key: 'weitere', label: 'Weitere Coachings', notes: rest })
  return groups
}

function TakeawayGroupView({ group, onDeleted }: { group: TakeawayGroup; onDeleted: () => void }) {
  return (
    <li className="pt-3 first:pt-0">
      <h3 className="stat-label mb-2">{group.label}</h3>
      <ul className="space-y-2">{group.notes.map((n) => <TakeawayRow key={n.id} note={n} onDeleted={onDeleted} />)}</ul>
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
  const myCoaching = useAppQuery({ queryKey: ['my-coaching'], queryFn: () => coachingPlatform.me(), enabled: !!user })

  if (authLoading) return <PageSpinner />
  if (!user) return <LoginRequired title={TITLE} purpose={PURPOSE} onLogin={login} />
  if (myCoaching.isPending) return <PageSpinner />

  const data = myCoaching.data
  const notice = <QueryNotice queries={[myCoaching]} message="Dein Coaching konnte nicht geladen werden." />
  if (!data) return <div className="content-grid py-16">{notice}</div>

  const requests = data.requests ?? []
  const sessions = data.sessions ?? []
  const takeaways = (data.notes ?? []).filter((note) => note.visibility !== 'coach_only')
  const goals = data.goals ?? []
  const { upcoming, past } = sortAppointments(data.appointments ?? [])
  const empty = requests.length + sessions.length + takeaways.length + goals.length + upcoming.length + past.length === 0

  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={PURPOSE} />
      {notice}
      {empty ? (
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
          <Section label="Key Takeaways" count={takeaways.length} empty="Nach dem Coaching trägt dein Coach hier ein, was du mitnehmen sollst. Die Notizen bleiben, bis du sie löschst.">
            {groupTakeaways(takeaways, sessions).map((g) => <TakeawayGroupView key={g.key} group={g} onDeleted={() => myCoaching.refetch()} />)}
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
