import { useState } from 'react'

export function useFirstSettle(settled: boolean, key = ''): boolean {
  const [done, setDone] = useState<string | null>(null)
  if (settled && done !== key) setDone(key)
  return settled || done === key
}
