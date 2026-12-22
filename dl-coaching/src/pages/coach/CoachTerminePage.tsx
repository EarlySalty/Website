import { coachingPlatform } from '@/api/client'
import { AppointmentPlanner, AppointmentRow } from '@/components/coaching/Appointments'
import { sortAppointments } from '@/lib/appointments'
import { NoProfileNote } from '@/components/coaching/Authoring'
import { useAuthoring } from '@/lib/authoring'
import { failedWithoutData } from '@/lib/queryView'
import { useAppQuery } from '@/lib/useAppQuery'
import { useFirstSettle } from '@/lib/useFirstSettle'
import { RequireCoach } from '@/components/coaching/Guards'
import { EmptyState, PageIntro, PageSpinner, QueryNotice, SectionHead } from '@/components/ui'

const TITLE = 'Termine'
const PURPOSE = 'Hier planst du Termine mit deinen Spielern und hältst fest, ob sie stattgefunden haben.'
const READ_PURPOSE = 'Hier stehen die Termine, die du als Coach geplant hast. Ohne eigenes Coach-Profil bleibt die Liste leer.'

function failureText(appointmentsFailed: boolean, coacheesFailed: boolean): string {
  if (!appointmentsFailed) return 'Deine Spieler konnten nicht geladen werden. Einen neuen Termin kannst du erst danach planen.'
  return coacheesFailed ? 'Deine Termine und deine Spieler konnten nicht geladen werden.' : 'Deine Termine konnten nicht geladen werden.'
}

function CoachTermine() {
  const appointments = useAppQuery({ queryKey: ['appointments'], queryFn: () => coachingPlatform.listAppointments('mine') })
  const coachees = useAppQuery({ queryKey: ['coaching-coachees'], queryFn: () => coachingPlatform.listCoachees() })
  const { summary, canAuthor } = useAuthoring()
  const ready = useFirstSettle(!appointments.isPending && !coachees.isPending && !summary.isPending)
  const planning = canAuthor !== false
  const notice = (
    <QueryNotice
      queries={planning ? [appointments, coachees] : [appointments]}
      silent={[summary, coachees]}
      message={failureText(failedWithoutData(appointments), planning && failedWithoutData(coachees))}
    />
  )
  const { upcoming, past } = sortAppointments(appointments.data?.appointments ?? [])
  if (!ready || (appointments.isPending && !coachees.data)) return <PageSpinner />
  if (failedWithoutData(appointments) && !coachees.data) return <div className="content-grid py-16">{notice}</div>
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={canAuthor === false ? READ_PURPOSE : PURPOSE} />
      {notice}
      {canAuthor === false && <NoProfileNote />}
      {canAuthor && coachees.data && <AppointmentPlanner coachees={coachees.data.coachees ?? []} />}
      {!failedWithoutData(appointments) && <section className="mb-10">
        <SectionHead label="Anstehende Termine" count={appointments.data ? upcoming.length : undefined} />
        {appointments.isPending ? <PageSpinner /> : upcoming.length > 0 ? (
          <div className="space-y-2">{upcoming.map((a) => <AppointmentRow key={a.id} appt={a} />)}</div>
        ) : (
          <EmptyState title="Nichts geplant" copy={canAuthor === false ? 'Für dein Konto gibt es keine eigenen Termine.' : canAuthor ? 'Plane oben einen Termin mit einem deiner Spieler. Er bekommt dazu eine DM in Discord, wenn er DMs vom Bot zulässt.' : 'Gerade ist kein Termin geplant.'} />
        )}
      </section>}
      {past.length > 0 && (
        <details className="disclosure">
          <summary>Vergangene Termine ({past.length})</summary>
          <div className="mt-3 space-y-2">{past.map((a) => <AppointmentRow key={a.id} appt={a} />)}</div>
        </details>
      )}
    </div>
  )
}

export default function CoachTerminePage() {
  return <RequireCoach title={TITLE} purpose={PURPOSE}><CoachTermine /></RequireCoach>
}
