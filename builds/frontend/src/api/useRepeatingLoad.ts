import { useCallback, useEffect, useState } from 'react'
import { failureKind, isAgentRefusal, nextRepeatDelay } from '@/api/refusal'

interface LoadState<T> {
  key: string | null
  data: T | undefined
  error: unknown
  everLoaded: boolean
}

const initialState = { key: null, data: undefined, error: null, everLoaded: false }

export function useRepeatingLoad<T>(key: string | null, load: (key: string) => Promise<T>) {
  const [state, setState] = useState<LoadState<T>>(initialState)
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (key === null) {
      setState(initialState)
      return
    }
    let active = true
    let timer: number | null = null
    let attempt = 0

    const run = async () => {
      try {
        const data = await load(key)
        if (!active) return
        attempt = 0
        setState({ key, data, error: null, everLoaded: true })
      } catch (error) {
        if (!active) return
        const delay = nextRepeatDelay(failureKind(error), attempt)
        attempt = delay === null ? 0 : attempt + 1
        if (delay !== null) timer = window.setTimeout(() => { void run() }, delay)
        setState(previous => ({
          key,
          data: previous.key === key ? previous.data : undefined,
          error: delay === null || isAgentRefusal(error) ? error : previous.error,
          everLoaded: previous.everLoaded,
        }))
      }
    }

    void run()
    return () => {
      active = false
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [key, load, round])

  const refetch = useCallback(() => setRound(value => value + 1), [])
  return { data: state.data, error: state.error, isError: state.error !== null, everLoaded: state.everLoaded, refetch }
}
