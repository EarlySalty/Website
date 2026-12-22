export const apiBase = import.meta.env.MODE === 'ddl' ? '/api' : '/builds/api'

export const readSignal = () => AbortSignal.timeout(12_000)
