import { APPOINTMENT_STATUS, REQUEST_STATUS, SESSION_STATUS, label, type LabelTable } from '@/lib/labels'

type Tone = 'sky' | 'green' | 'red' | 'amber' | 'muted'

const TONES: Record<Tone, string> = {
  sky: 'var(--sky)',
  green: 'var(--green)',
  red: 'var(--red)',
  amber: 'var(--amber)',
  muted: 'var(--text-muted)',
}

const STATUS_TONE: Record<string, Tone> = {
  active: 'sky',
  waiting_survey: 'amber',
  completed: 'green',
  survey_completed: 'green',
  cancelled: 'red',
  scheduled: 'amber',
  done: 'green',
  pending: 'amber',
  analyzing: 'amber',
  analyzed: 'amber',
  matched: 'sky',
  invalid: 'muted',
}

const TABLES: Record<'session' | 'request' | 'appointment', LabelTable> = {
  session: SESSION_STATUS,
  request: REQUEST_STATUS,
  appointment: APPOINTMENT_STATUS,
}

export default function SessionStatusBadge({ status, kind = 'session' }: { status: string; kind?: 'session' | 'request' | 'appointment' }) {
  return (
    <span className="status-badge" style={{ color: TONES[STATUS_TONE[status] ?? 'muted'] }}>
      {label(TABLES[kind], status)}
    </span>
  )
}
