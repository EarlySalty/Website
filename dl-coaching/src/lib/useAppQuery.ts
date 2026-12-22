import {
  hashKey,
  useQuery,
  useQueryClient,
  type DefaultError,
  type QueryClient,
  type QueryKey,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query'
import { isAgentUnavailable, resolveStickyRefusal } from '@/lib/apiError'

const stickyRefusals = new WeakMap<QueryClient, Map<string, unknown>>()

function mapForClient(client: QueryClient): Map<string, unknown> {
  let map = stickyRefusals.get(client)
  if (!map) {
    map = new Map()
    stickyRefusals.set(client, map)
  }
  return map
}

export function useAppQuery<
  TQueryFnData = unknown,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  options: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>,
): UseQueryResult<TData, TError> {
  const client = useQueryClient()
  const result = useQuery(options)
  const key = hashKey(options.queryKey)
  const map = mapForClient(client)
  const previous = (map.get(key) as TError | undefined) ?? null
  const enabled = typeof options.enabled === 'boolean' ? options.enabled : true
  const resolved = resolveStickyRefusal(
    previous,
    {
      enabled,
      status: result.status,
      fetchStatus: result.fetchStatus,
      error: result.error,
    },
    isAgentUnavailable,
  )
  if (resolved.remembered === null) {
    map.delete(key)
  } else {
    map.set(key, resolved.remembered)
  }
  if (!resolved.holdRefusal) {
    return result
  }
  return {
    ...result,
    status: 'error',
    isPending: false,
    isLoading: false,
    isError: true,
    isLoadingError: true,
    isRefetchError: false,
    isSuccess: false,
    error: resolved.error as TError,
  } as UseQueryResult<TData, TError>
}
