import { createContext, useCallback, useContext, useState, useEffect, ReactNode } from 'react'
import type { User } from '@/types'

interface AuthContextType {
  user: User | null
  isLoading: boolean
  login: () => void
  logout: () => void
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

  const checkAuth = useCallback(async () => {
    try {
      const res = await fetch(`${authBase}/me`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setUser(data.user)
      }
    } catch {
      setUser(null)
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
    await fetch(`${authBase}/logout`, { method: 'POST', credentials: 'include' })
    setUser(null)
  }

  const isAdmin = user?.role === 'admin'
  const isOwner = isAdmin || !!user?.is_owner
  const isScrimCoach = isAdmin || !!user?.is_coach

  return (
    <AuthContext.Provider value={{
      user,
      isLoading,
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
