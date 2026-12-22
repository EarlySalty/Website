import { Link } from 'react-router-dom'
import { coaching, type CoachProfile } from '@/api/client'
import { AgentRefusalNotice, Avatar, EmptyState } from '@/components/ui'
import { isAgentError } from '@/lib/apiError'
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

type StepIcon = 'request' | 'calendar' | 'growth'

function ProcessIcon({ name }: { name: StepIcon }) {
  if (name === 'request') {
    return (
      <svg className="process-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M8 4.75h8M7 8.75h10M7 12.75h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M6.5 3.75h11A1.75 1.75 0 0 1 19.25 5.5v13A1.75 1.75 0 0 1 17.5 20.25h-11a1.75 1.75 0 0 1-1.75-1.75v-13A1.75 1.75 0 0 1 6.5 3.75Z" stroke="currentColor" strokeWidth="1.7" />
        <path d="m14.75 16.25 1.45 1.45 3.05-3.45" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }

  if (name === 'calendar') {
    return (
      <svg className="process-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M7.75 3.75v3M16.25 3.75v3M5 9.25h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M6.5 5.25h11A1.75 1.75 0 0 1 19.25 7v10.5a1.75 1.75 0 0 1-1.75 1.75h-11a1.75 1.75 0 0 1-1.75-1.75V7A1.75 1.75 0 0 1 6.5 5.25Z" stroke="currentColor" strokeWidth="1.7" />
        <path d="M8.25 13.25h.01M12 13.25h.01M15.75 13.25h.01M8.25 16.25h.01M12 16.25h.01" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    )
  }

  return (
    <svg className="process-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 18.5h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M7 15.75 10.75 12l2.5 2.5L18 8.75" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.5 8.75H18v3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7.25 8.5a2.25 2.25 0 1 0 4.5 0 2.25 2.25 0 0 0-4.5 0Z" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

function ProcessStep({ nr, title, copy, icon }: { nr: string; title: string; copy: string; icon: StepIcon }) {
  return (
    <div className="process-step">
      <span className="process-icon">
        <ProcessIcon name={icon} />
      </span>
      <div>
        <span className="process-number">{nr}</span>
        <h3>{title}</h3>
        <p>{copy}</p>
      </div>
    </div>
  )
}

export default function CoachesPage() {
  const { data: coaches, isLoading, isError, error, refetch } = useAppQuery({
    queryKey: ['coaches'],
    queryFn: () => coaching.listCoaches(),
  })

  return (
    <div className="coaching-world pb-16">
      <CoachingHero />

      <div className="salon-process animate-in mb-12" style={{ animationDelay: '240ms' }}>
        <div className="salon-section-title">
          <span>So läuft’s</span>
          <i />
        </div>
        <div className="process-line">
          <ProcessStep nr="01" icon="request" title="Anfrage auf der Website" copy="Rang, Held, Erfahrung und Zeiten gehen als Karte an alle Coaches in Discord." />
          <ProcessStep nr="02" icon="calendar" title="Termin abstimmen" copy="Ein Coach meldet sich in deinem Coaching-Thread in Discord und stimmt den Termin mit dir ab." />
          <ProcessStep nr="03" icon="growth" title="Fortschritt behalten" copy="Key Takeaways, Ziele und Termine findest du danach unter „Mein Coaching“." />
        </div>
        <p className="mt-4"><Link to="/so-laeufts" className="world-button world-button--outline">So läuft’s im Detail</Link></p>
      </div>

      <div id="coaches" className="salon-section-title mb-5">
        <span>Deutschsprachige Coaches</span>
        {!isLoading && !isError && (
          <b>
            {String(coaches?.length ?? 0).padStart(2, '0')}
          </b>
        )}
        <i />
      </div>

      {isLoading ? (
        <p className="empty-state empty-state-copy" role="status">Coaches werden geladen.</p>
      ) : isError ? (
        isAgentError(error) ? (
          <AgentRefusalNotice error={error} />
        ) : (
          <div className="empty-state" role="status"><p className="empty-state-copy">Die Coachliste ist gerade nicht erreichbar. Deine Anfrage kannst du trotzdem stellen.</p><button className="btn-ghost mt-3" onClick={() => refetch()}>Erneut laden</button></div>
        )
      ) : coaches && coaches.length > 0 ? (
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
  )
}
