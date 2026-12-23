import { Link } from 'react-router-dom'
import { coachingPlatform, type CoachOnboarding, type CoachSummary } from '@/api/client'
import { NoProfileNote } from '@/components/coaching/Authoring'
import { RequireCoach } from '@/components/coaching/Guards'
import { isNotFound } from '@/lib/apiError'
import { useAuthoring } from '@/lib/authoring'
import { useAppQuery } from '@/lib/useAppQuery'
import { useFirstSettle } from '@/lib/useFirstSettle'
import { PageIntro, PageSpinner, QueryNotice, SectionHead } from '@/components/ui'

const TITLE = 'Coach-Übersicht'
const PURPOSE = 'Hier siehst du deine eigenen Zahlen und was in deinem Coach-Profil noch fehlt.'
const READ_PURPOSE = 'Hier sieht jeder Coach seine Zahlen der letzten 30 Tage und was in seinem Coach-Profil noch fehlt.'

const TILES: [keyof CoachSummary, string][] = [
  ['active_coachings', 'Laufende Coachings'],
  ['suggestions', 'Vorschläge'],
  ['claimed', 'Übernommen'],
  ['no_time', 'Keine Zeit'],
  ['no_reaction', 'Ohne Reaktion'],
  ['assignments', 'Zuweisungen'],
  ['releases', 'Freigegeben'],
  ['completions', 'Abgeschlossen'],
  ['completions_with_takeaways', 'Mit Takeaways'],
]

const CHECKS: [keyof CoachOnboarding, string][] = [
  ['heroes_set', 'Main Heroes oder Wunsch-Helden eingetragen'],
  ['ranks_set', 'Rangbereich eingetragen'],
  ['experience_set', 'Erfahrung als Coach eingetragen'],
  ['times_set', 'Zeiten eingetragen'],
]

function SummaryTiles({ summary }: { summary: CoachSummary }) {
  return (
    <div className="stat-tiles">
      {TILES.map(([key, label]) => (
        <div key={key} className="stat-tile">
          <p className="stat-tile-value">{Number(summary[key] ?? 0)}</p>
          <p className="stat-tile-label">{label}</p>
        </div>
      ))}
    </div>
  )
}

function Onboarding({ onboarding }: { onboarding: CoachOnboarding | undefined }) {
  if (!onboarding) return null
  return (
    <section className="card mb-10 p-5">
      <h2 className="font-display text-lg font-bold text-white">{onboarding.profile_complete ? 'Dein Profil ist vollständig' : 'Dein Profil ist noch nicht vollständig'}</h2>
      <ul className="checklist mt-3">
        {CHECKS.map(([key, label]) => (
          <li key={key}>
            <span className={`check-mark${onboarding[key] ? ' is-done' : ''}`} aria-hidden="true">{onboarding[key] ? '✓' : ''}</span>
            <span>{label}</span>
            <span className="sr-only">{onboarding[key] ? 'erledigt' : 'offen'}</span>
          </li>
        ))}
      </ul>
      {!onboarding.profile_complete && <Link to="/coach/profil" className="btn-amber mt-4 !text-xs">Profil ergänzen</Link>}
    </section>
  )
}

function CoachHome() {
  const { summary, canAuthor } = useAuthoring()
  const me = useAppQuery({ queryKey: ['coach-me'], queryFn: () => coachingPlatform.coachMe(), retry: false })
  const ready = useFirstSettle(!summary.isPending && !me.isPending)
  if (!ready || summary.isPending) return <PageSpinner />
  if (!summary.data) return (
    <div className="content-grid py-16">
      <QueryNotice queries={[summary]} silent={[me]} message="Deine Übersicht konnte nicht geladen werden." />
    </div>
  )
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={canAuthor === false ? READ_PURPOSE : PURPOSE} />
      <QueryNotice queries={isNotFound(me.error) ? [] : [me]} silent={[summary]} message="Der Stand deines Coach-Profils konnte nicht geladen werden." />
      {canAuthor === false ? <NoProfileNote /> : (
        <>
          {summary.data.on_vacation && <p className="route-notice mb-6" role="status">Du bist gerade im Urlaub und bekommst keine Vorschläge.</p>}
          <Onboarding onboarding={me.data?.onboarding} />
          <SectionHead label="Deine Zahlen der letzten 30 Tage" />
          <SummaryTiles summary={summary.data} />
        </>
      )}
      <p className="mt-6 flex flex-wrap gap-3">
        <Link to="/coach/anfragen" className="btn-ghost !text-xs">Offene Anfragen</Link>
        <Link to="/coach/coachings" className="btn-ghost !text-xs">Meine Coachings</Link>
        <Link to="/coach/hilfe" className="btn-ghost !text-xs">Coach-Hilfe</Link>
      </p>
    </div>
  )
}

export default function CoachHomePage() {
  return <RequireCoach title={TITLE} purpose={PURPOSE}><CoachHome /></RequireCoach>
}
