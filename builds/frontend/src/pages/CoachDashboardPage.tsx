import { useState } from 'react'
import { Link } from 'react-router-dom'
import { coachingPlatform, type PlatformQueueRequest, type CoacheeListItem } from '@/api/client'
import { useAppQuery } from '@/api/useAppQuery'
import { useFirstSettle } from '@/api/useFirstSettle'
import { AgentRefusalCard } from '@/components/AgentRefusalCard'
import { QueryNotice } from '@/components/QueryNotice'
import { useAuth } from '@/context/AuthContext'

const fmtDateTime = (ts: number) =>
  new Date(ts * 1000).toLocaleString('de-DE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

export function CoachTabs({ active }: { active: 'dashboard' | 'overview' }) {
  const tabs = [
    { to: '/coaching/dashboard', label: 'Dashboard', key: 'dashboard' },
    { to: '/coaching/overview', label: 'Übersicht', key: 'overview' },
  ]
  return (
    <nav className="mb-8 flex gap-2 rounded-full border border-white/8 bg-white/5 p-1 w-fit">
      {tabs.map((t) => (
        <Link
          key={t.key}
          to={t.to}
          className={`rounded-full px-4 py-2 text-sm font-medium transition ${
            active === t.key ? 'bg-white text-slate-950' : 'text-slate-300 hover:bg-white/8 hover:text-white'
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}

function QueueCard({ req }: { req: PlatformQueueRequest }) {
  const reservedForMe = req.reserved_for_me && !req.is_open
  return (
    <div className="rounded-xl border border-white/10 bg-[#0c1017] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-white">{req.discord_username || 'Spieler'}</h3>
          <p className="text-sm text-slate-400">
            {req.rank || 'Ohne Rang'}
            {req.subrank ? ` ${req.subrank}` : ''}
            {req.hero ? ` · ${req.hero}` : ''}
          </p>
        </div>
        {reservedForMe ? (
          <span className="flex-shrink-0 rounded-full bg-sky-400/15 px-2.5 py-1 text-xs font-medium text-sky-300">
            Für dich reserviert
          </span>
        ) : (
          <span className="flex-shrink-0 rounded-full bg-emerald-400/15 px-2.5 py-1 text-xs font-medium text-emerald-300">
            Offen
          </span>
        )}
      </div>

      {req.current_problems && (
        <p className="mt-3 text-sm text-slate-300 line-clamp-3">{req.current_problems}</p>
      )}
      {req.ai_summary && (
        <p className="mt-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-400">{req.ai_summary}</p>
      )}

      <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
        {reservedForMe ? (
          <span>
            {req.reserved_until ? `reserviert bis ${fmtDateTime(req.reserved_until)}` : 'für dich reserviert'}
          </span>
        ) : (
          <span>offen für alle Coaches</span>
        )}
        <span>Claim im Discord-Embed</span>
      </div>
    </div>
  )
}

const COACHEE_ROW = 'flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#0c1017] p-4'

function CoacheeRow({ c }: { c: CoacheeListItem }) {
  const content = (
    <>
      <div className="min-w-0">
        <p className="truncate font-medium text-white">{c.display_name || c.discord_username || 'Spieler'}</p>
        <p className="truncate text-sm text-slate-400">
          {c.profile_missing ? 'Ohne Profil' : c.rank || 'Ohne Rang'}
          {c.current_focus ? ` · ${c.current_focus}` : ''}
        </p>
      </div>
      <div className="flex flex-shrink-0 gap-4 text-sm text-slate-400">
        <span>{c.open_goals} offene Ziele</span>
        <span>·</span>
        <span>{c.sessions} Sessions</span>
      </div>
    </>
  )
  if (!c.id) return <div className={COACHEE_ROW}>{content}</div>
  return (
    <Link
      to={`/coaching/coachees/${c.id}`}
      className={`${COACHEE_ROW} transition hover:border-accent-violet/50 hover:bg-[#0f1520]`}
    >
      {content}
    </Link>
  )
}

function PageSpinner() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="animate-spin h-8 w-8 rounded-full border-2 border-accent-violet border-t-transparent" />
    </div>
  )
}

export default function CoachDashboardPage() {
  const { isCoach, authError, isLoading: authLoading } = useAuth()
  const [search, setSearch] = useState('')

  const queueQuery = useAppQuery({
    queryKey: ['coaching-queue'],
    queryFn: () => coachingPlatform.queue(),
    enabled: isCoach,
  })
  const coacheesQuery = useAppQuery({
    queryKey: ['coaching-coachees'],
    queryFn: () => coachingPlatform.listCoachees(),
    enabled: isCoach,
  })

  const ready = useFirstSettle(isCoach && !queueQuery.isPending && !coacheesQuery.isPending)

  if (authLoading) return <PageSpinner />

  if (!isCoach) {
    if (authError?.agent) return <AgentRefusalCard error={authError} />
    return (
      <div className="content-grid py-10">
        <p className="text-slate-400">Dieser Bereich ist Coaches vorbehalten.</p>
        <Link to="/coaching" className="mt-4 inline-block text-violet-300 hover:underline">
          ← Zu den Coaches
        </Link>
      </div>
    )
  }

  if (!ready) return <PageSpinner />

  const requests = queueQuery.data?.requests
  const coachees = coacheesQuery.data?.coachees.filter((c) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      (c.display_name || '').toLowerCase().includes(q) ||
      (c.discord_username || '').toLowerCase().includes(q)
    )
  })

  return (
    <div className="content-grid py-10 md:py-14">
      <span className="eyebrow">Coaching</span>
      <h1 className="section-title mt-4">Coach-Dashboard</h1>
      <p className="section-copy mt-2 max-w-2xl">
        Offene und für dich reservierte Anfragen sowie die Spieler, mit denen du arbeitest.
      </p>

      <div className="mt-8">
        <CoachTabs active="dashboard" />
      </div>

      <QueryNotice
        queries={[queueQuery, coacheesQuery]}
        message="Das Dashboard konnte nicht vollständig geladen werden."
      />

      {/* Queue */}
      {(requests || queueQuery.isPending) && <section>
        <h2 className="mb-4 text-xl font-semibold text-white">Anfragen-Queue</h2>
        {!requests ? (
          <div className="flex justify-center py-10">
            <div className="animate-spin h-7 w-7 rounded-full border-2 border-accent-violet border-t-transparent" />
          </div>
        ) : requests.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {requests.map((r) => (
              <QueueCard key={r.id} req={r} />
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-white/10 bg-[#0c1017] p-8 text-center text-sm text-slate-400">
            Aktuell keine offenen Anfragen.
          </p>
        )}
      </section>}

      {/* Spieler */}
      {(coachees || coacheesQuery.isPending) && <section className="mt-12">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold text-white">Spieler</h2>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Spieler suchen…"
            className="rounded-full border border-white/10 bg-[#080a10] px-4 py-2 text-sm text-white placeholder:text-slate-400 focus:border-accent-violet/50 focus:outline-none"
          />
        </div>
        {!coachees ? (
          <div className="flex justify-center py-10">
            <div className="animate-spin h-7 w-7 rounded-full border-2 border-accent-violet border-t-transparent" />
          </div>
        ) : coachees.length > 0 ? (
          <div className="space-y-3">
            {coachees.map((c, index) => (
              <CoacheeRow key={c.id ?? `ohne-profil-${index}`} c={c} />
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-white/10 bg-[#0c1017] p-8 text-center text-sm text-slate-400">
            {search ? 'Keine Treffer.' : 'Noch keine Spieler erfasst.'}
          </p>
        )}
      </section>}
    </div>
  )
}
