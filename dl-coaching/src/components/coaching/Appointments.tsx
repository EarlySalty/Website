import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { coachingPlatform, type Appointment, type CoacheeListItem } from '@/api/client'
import SessionStatusBadge from '@/components/SessionStatusBadge'
import { agentErrorText, apiErrorText } from '@/lib/apiError'
import { fmtDateTime, isUpcoming, localInputToIso, parseUtc, toLocalInputValue } from '@/lib/format'

const DURATIONS = [30, 45, 60, 90, 120]

export function AppointmentRow({ appt, onChange }: { appt: Appointment; onChange?: () => void }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [newTime, setNewTime] = useState('')
  const update = useMutation({
    mutationFn: (data: Parameters<typeof coachingPlatform.updateAppointment>[1]) => coachingPlatform.updateAppointment(appt.id, data),
    onSuccess: () => {
      setEditing(false)
      qc.invalidateQueries({ queryKey: ['appointments'] })
      onChange?.()
    },
  })
  const scheduled = appt.status === 'scheduled'
  const upcoming = scheduled && isUpcoming(appt.scheduled_at)
  const name = appt.coachee_display || 'Spieler'

  return (
    <div className="card p-4" style={upcoming ? { borderColor: 'var(--amber-border)' } : undefined}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-[170px]">
          <p className="text-sm font-bold" style={{ color: upcoming ? 'var(--amber)' : 'var(--text-secondary)' }}>{fmtDateTime(appt.scheduled_at)}</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{appt.duration_minutes} Min.</p>
        </div>
        <div className="min-w-0 flex-1 basis-48">
          {appt.coachee_id
            ? <Link to={`/coach/coachings?spieler=${encodeURIComponent(appt.coachee_id)}`} className="text-sm font-bold text-white hover:underline">{name}</Link>
            : <span className="text-sm font-bold text-white">{name}</span>}
          {appt.title && <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>{appt.title}</p>}
        </div>
        <SessionStatusBadge status={appt.status} kind="appointment" />
        {scheduled && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              className="btn-ghost !px-2.5 !py-1 !text-xs"
              aria-expanded={editing}
              onClick={() => {
                const d = parseUtc(appt.scheduled_at)
                setNewTime(d ? toLocalInputValue(d) : '')
                setEditing(!editing)
              }}
            >
              Verschieben
            </button>
            <button className="btn-ghost !px-2.5 !py-1 !text-xs" onClick={() => update.mutate({ status: 'done' })} disabled={update.isPending}>Erledigt</button>
            <button className="btn-danger-ghost !px-2.5 !py-1 !text-xs" onClick={() => update.mutate({ status: 'cancelled' })} disabled={update.isPending}>Absagen</button>
          </div>
        )}
      </div>
      {editing && (
        <form
          className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3"
          style={{ borderColor: 'var(--border-dim)' }}
          onSubmit={(e) => { e.preventDefault(); if (newTime) update.mutate({ scheduled_at: localInputToIso(newTime) }) }}
        >
          <label className="sr-only" htmlFor={`termin-${appt.id}`}>Neuer Zeitpunkt</label>
          <input id={`termin-${appt.id}`} type="datetime-local" value={newTime} onChange={(e) => setNewTime(e.target.value)} className="input-field" required />
          <button type="submit" className="btn-amber !px-3 !py-1.5 !text-xs" disabled={update.isPending}>Neuer Termin</button>
          <button type="button" className="btn-ghost !px-3 !py-1.5 !text-xs" onClick={() => setEditing(false)}>Abbrechen</button>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Der Spieler bekommt automatisch eine DM in Discord, wenn er DMs vom Bot zulässt.</span>
        </form>
      )}
      {update.isError && <p className="mt-2 text-xs" style={{ color: 'var(--red)' }} role="alert">{agentErrorText(update.error, 'Speichern fehlgeschlagen. Bitte erneut versuchen.')}</p>}
    </div>
  )
}

export function AppointmentPlanner({ coachees, fixedCoacheeId, onChange }: { coachees: CoacheeListItem[]; fixedCoacheeId?: string; onChange?: () => void }) {
  const qc = useQueryClient()
  const [coacheeId, setCoacheeId] = useState(fixedCoacheeId ?? '')
  const [time, setTime] = useState('')
  const [duration, setDuration] = useState(60)
  const [title, setTitle] = useState('')
  const create = useMutation({
    mutationFn: () => coachingPlatform.createAppointment({
      coachee_id: coacheeId,
      scheduled_at: localInputToIso(time),
      duration_minutes: duration,
      title: title.trim() || undefined,
    }),
    onSuccess: () => {
      if (!fixedCoacheeId) setCoacheeId('')
      setTime('')
      setTitle('')
      qc.invalidateQueries({ queryKey: ['appointments'] })
      onChange?.()
    },
  })
  const sorted = useMemo(
    () => [...coachees].sort((a, b) => (a.display_name || a.discord_username || '').localeCompare(b.display_name || b.discord_username || '')),
    [coachees],
  )

  return (
    <form className="panel-strong mb-10 p-4" onSubmit={(e) => { e.preventDefault(); if (coacheeId && time) create.mutate() }}>
      <p className="stat-label mb-3">Neuen Termin planen</p>
      <div className="flex flex-wrap items-end gap-3">
        {!fixedCoacheeId && (
          <label className="request-field flex min-w-[180px] flex-1 flex-col gap-1">
            <span className="!text-sm">Spieler</span>
            <select value={coacheeId} onChange={(e) => setCoacheeId(e.target.value)} className="input-field" required>
              <option value="" disabled>Spieler wählen</option>
              {sorted.map((c, index) => {
                const value = c.id ?? `ohne-profil-${index}`
                const name = c.display_name || c.discord_username || c.id || 'Spieler'
                return <option key={value} value={value} disabled={c.profile_missing}>{c.profile_missing ? `${name} (noch ohne Profil)` : name}</option>
              })}
            </select>
          </label>
        )}
        <label className="request-field flex flex-col gap-1">
          <span className="!text-sm">Wann</span>
          <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} className="input-field" required />
        </label>
        <label className="request-field flex flex-col gap-1">
          <span className="!text-sm">Dauer</span>
          <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="input-field">
            {DURATIONS.map((d) => <option key={d} value={d}>{d} Min.</option>)}
          </select>
        </label>
        <label className="request-field flex min-w-full flex-[2] flex-col gap-1 sm:min-w-[180px]">
          <span className="!text-sm">Thema <small>Optional</small></span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Zum Beispiel Laning-Review mit Haze" className="input-field" />
        </label>
        <button type="submit" className="btn-amber" disabled={!coacheeId || !time || create.isPending}>Planen</button>
      </div>
      {create.isError && <p className="mt-2 text-xs" style={{ color: 'var(--red)' }} role="alert">{apiErrorText(create.error, 'Der Termin konnte nicht angelegt werden. Bitte erneut versuchen.')}</p>}
      {create.isSuccess && <p className="mt-2 text-xs" style={{ color: 'var(--green)' }} role="status">Termin angelegt. Der Spieler bekommt eine DM in Discord, wenn er DMs vom Bot zulässt.</p>}
    </form>
  )
}
