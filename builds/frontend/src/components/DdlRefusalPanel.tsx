import { useContext } from 'react'
import { AGENT_END_URL, type ApiError, agentRefusalGuidance, isAgentRefusal, pickRefusal } from '@/api/refusal'
import { type QueryView, failedWithoutData } from '@/api/queryView'
import { ShellRefusalContext } from '@/context/ShellRefusalContext'

export function DdlRefusalPanel({ error }: { error: ApiError }) {
  const shownByShell = useContext(ShellRefusalContext)
  if (shownByShell) return null
  return (
    <section className="ddl-panel ddl-refusal" role="alert">
      <p className="ddl-kicker">Agenten-Sitzung</p>
      <p className="ddl-refusal-message">{error.message}</p>
      <p className="ddl-muted">{agentRefusalGuidance(error.status)}</p>
      <div className="ddl-refusal-actions">
        <a className="ddl-btn mini" href={AGENT_END_URL}>Agenten-Sitzung beenden</a>
        {error.status !== 401 && <a className="ddl-btn-ghost mini" href="/">Zur Startseite</a>}
      </div>
    </section>
  )
}

export function DdlQueryNotice({ queries, message }: { queries: QueryView[]; message: string }) {
  const refusal = pickRefusal(queries.filter(query => query.isError).map(query => query.error))
  const failed = queries.filter(query => failedWithoutData(query) && !isAgentRefusal(query.error))
  return (
    <>
      {refusal && <DdlRefusalPanel error={refusal} />}
      {failed.length > 0 && (
        <section className="ddl-panel ddl-refusal" role="alert">
          <p className="ddl-refusal-message">{message}</p>
          <div className="ddl-refusal-actions">
            <button type="button" className="ddl-btn mini" onClick={() => failed.forEach(query => { void query.refetch() })}>Erneut laden</button>
          </div>
        </section>
      )}
    </>
  )
}
