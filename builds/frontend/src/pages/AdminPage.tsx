import { useAuth } from '@/context/AuthContext'
import { admin } from '@/api/client'
import { useAppQuery } from '@/api/useAppQuery'
import { useFirstSettle } from '@/api/useFirstSettle'
import { AgentRefusalCard } from '@/components/AgentRefusalCard'
import { QueryNotice } from '@/components/QueryNotice'
import type { Report } from '@/types'

function PageSpinner() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="animate-spin w-8 h-8 border-2 border-accent-violet border-t-transparent rounded-full" />
    </div>
  )
}

function reportDate(value: string) {
  const date = new Date(value)
  return value && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('en-GB') : null
}

function ReportRow({ report }: { report: Report }) {
  const meta = [report.reporterName && `Reported by ${report.reporterName}`, reportDate(report.createdAt)].filter(Boolean)
  return (
    <li className="min-w-0 rounded-lg bg-bg-card p-4 break-words">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 font-semibold text-white">{report.buildName || `Build ${report.buildId}`}</h3>
        {report.status && <span className="rounded-full border border-white/15 px-3 py-0.5 text-xs uppercase tracking-wider text-slate-300">{report.status}</span>}
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-300">{report.reason || 'No reason given.'}</p>
      {meta.length > 0 && <p className="mt-2 text-xs text-gray-400">{meta.join(' · ')}</p>}
    </li>
  )
}

function ReportList({ reports }: { reports: Report[] }) {
  return (
    <section>
      <h2 className="mb-4 text-xl font-semibold">Reports ({reports.length})</h2>
      {reports.length === 0 ? (
        <p className="rounded-lg bg-bg-card p-8 text-center text-sm text-gray-400">There are no reports.</p>
      ) : (
        <ul className="grid gap-3">
          {reports.map((report) => <ReportRow key={report.id} report={report} />)}
        </ul>
      )}
    </section>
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

      {reports && <ReportList reports={reports} />}
    </div>
  )
}
