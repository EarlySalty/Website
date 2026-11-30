import type { CoachProfile } from '@/api/client'
import { COACH_EXPERIENCE, TIMES, label, labelList } from '@/lib/labels'
import { rankRange } from '@/lib/coachProfile'

function completedCount(coach: CoachProfile): number {
  return coach.completed_sessions ?? coach.total_sessions ?? 0
}

export default function CoachFacts({ coach }: { coach: CoachProfile }) {
  const mains = coach.main_heroes ?? []
  const wanted = coach.wanted_heroes ?? []
  const ranks = rankRange(coach.rank_min, coach.rank_max)
  const times = labelList(TIMES, coach.time_keys)
  const rows: [string, string | null][] = [
    ['Main Heroes', mains.length ? mains.join(', ') : null],
    ['Wunsch-Helden', wanted.length ? wanted.join(', ') : null],
    ['Rangbereich', ranks],
    ['Erfahrung', coach.coach_experience ? label(COACH_EXPERIENCE, coach.coach_experience) : null],
    ['Zeiten', times.length ? times.join(', ') : null],
    ['Abgeschlossene Coachings', String(completedCount(coach))],
  ]
  return (
    <dl className="info-grid">
      {rows.filter(([, value]) => value).map(([term, value]) => (
        <div key={term}><dt className="info-label">{term}</dt><dd className="info-value">{value}</dd></div>
      ))}
    </dl>
  )
}
