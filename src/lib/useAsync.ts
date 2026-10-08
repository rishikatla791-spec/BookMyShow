import { useCallback, useEffect, useState } from 'react'

type State<T> = { key: string; data?: T; error?: Error }

/**
 * Runs an async loader whenever `deps` change. Keeps the previous data while reloading so lists
 * do not flash empty, and ignores results from stale runs.
 */
export function useAsync<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [tick, setTick] = useState(0)
  const [state, setState] = useState<State<T>>({ key: '' })
  const key = `${JSON.stringify(deps)}#${tick}`

  useEffect(() => {
    let alive = true
    load().then(
      (data) => alive && setState({ key, data }),
      (error: unknown) => alive && setState((s) => ({ key, data: s.data, error: toError(error) })),
    )
    return () => {
      alive = false
    }
    // `key` captures deps and reloads; `load` is a fresh closure every render by design.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data: state.data, error: state.key === key ? state.error : undefined, loading: state.key !== key, reload }
}

export function toError(e: unknown): Error {
  if (e instanceof Error) return e
  if (e && typeof e === 'object' && 'message' in e) return new Error(String((e as { message: unknown }).message))
  return new Error(String(e))
}
