import { type QueryView, failedWithoutData } from '@/api/queryView'
import { isAgentRefusal, pickRefusal } from '@/api/refusal'
import { AgentRefusalCard } from '@/components/AgentRefusalCard'

export function LoadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="content-grid py-8">
      <div role="alert" className="glass-panel mx-auto max-w-xl rounded-2xl px-6 py-6 text-center">
        <p className="text-base font-semibold text-white">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-slate-200"
        >
          Erneut laden
        </button>
      </div>
    </div>
  )
}

export function QueryNotice({ queries, message }: { queries: QueryView[]; message: string }) {
  const refusal = pickRefusal(queries.filter((query) => query.isError).map((query) => query.error))
  const failed = queries.filter((query) => failedWithoutData(query) && !isAgentRefusal(query.error))

  return (
    <>
      {refusal && <AgentRefusalCard error={refusal} />}
      {failed.length > 0 && (
        <LoadFailure message={message} onRetry={() => failed.forEach((query) => { void query.refetch() })} />
      )}
    </>
  )
}
