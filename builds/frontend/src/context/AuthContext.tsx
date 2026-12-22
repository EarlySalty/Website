import { createContext, useCallback, useContext, useState, useEffect, useRef, ReactNode } from 'react'
import type { User } from '@/types'
import { apiBase } from '@/api/base'
import { type ApiError, agentUnavailableDelay, isAgentUnavailable, parseErrorResponse } from '@/api/refusal'

interface AuthContextType {
  user: User | null
  isLoading: boolean
  authError: ApiError | null
  logoutError: string | null
  clearLogoutError: () => void
  login: () => void
  logout: () => Promise<void>
  isAdmin: boolean
  isCoach: boolean
}

const AuthContext = createContext<AuthContextType | null>(null)
const authBase = `${apiBase}/auth`

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authError, setAuthError] = useState<ApiError | null>(null)
  const [logoutError, setLogoutError] = useState<string | null>(null)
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

    const checkAuth = async () => {
      clearRetry()
      try {
        const res = await fetch(`${authBase}/me`, { credentials: 'include' })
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
          setAuthError(err.agent ? err : null)
          if (isAgentUnavailable(err)) {
            const delay = agentUnavailableDelay(attempt)
            attempt += 1
            retryTimer.current = window.setTimeout(() => { void checkAuth() }, delay)
          } else {
            attempt = 0
          }
        }
      } catch {
        if (!active) return
        attempt = 0
        setUser(null)
        setAuthError(null)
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
      if (!res.ok) {
        const err = await parseErrorResponse(res)
        if (err.agent) {
          setLogoutError(err.message)
          return
        }
      }
      setLogoutError(null)
      setUser(null)
    } catch {
      setUser(null)
    }
  }

  const clearLogoutError = useCallback(() => setLogoutError(null), [])

  return (
    <AuthContext.Provider value={{
      user,
      isLoading,
      authError,
      logoutError,
      clearLogoutError,
      login,
      logout,
      isAdmin: user?.role === 'admin',
      isCoach: user?.role === 'admin' || !!user?.is_coach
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
