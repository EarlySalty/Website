import { createContext, useContext, useId, useLayoutEffect } from 'react'

export interface RefusalNoticeSlot {
  shellRefused: boolean
  owner: string | null
  join: (id: string) => void
  leave: (id: string) => void
}

export const RefusalNoticeContext = createContext<RefusalNoticeSlot | null>(null)

export function useOwnsRefusalNotice(): boolean {
  const id = useId()
  const slot = useContext(RefusalNoticeContext)
  const join = slot?.join
  const leave = slot?.leave

  useLayoutEffect(() => {
    join?.(id)
    return () => leave?.(id)
  }, [id, join, leave])

  return slot === null || (!slot.shellRefused && slot.owner === id)
}
