import { Link } from 'react-router-dom'
import { coaching, type CoachProfile } from '@/api/client'
import { Avatar, EmptyState, QueryNotice } from '@/components/ui'
import { useAppQuery } from '@/lib/useAppQuery'
import CoachFacts from '@/components/coaching/CoachFacts'
import { CoachingHero } from '@/components/CoachingPublic'

function RatingBar({ rating, max = 10 }: { rating: number; max?: number }) {
  const filled = Math.round(rating)
  return (
    <div className="flex items-center gap-2">
      <div className="rating-bar flex-1" style={{ maxWidth: 90 }}>
        {Array.from({ length: max }).map((_, i) => (
          <div key={i} className={`rating-segment${i < filled ? ' on' : ''}`} />
        ))}
      </div>
      <span className="font-mono-data text-xs font-semibold" style={{ color: 'var(--amber)' }}>
        {rating.toFixed(1)}
      </span>
    </div>
  )
}

function CoachCard({ coach, index }: { coach: CoachProfile; index: number }) {
  const hasReviews = coach.total_reviews > 0
  return (
    <Link
      to={`/coaches/${coach.id}`}
      className="coach-row animate-in group"
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <span className="coach-row-index">
        {String(index + 1).padStart(2, '0')}
      </span>

      <div className="coach-row-portrait">
        <Avatar url={coach.avatar_url} name={coach.display_name} size={82} />
      </div>

      <div className="coach-row-main">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="font-display text-2xl font-extrabold uppercase leading-none text-white">
            {coach.display_name}
          </h3>
          <p className="font-mono-data text-[11px]" style={{ color: 'var(--text-muted)' }}>
            @{coach.discord_username}
          </p>
        </div>

        {coach.bio ? (
          <p className="mt-3 max-w-3xl text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {coach.bio}
          </p>
        ) : (
          <p className="mt-3 max-w-3xl text-sm italic leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Stellt sich demnächst vor. Eine Anfrage ist trotzdem jederzeit möglich.
          </p>
        )}

        <div className="mt-4"><CoachFacts coach={coach} /></div>

        {coach.specialties && coach.specialties.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {coach.specialties.slice(0, 6).map((s: string) => (
              <span key={s} className="chip">{s}</span>
            ))}
          </div>
        )}
      </div>

      <div className="coach-row-side">
        {hasReviews ? (
          <div className="w-full">
            <RatingBar rating={coach.avg_rating} />
            <p className="stat-label mt-1 text-right">{coach.total_reviews} Bewertungen</p>
          </div>
        ) : (
          <p className="stat-label text-right">Noch keine Bewertungen</p>
        )}
        <span className="coach-row-link">Profil öffnen</span>
      </div>
    </Link>
  )
}

const PROCESS_STEPS = [
  { title: 'Anfrage auf der Website', copy: 'Rang, Held, Erfahrung und Zeiten gehen als Karte an alle Coaches in Discord.' },
  { title: 'Termin abstimmen', copy: 'Ein Coach meldet sich in deinem Coaching-Thread in Discord und stimmt den Termin mit dir ab.' },
  { title: 'Fortschritt behalten', copy: 'Key Takeaways, Ziele und Termine findest du danach unter „Mein Coaching“.' },
]

export default function CoachesPage() {
  const coachesQuery = useAppQuery({
    queryKey: ['coaches'],
    queryFn: () => coaching.listCoaches(),
  })
  const { data: coaches, isPending } = coachesQuery

  return (
    <div className="coaching-world pb-16">
      <CoachingHero />

      <div className="salon-process animate-in mb-12" style={{ animationDelay: '240ms' }}>
        <div className="salon-section-title">
          <span>So läuft’s</span>
          <i />
        </div>
        <ol className="process-list">
          {PROCESS_STEPS.map((step) => (
            <li key={step.title}><strong>{step.title}</strong>{step.copy}</li>
          ))}
        </ol>
        <p className="mt-4"><Link to="/so-laeufts" className="world-button world-button--outline">So läuft’s im Detail</Link></p>
      </div>

      <div id="coaches" className="coach-directory">
        <div className="world-status">
          <QueryNotice queries={[coachesQuery]} message="Die Coachliste ist gerade nicht erreichbar. Deine Anfrage kannst du trotzdem stellen." />
        </div>

        {(isPending || coaches) && (
          <div className="salon-section-title mb-5">
            <span>Deutschsprachige Coaches</span>
            {coaches && <b>{String(coaches.length).padStart(2, '0')}</b>}
            <i />
          </div>
        )}

        {isPending ? (
          <p className="empty-state empty-state-copy" role="status">Coaches werden geladen.</p>
        ) : !coaches ? null : coaches.length > 0 ? (
          <div className="coach-list">
            {coaches.map((coach, i) => (
              <CoachCard key={coach.id} coach={coach} index={i} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="Noch keine Coaches sichtbar"
            copy="Du kannst dein Lernziel trotzdem in einer Coaching-Anfrage nennen oder auf Discord nachfragen."
          />
        )}
      </div>
    </div>
  )
}
