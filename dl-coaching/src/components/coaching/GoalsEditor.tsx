import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { coachingPlatform, type Goal, type Milestone } from '@/api/client'
import { NoProfileNote } from '@/components/coaching/Authoring'
import { EmptyState } from '@/components/ui'
import { agentErrorText, apiErrorText, leadingError } from '@/lib/apiError'
import { fmtDate } from '@/lib/format'
import { GOAL_STATUS } from '@/lib/goals'

function MilestoneRow({ milestone, onChange }: { milestone: Milestone; onChange: () => void }) {
  const toggle = useMutation({
    mutationFn: () => coachingPlatform.updateMilestone(milestone.id, { achieved: !milestone.achieved }),
    onSuccess: onChange,
  })
  const remove = useMutation({ mutationFn: () => coachingPlatform.deleteMilestone(milestone.id), onSuccess: onChange })
  const done = !!milestone.achieved
  return (
    <li className="flex flex-wrap items-center gap-3 py-1.5">
      <input
        type="checkbox"
        checked={done}
        onChange={() => toggle.mutate()}
        className="h-5 w-5 flex-shrink-0"
        style={{ accentColor: 'var(--green)' }}
        aria-label={`${milestone.title} als erreicht markieren`}
      />
      <span className="flex-1 text-sm" style={{ color: done ? 'var(--text-muted)' : 'var(--text-secondary)', textDecoration: done ? 'line-through' : 'none' }}>
        {milestone.title}
      </span>
      {milestone.achieved_at && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmtDate(milestone.achieved_at)}</span>}
      <button onClick={() => remove.mutate()} className="btn-ghost !min-h-0 !px-2 !py-1 !text-xs" aria-label={`Meilenstein ${milestone.title} löschen`}>Löschen</button>
      {(toggle.isError || remove.isError) && <p className="request-error basis-full" role="alert">{agentErrorText(leadingError([toggle.error, remove.error]), 'Der Meilenstein konnte nicht geändert werden. Bitte erneut versuchen.')}</p>}
    </li>
  )
}

function GoalCard({ goal, onChange }: { goal: Goal; onChange: () => void }) {
  const [newMilestone, setNewMilestone] = useState('')
  const setStatus = useMutation({ mutationFn: (status: string) => coachingPlatform.updateGoal(goal.id, { status }), onSuccess: onChange })
  const remove = useMutation({ mutationFn: () => coachingPlatform.deleteGoal(goal.id), onSuccess: onChange })
  const addMilestone = useMutation({
    mutationFn: (title: string) => coachingPlatform.createMilestone(goal.id, { title }),
    onSuccess: () => { setNewMilestone(''); onChange() },
  })
  const status = GOAL_STATUS[goal.status] ?? GOAL_STATUS.open
  const reached = goal.milestones.filter((m) => m.achieved).length

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-[15px] font-bold text-white">{goal.title}</h3>
            <span className="rounded-sm px-2 py-0.5 text-[11px] font-bold uppercase" style={{ color: status.color, background: status.bg }}>{status.label}</span>
          </div>
          {goal.description && <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>{goal.description}</p>}
          {goal.target_date && <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>Ziel bis {fmtDate(goal.target_date)}</p>}
        </div>
        <button onClick={() => remove.mutate()} className="btn-danger-ghost !px-2.5 !py-1 !text-xs">Ziel löschen</button>
      </div>
      {(setStatus.isError || remove.isError) && <p className="request-error mt-2" role="alert">{agentErrorText(leadingError([setStatus.error, remove.error]), 'Das Ziel konnte nicht geändert werden. Bitte erneut versuchen.')}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Status des Ziels">
        {(['open', 'active', 'done', 'dropped'] as const).map((key) => (
          <button
            key={key}
            onClick={() => setStatus.mutate(key)}
            aria-pressed={goal.status === key}
            disabled={goal.status === key}
            className="rounded-sm px-2.5 py-1 text-[11px] font-bold uppercase"
            style={{
              color: goal.status === key ? GOAL_STATUS[key].color : 'var(--text-muted)',
              background: goal.status === key ? GOAL_STATUS[key].bg : 'transparent',
              border: '1px solid var(--border-dim)',
            }}
          >
            {GOAL_STATUS[key].label}
          </button>
        ))}
      </div>
      <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--border-dim)' }}>
        <div className="mb-2 flex items-center justify-between">
          <span className="stat-label">Meilensteine</span>
          {goal.milestones.length > 0 && <span className="text-xs font-bold" style={{ color: 'var(--amber)' }}>{reached} von {goal.milestones.length}</span>}
        </div>
        {goal.milestones.length > 0 && (
          <ul className="divide-y" style={{ borderColor: 'var(--border-dim)' }}>
            {goal.milestones.map((m) => <MilestoneRow key={m.id} milestone={m} onChange={onChange} />)}
          </ul>
        )}
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newMilestone.trim()) addMilestone.mutate(newMilestone.trim()) }}>
          <label className="sr-only" htmlFor={`milestone-${goal.id}`}>Neuer Meilenstein</label>
          <input id={`milestone-${goal.id}`} value={newMilestone} onChange={(e) => setNewMilestone(e.target.value)} placeholder="Neuer Meilenstein" className="input-field min-w-0 flex-1" />
          <button type="submit" disabled={!newMilestone.trim() || addMilestone.isPending} className="btn-ghost !px-3">Hinzufügen</button>
        </form>
        {addMilestone.isError && <p className="request-error mt-2" role="alert">{agentErrorText(addMilestone.error, 'Der Meilenstein konnte nicht gespeichert werden. Bitte erneut versuchen.')}</p>}
      </div>
    </div>
  )
}

export default function GoalsEditor({ coacheeId, sessionId, goals, canCreate, onChange }: { coacheeId: string; sessionId?: string; goals: Goal[]; canCreate: boolean | undefined; onChange: () => void }) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const addGoal = useMutation({
    mutationFn: () => coachingPlatform.createGoal(coacheeId, { title: title.trim(), description: description.trim() || undefined, session_id: sessionId }),
    onSuccess: () => { setTitle(''); setDescription(''); onChange() },
  })
  return (
    <div>
      {canCreate === false && <NoProfileNote />}
      {canCreate && <form className="card mb-4 space-y-2 p-4" onSubmit={(e) => { e.preventDefault(); if (title.trim()) addGoal.mutate() }}>
        <label className="request-field block"><span className="!text-sm">Neues Ziel</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Zum Beispiel: Lane bis Minute 10 halten" className="input-field w-full" />
        </label>
        <label className="request-field block"><span className="!text-sm">Beschreibung <small>Optional</small></span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className="input-field w-full" />
        </label>
        <button type="submit" disabled={!title.trim() || addGoal.isPending} className="btn-amber !text-xs">Ziel hinzufügen</button>
        {addGoal.isError && <p className="request-error" role="alert">{apiErrorText(addGoal.error, 'Das Ziel konnte nicht gespeichert werden. Bitte erneut versuchen.')}</p>}
      </form>}
      <div className="space-y-3">
        {goals.length > 0
          ? goals.map((g) => <GoalCard key={g.id} goal={g} onChange={onChange} />)
          : <EmptyState title="Noch keine Ziele" copy={canCreate ? 'Lege oben das erste Ziel an. Mit Meilensteinen sieht der Spieler seinen Fortschritt.' : 'Für diesen Spieler gibt es noch keine Ziele.'} />}
      </div>
    </div>
  )
}
