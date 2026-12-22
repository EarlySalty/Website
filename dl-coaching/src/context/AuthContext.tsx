import { createContext, useCallback, useContext, useState, useEffect, useRef, ReactNode } from 'react'
import type { User } from '@/types'
import { type ApiError, parseErrorResponse, readSignal } from '@/api/client'
import { failureKind, logoutFailure, nextRepeatDelay } from '@/lib/apiError'

interface AuthContextType {
  user: User | null
  isLoading: boolean
  authError: ApiError | null
  logoutError: ApiError | null
  clearLogoutError: () => void
  login: () => void
  logout: () => Promise<void>
  isAdmin: boolean
  isCoach: boolean
  isScrimCoach: boolean
  isOwner: boolean
}

const AuthContext = createContext<AuthContextType | null>(null)
const authBase = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/auth`

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authError, setAuthError] = useState<ApiError | null>(null)
  const [logoutError, setLogoutError] = useState<ApiError | null>(null)
  const retryTimer = useRef<number | null>(null)

  useEffect(() => {
    let active = true
    let attempt = 0

    const clearRetry = () => {
      if (retryTimer.current !== null) {
        window.clearTimeout(retryTimer.current)
        retryTimer.current = null
      }
    }

    const repeatAfter = (error: unknown) => {
      const delay = nextRepeatDelay(failureKind(error), attempt)
      attempt = delay === null ? 0 : attempt + 1
      if (delay !== null) retryTimer.current = window.setTimeout(() => { void checkAuth() }, delay)
      return delay !== null
    }

    const checkAuth = async () => {
      clearRetry()
      try {
        const res = await fetch(`${authBase}/me`, { credentials: 'include', signal: readSignal() })
        if (!active) return
        if (res.ok) {
          const data = await res.json()
          if (!active) return
          attempt = 0
          setUser(data.user)
          setAuthError(null)
        } else {
          const err = await parseErrorResponse(res)
          if (!active) return
          setUser(null)
          const repeating = repeatAfter(err)
          if (err.agent || !repeating) setAuthError(err.agent ? err : null)
        }
      } catch (error) {
        if (!active) return
        setUser(null)
        if (!repeatAfter(error)) setAuthError(null)
      } finally {
        if (active) setIsLoading(false)
      }
    }

    void checkAuth()
    return () => {
      active = false
      clearRetry()
    }
  }, [])

  const login = () => {
    const next = `${window.location.pathname}${window.location.search}${window.location.hash}`
    const url = new URL(`${authBase}/discord/login`, window.location.origin)
    url.searchParams.set('next', next)
    window.location.href = url.toString()
  }

  const logout = async () => {
    try {
      const res = await fetch(`${authBase}/logout`, { method: 'POST', credentials: 'include' })
      if (!res.ok) throw await parseErrorResponse(res)
      setLogoutError(null)
      setUser(null)
    } catch (error) {
      const failure = logoutFailure(error)
      setLogoutError(failure)
      if (failure === null) setUser(null)
    }
  }

  const clearLogoutError = useCallback(() => setLogoutError(null), [])

  const isAdmin = user?.role === 'admin'
  const isOwner = isAdmin || !!user?.is_owner
  const isScrimCoach = isAdmin || !!user?.is_coach

  return (
    <AuthContext.Provider value={{
      user,
      isLoading,
      authError,
      logoutError,
      clearLogoutError,
      login,
      logout,
      isAdmin,
      isOwner,
      isCoach: isOwner || isScrimCoach,
      isScrimCoach
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}
