import { Navigate } from 'react-router-dom'
import { AgentRefusalCard } from '@/components/AgentRefusalCard'
import { useAuth } from '@/context/AuthContext'

export default function LoginPage() {
  const { user, authError, login, isLoading } = useAuth()

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary">
        <div className="animate-spin w-8 h-8 border-2 border-accent-violet border-t-transparent rounded-full" />
      </div>
    )
  }

  if (user) {
    return <Navigate to="/" replace />
  }

  if (authError?.agent) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-primary px-4">
        <AgentRefusalCard error={authError} />
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-primary">
      <div className="bg-bg-card rounded-xl p-8 max-w-md w-full mx-4 text-center">
        <h1 className="text-3xl font-bold mb-2">Deathy's Deadlock Meta</h1>
        <p className="text-gray-400 mb-8">Login with Discord to access all features</p>

        <button
          onClick={login}
          className="w-full bg-[#5865F2] hover:bg-[#4752C4] text-white py-4 rounded-lg font-medium transition flex items-center justify-center gap-3"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03z" />
          </svg>
          Login with Discord
        </button>

        <p className="text-sm text-gray-400 mt-6">
          By logging in, you agree to our Terms of Service
        </p>
      </div>
    </div>
  )
}