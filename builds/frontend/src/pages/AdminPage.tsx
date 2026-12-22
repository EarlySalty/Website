import { useAuth } from '@/context/AuthContext'
import { admin } from '@/api/client'
import { useAppQuery } from '@/api/useAppQuery'
import { useFirstSettle } from '@/api/useFirstSettle'
import { AgentRefusalCard } from '@/components/AgentRefusalCard'
import { QueryNotice } from '@/components/QueryNotice'

function PageSpinner() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="animate-spin w-8 h-8 border-2 border-accent-violet border-t-transparent rounded-full" />
    </div>
  )
}

export default function AdminPage() {
  const { isAdmin, authError, isLoading: authLoading } = useAuth()

  const reportsQuery = useAppQuery({
    queryKey: ['admin-reports'],
    queryFn: admin.reports,
    enabled: !!isAdmin,
  })

  const ready = useFirstSettle(!!isAdmin && !reportsQuery.isPending)

  if (authLoading) return <PageSpinner />

  if (!isAdmin) {
    if (authError?.agent) {
      return <AgentRefusalCard error={authError} />
    }
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold mb-4">Access Denied</h1>
        <p className="text-gray-400">You don't have permission to access the admin panel.</p>
      </div>
    )
  }

  if (!ready) return <PageSpinner />

  const reports = reportsQuery.data

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="text-3xl font-bold mb-8">Admin Panel</h1>

      <QueryNotice queries={[reportsQuery]} message="Die Meldungen konnten nicht geladen werden." />

      {reports && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-bg-card rounded-lg p-4">
            <p className="text-gray-400 text-sm">Total Reports</p>
            <p className="text-2xl font-bold">{reports.length}</p>
          </div>
        </div>
      )}
    </div>
  )
}
