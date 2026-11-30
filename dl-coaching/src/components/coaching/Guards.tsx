import type { ReactNode } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { LoginRequired, PageSpinner } from '@/components/ui'
import { coacheeTarget, keepQueryAndHash, overviewTarget } from '@/lib/redirects'

const COACH_NOTICE = 'Dieser Bereich ist nur für Coaches. Du bist zurück auf der Coaching-Startseite.'
const OWNER_NOTICE = 'Diese Übersicht ist nur für die Leitung. Du bist zurück auf der Coaching-Startseite.'

function RequireRole({ allowed, notice, title, purpose, children }: { allowed: (roles: { isCoach: boolean; isOwner: boolean }) => boolean; notice: string; title: string; purpose: string; children: ReactNode }) {
  const { user, isLoading, isCoach, isOwner, login } = useAuth()
  if (isLoading) return <PageSpinner />
  if (!user) return <LoginRequired title={title} purpose={purpose} onLogin={login} />
  if (!allowed({ isCoach, isOwner })) return <Navigate to="/" replace state={{ notice }} />
  return <>{children}</>
}

export function RequireCoach({ title, purpose, children }: { title: string; purpose: string; children: ReactNode }) {
  return <RequireRole allowed={({ isCoach }) => isCoach} notice={COACH_NOTICE} title={title} purpose={purpose}>{children}</RequireRole>
}

export function RequireOwner({ title, purpose, children }: { title: string; purpose: string; children: ReactNode }) {
  return <RequireRole allowed={({ isOwner }) => isOwner} notice={OWNER_NOTICE} title={title} purpose={purpose}>{children}</RequireRole>
}

export function RedirectTo({ to }: { to: string }) {
  const location = useLocation()
  return <Navigate to={keepQueryAndHash(to, location)} replace />
}

export function OverviewRedirect() {
  const location = useLocation()
  const { isLoading, isOwner } = useAuth()
  if (isLoading) return <PageSpinner />
  return <Navigate to={keepQueryAndHash(overviewTarget(isOwner), location)} replace />
}

export function CoacheeRedirect() {
  const location = useLocation()
  const { id = '' } = useParams()
  return <Navigate to={coacheeTarget(id, location)} replace />
}
