import { useEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function useScrollToHash(ready: boolean): string {
  const { hash, key } = useLocation()
  const navigationType = useNavigationType()
  const restoredByBrowser = navigationType === 'POP' && key !== 'default'
  useEffect(() => {
    if (!ready || !hash || restoredByBrowser) return
    const target = document.getElementById(safeDecode(hash.slice(1)))
    if (!target) return
    target.scrollIntoView({ block: 'start' })
    target.focus({ preventScroll: true })
  }, [ready, hash, restoredByBrowser])
  return hash.slice(1)
}
