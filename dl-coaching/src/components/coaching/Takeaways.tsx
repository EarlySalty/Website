import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { coachingPlatform, type SessionNote } from '@/api/client'
import { NoProfileNote } from '@/components/coaching/Authoring'
import { EmptyState } from '@/components/ui'
import { writeErrorText } from '@/lib/apiError'
import { fmtDate } from '@/lib/format'

function TakeawayItem({ note, onChange }: { note: SessionNote; onChange: () => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(note.content)
  const save = useMutation({
    mutationFn: () => coachingPlatform.updateNote(note.id, { content: text.trim(), visibility: 'shared_with_user' }),
    onSuccess: () => { setEditing(false); onChange() },
  })
  const remove = useMutation({ mutationFn: () => coachingPlatform.deleteNote(note.id), onSuccess: onChange })
  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmtDate(note.created_at)}</span>
        {note.is_own ? (
          <div className="flex gap-2">
            <button className="btn-ghost !px-2.5 !py-1 !text-xs" aria-expanded={editing} onClick={() => { setText(note.content); setEditing(!editing) }}>Bearbeiten</button>
            <button className="btn-danger-ghost !px-2.5 !py-1 !text-xs" onClick={() => remove.mutate()} disabled={remove.isPending}>Löschen</button>
          </div>
        ) : (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Von einem anderen Coach</span>
        )}
      </div>
      {editing && note.is_own ? (
        <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) save.mutate() }}>
          <label className="sr-only" htmlFor={`takeaway-${note.id}`}>Takeaway bearbeiten</label>
          <textarea id={`takeaway-${note.id}`} value={text} onChange={(e) => setText(e.target.value)} rows={3} className="input-field w-full resize-y" />
          <button type="submit" className="btn-amber !text-xs" disabled={!text.trim() || save.isPending}>Speichern</button>
        </form>
      ) : (
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{note.content}</p>
      )}
      {(save.isError || remove.isError) && <p className="request-error mt-2" role="alert">Das hat nicht geklappt. Bitte erneut versuchen.</p>}
    </li>
  )
}

export default function Takeaways({ coacheeId, sessionId, notes, canCreate, onChange }: { coacheeId: string; sessionId: string; notes: SessionNote[]; canCreate: boolean | undefined; onChange: () => void }) {
  const [text, setText] = useState('')
  const create = useMutation({
    mutationFn: () => coachingPlatform.createNote(coacheeId, { content: text.trim(), visibility: 'shared_with_user', session_id: sessionId }),
    onSuccess: () => { setText(''); onChange() },
  })
  return (
    <div>
      {canCreate === false && <NoProfileNote />}
      {canCreate && <form className="card mb-4 space-y-2 p-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) create.mutate() }}>
        <label className="request-field block"><span className="!text-sm">Neues Key Takeaway <small>Sieht der Spieler unter Mein Coaching</small></span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Zum Beispiel: Nach dem ersten Kill direkt die Jungle-Camps nehmen." className="input-field w-full resize-y" />
        </label>
        <button type="submit" className="btn-amber !text-xs" disabled={!text.trim() || create.isPending}>Takeaway speichern</button>
        {create.isError && <p className="request-error" role="alert">{writeErrorText(create.error, 'Das Takeaway konnte nicht gespeichert werden. Bitte erneut versuchen.')}</p>}
      </form>}
      {notes.length > 0
        ? <ul className="space-y-2">{notes.map((n) => <TakeawayItem key={n.id} note={n} onChange={onChange} />)}</ul>
        : <EmptyState title="Noch keine Takeaways" copy={canCreate ? 'Halte oben fest, was der Spieler aus der Session mitnehmen soll.' : 'Für dieses Coaching gibt es noch keine Takeaways.'} />}
    </div>
  )
}
