import { coachingPlatform } from '@/api/client'
import { AppointmentPlanner, AppointmentRow } from '@/components/coaching/Appointments'
import { sortAppointments } from '@/lib/appointments'
import { NoProfileNote } from '@/components/coaching/Authoring'
import { useCanAuthor } from '@/lib/authoring'
import { useAppQuery } from '@/lib/useAppQuery'
import { RequireCoach } from '@/components/coaching/Guards'
import { EmptyState, LoadError, PageIntro, PageSpinner, SectionHead } from '@/components/ui'

const TITLE = 'Termine'
const PURPOSE = 'Hier planst du Termine mit deinen Spielern und hältst fest, ob sie stattgefunden haben.'
const READ_PURPOSE = 'Hier stehen die Termine, die du als Coach geplant hast. Ohne eigenes Coach-Profil bleibt die Liste leer.'

function CoachTermine() {
  const appointments = useAppQuery({ queryKey: ['appointments'], queryFn: () => coachingPlatform.listAppointments('mine') })
  const coachees = useAppQuery({ queryKey: ['coaching-coachees'], queryFn: () => coachingPlatform.listCoachees() })
  const canAuthor = useCanAuthor()
  const { upcoming, past } = sortAppointments(appointments.data?.appointments ?? [])
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={canAuthor === false ? READ_PURPOSE : PURPOSE} />
      {canAuthor === false && <NoProfileNote />}
      {canAuthor && <AppointmentPlanner coachees={coachees.data?.coachees ?? []} />}
      <section className="mb-10">
        <SectionHead label="Anstehende Termine" count={appointments.isLoading || appointments.isError ? undefined : upcoming.length} />
        {appointments.isLoading ? <PageSpinner /> : appointments.isError ? <LoadError what="Deine Termine" plural error={appointments.error} onRetry={() => appointments.refetch()} /> : upcoming.length > 0 ? (
          <div className="space-y-2">{upcoming.map((a) => <AppointmentRow key={a.id} appt={a} />)}</div>
        ) : (
          <EmptyState title="Nichts geplant" copy={canAuthor === false ? 'Für dein Konto gibt es keine eigenen Termine.' : canAuthor ? 'Plane oben einen Termin mit einem deiner Spieler. Er bekommt dazu eine DM in Discord, wenn er DMs vom Bot zulässt.' : 'Gerade ist kein Termin geplant.'} />
        )}
      </section>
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
