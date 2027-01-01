export const GOAL_STATUS: Record<string, { label: string; color: string; bg: string }> = {
  open: { label: 'Offen', color: 'var(--text-secondary)', bg: 'var(--bg-raised)' },
  active: { label: 'Aktiv', color: 'var(--sky)', bg: 'var(--bg-raised)' },
  done: { label: 'Erreicht', color: 'var(--green)', bg: 'var(--bg-raised)' },
  dropped: { label: 'Verworfen', color: 'var(--red)', bg: 'var(--bg-raised)' },
}
