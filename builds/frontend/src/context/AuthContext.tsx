import { createContext, useCallback, useContext, useState, useEffect, ReactNode } from 'react'
import type { User } from '@/types'
import { apiBase } from '@/api/base'
import { type ApiError, parseErrorResponse } from '@/api/refusal'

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

  useEffect(() => {
    checkAuth()
  }, [])

  const checkAuth = async () => {
    try {
      const res = await fetch(`${authBase}/me`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setUser(data.user)
        setAuthError(null)
      } else {
        const err = await parseErrorResponse(res)
        setUser(null)
        setAuthError(err.agent ? err : null)
      }
    } catch {
      setUser(null)
      setAuthError(null)
    } finally {
      setIsLoading(false)
    }
  }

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
