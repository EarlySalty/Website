import { createContext, useCallback, useContext, useState, useEffect, ReactNode } from 'react'
import type { User } from '@/types'
import { type ApiError, parseErrorResponse } from '@/api/client'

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
  isScrimCoach: boolean
  isOwner: boolean
}

const AuthContext = createContext<AuthContextType | null>(null)
const authBase = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/auth`

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authError, setAuthError] = useState<ApiError | null>(null)
  const [logoutError, setLogoutError] = useState<string | null>(null)

  const checkAuth = useCallback(async () => {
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
  }, [])

  useEffect(() => {
    checkAuth()
  }, [checkAuth])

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
