export const GOAL_STATUS: Record<string, { label: string; color: string; bg: string }> = {
  open: { label: 'Offen', color: 'var(--text-secondary)', bg: 'var(--bg-raised)' },
  active: { label: 'Aktiv', color: 'var(--sky)', bg: 'rgba(69,196,245,0.10)' },
  done: { label: 'Erreicht', color: 'var(--green)', bg: 'rgba(52,210,123,0.10)' },
  dropped: { label: 'Verworfen', color: 'var(--red)', bg: 'rgba(242,92,92,0.10)' },
}
