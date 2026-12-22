export interface QueryView {
  data: unknown
  error: unknown
  isError: boolean
  refetch: () => unknown
}

export function failedWithoutData(query: QueryView): boolean {
  return query.isError && query.data === undefined
}
