import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { RefusalNoticeContext } from '@/context/refusalNotice'

export function RefusalNoticeProvider({ shellRefused, children }: { shellRefused: boolean; children: ReactNode }) {
  const [ids, setIds] = useState<string[]>([])
  const join = useCallback((id: string) => setIds((current) => [...current, id]), [])
  const leave = useCallback((id: string) => setIds((current) => current.filter((item) => item !== id)), [])
  const owner = ids[0] ?? null
  const slot = useMemo(() => ({ shellRefused, owner, join, leave }), [shellRefused, owner, join, leave])
  return <RefusalNoticeContext.Provider value={slot}>{children}</RefusalNoticeContext.Provider>
}
