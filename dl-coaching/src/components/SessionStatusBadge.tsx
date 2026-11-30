import { APPOINTMENT_STATUS, REQUEST_STATUS, SESSION_STATUS, label, type LabelTable } from '@/lib/labels'

type Tone = 'sky' | 'green' | 'red' | 'amber' | 'muted'

const TONES: Record<Tone, { color: string; bg: string; border: string }> = {
  sky: { color: 'var(--sky)', bg: 'rgba(69,196,245,0.10)', border: 'rgba(69,196,245,0.24)' },
  green: { color: 'var(--green)', bg: 'rgba(52,210,123,0.10)', border: 'rgba(52,210,123,0.24)' },
  red: { color: 'var(--red)', bg: 'rgba(242,92,92,0.10)', border: 'rgba(242,92,92,0.24)' },
  amber: { color: 'var(--amber)', bg: 'rgba(232,149,58,0.10)', border: 'rgba(232,149,58,0.30)' },
  muted: { color: 'var(--text-muted)', bg: 'var(--bg-raised)', border: 'var(--border-dim)' },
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
  const tone = TONES[STATUS_TONE[status] ?? 'muted']
  return (
    <span
      className="font-display inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide"
      style={{ color: tone.color, background: tone.bg, border: `1px solid ${tone.border}` }}
    >
      {label(TABLES[kind], status)}
    </span>
  )
}
