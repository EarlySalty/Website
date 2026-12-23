import { history } from '@/api/client'
import { failedWithoutData } from '@/api/queryView'
import { useAppQuery } from '@/api/useAppQuery'
import { QueryNotice } from '@/components/QueryNotice'

export default function HistoryPage() {
  const query = useAppQuery({
    queryKey: ['history'],
    queryFn: history.list,
  })

  const { data } = query
  const notice = <QueryNotice queries={[query]} message="Der Verlauf konnte nicht geladen werden." />

  if (query.isPending) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin w-8 h-8 border-2 border-accent-violet border-t-transparent rounded-full" />
      </div>
    )
  }

  if (failedWithoutData(query)) return notice

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <h1 className="text-3xl font-bold mb-8">Tier List History</h1>

      {notice}

      {data && data.length > 0 ? (
        <div className="space-y-4">
          {data.map(entry => (
            <div key={entry.id} className="bg-bg-card rounded-lg p-4 flex items-center gap-4 border border-white/5">
              <div className="text-2xl w-12 h-12 bg-bg-secondary rounded-lg flex items-center justify-center">
                {entry.heroName.charAt(0)}
              </div>
              <div className="flex-1">
                <p className="font-medium">{entry.heroName}</p>
                <p className="text-sm text-gray-400">
                  Changed by {entry.changedBy}{entry.changedAt && ` on ${new Date(entry.changedAt).toLocaleDateString('de-DE')}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-1 rounded text-sm font-medium ${
                  entry.oldTier === 'S+' ? 'bg-red-600/20 text-red-400' :
                  entry.oldTier === 'S' ? 'bg-orange-500/20 text-orange-500' :
                  entry.oldTier === 'A' ? 'bg-yellow-500/20 text-yellow-500' :
                  'bg-gray-600/20 text-gray-400'
                }`}>
                  {entry.oldTier}
                </span>
                <span className="text-gray-400">→</span>
                <span className={`px-2 py-1 rounded text-sm font-medium ${
                  entry.newTier === 'S+' ? 'bg-red-600/20 text-red-400' :
                  entry.newTier === 'S' ? 'bg-orange-500/20 text-orange-500' :
                  entry.newTier === 'A' ? 'bg-yellow-500/20 text-yellow-500' :
                  'bg-gray-600/20 text-gray-400'
                }`}>
                  {entry.newTier}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-12 text-gray-400">
          No history entries yet.
        </div>
      )}
    </div>
  )
}