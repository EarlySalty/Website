import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { coaching, type CreateCoachingRequest } from '@/api/client'
import { apiErrorText, isAgentError } from '@/lib/apiError'
import { useAppQuery } from '@/lib/useAppQuery'
import { useAuth } from '@/context/AuthContext'
import { AgentRefusalBanner, AgentRefusalNotice, Avatar, PageSpinner } from '@/components/ui'
import { HEROES, heroImage } from '@/lib/heroes'
import { PLAYER_EXPERIENCE, TIMES, keysOf } from '@/lib/labels'
import { RANKS, RANK_IMAGES, TIERS, FOCUS_AREAS } from '@/lib/coachingRequest'

type Errors = Record<string, string>

function validate(rank: string, tier: string, hero: string, experience: string, times: string[], problems: string): Errors {
  const errors: Errors = {}
  if (!rank || (rank !== 'Unbekannt' && !tier)) errors.rank = 'Bitte Rang und Stufe wählen.'
  if (!hero) errors.hero = 'Bitte deinen Main-Hero wählen.'
  if (!experience) errors.experience = 'Bitte deine Spielerfahrung wählen.'
  if (times.length === 0) errors.time = 'Bitte mindestens eine Zeit wählen.'
  if (!problems) errors.problems = 'Bitte ein Thema wählen oder kurz beschreiben.'
  return errors
}

function toggle(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value]
}

function RequestSuccess() {
  return (
    <div className="content-grid request-success" role="status">
      <span className="success-check" aria-hidden="true">✓</span>
      <h1 className="section-title">Deine Anfrage ist drin.</h1>
      <p className="section-copy">Deine Anfrage liegt jetzt als Karte bei den Coaches in Discord, und unter Mein Coaching siehst du, wie es weitergeht.</p>
      <div className="flex flex-wrap justify-center gap-3"><Link to="/mein-coaching" className="btn-amber">Mein Coaching</Link><Link to="/so-laeufts" className="btn-ghost">So läuft’s</Link></div>
    </div>
  )
}

export default function CoachingRequestPage() {
  const { user, authError, login, isLoading: authLoading } = useAuth()
  const [searchParams] = useSearchParams()
  const [rank, setRank] = useState('')
  const [tier, setTier] = useState('')
  const [hero, setHero] = useState('')
  const [heroSearch, setHeroSearch] = useState('')
  const [experience, setExperience] = useState('')
  const [times, setTimes] = useState<string[]>([])
  const [focus, setFocus] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [coachId, setCoachId] = useState(searchParams.get('coach') ?? '')
  const [attempted, setAttempted] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const { data: coaches, isError: coachesIsError, error: coachesError } = useAppQuery({ queryKey: ['coaches'], queryFn: () => coaching.listCoaches(), enabled: !!user })
  const activeCoaches = (coaches ?? []).filter((coach) => coach.status === 'active' || !coach.status)
  const problems = [...focus, notes.trim()].filter(Boolean).join('; ')
  const errors = validate(rank, tier, hero, experience, times, problems)
  const qc = useQueryClient()
  const submit = useMutation({
    mutationFn: (payload: CreateCoachingRequest) => coaching.createRequest(payload),
    onSuccess: () => {
      for (const queryKey of [['my-coaching'], ['coach-anfragen'], ['coach-summary'], ['leitung']]) qc.invalidateQueries({ queryKey })
    },
  })
  const invalid = (key: string) => attempted && !!errors[key]
  const describedBy = (key: string) => (invalid(key) ? `${key}-error` : undefined)
  const errorMessage = (key: string) => (invalid(key) ? <p id={`${key}-error`} className="request-error" role="alert">{errors[key]}</p> : null)
  const search = heroSearch.trim().toLocaleLowerCase('de')
  const heroes = HEROES.filter((item) => item.name.toLocaleLowerCase('de').includes(search))

  if (authLoading) return <PageSpinner />
  if (submit.isSuccess) return <RequestSuccess />

  return (
    <div className="request-page content-grid">
      <section className="request-intro">
        <h1 className="section-title">Coaching anfragen</h1>
        <p className="section-copy mt-4">Mit diesem Formular bittest du um ein kostenloses Coaching bei einem unserer Coaches.</p>
        <div className="request-intro-detail"><span aria-hidden="true">01</span><p>Du stellst die Anfrage.</p><span aria-hidden="true">02</span><p>Ein Coach meldet sich in Discord und stimmt den Termin mit dir ab.</p></div>
        <Link to="/so-laeufts" className="request-coaches-link">So läuft’s im Detail</Link>
      </section>
      {!user ? authError?.agent ? <div className="request-form"><AgentRefusalNotice error={authError} /></div> : <section className="request-form request-login">
        <h2>Coaching anfragen</h2><p>Melde dich mit Discord an, damit die Coaches deine Anfrage zuordnen können.</p>
        <button onClick={login} className="btn-amber">Mit Discord einloggen</button>
      </section> : <form ref={formRef} className="request-form" noValidate onSubmit={(event) => {
        event.preventDefault()
        if (submit.isPending) return
        setAttempted(true)
        if (Object.keys(errors).length) {
          requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
          return
        }
        submit.mutate({
          display_name: user.displayName,
          rank,
          subrank: rank === 'Unbekannt' ? undefined : tier,
          hero,
          current_problems: problems,
          experience_key: experience,
          time_keys: times,
          preferred_coach_id: coachId || undefined,
        })
      }}>
        <div className="request-user"><Avatar url={user.avatarUrl} name={user.displayName} size={38} /><div><strong>{user.displayName}</strong><span>Deine Coaching-Anfrage</span></div></div>
        <fieldset className="request-section"><legend>Dein Rang</legend>
          <p className="request-hint">Wähle deinen aktuellen Rang und die Stufe.</p>
          <div className="rank-grid" role="group" aria-label="Aktueller Rang" aria-describedby={describedBy('rank')}>
            {RANKS.map((name, index) => <button key={name} type="button" className={`rank-option${rank === name ? ' is-selected' : ''}`} aria-pressed={rank === name} aria-invalid={invalid('rank')} onClick={() => setRank(name)}>
              <img src={RANK_IMAGES[index]} alt="" loading="lazy" /><span>{name}</span>
            </button>)}
            <button type="button" className={`rank-option${rank === 'Unbekannt' ? ' is-selected' : ''}`} aria-pressed={rank === 'Unbekannt'} onClick={() => { setRank('Unbekannt'); setTier('') }}><span className="unknown-rank" aria-hidden="true">?</span><span>Noch kein Rang</span></button>
          </div>
          {rank && rank !== 'Unbekannt' && <div className="tier-row" role="group" aria-label="Rangstufe"><span>Stufe</span>{TIERS.map((value) => <button key={value} type="button" className={`choice-chip${tier === value ? ' is-selected' : ''}`} aria-pressed={tier === value} onClick={() => setTier(value)}>{value}</button>)}</div>}
          {errorMessage('rank')}
        </fieldset>
        <fieldset className="request-section"><legend>Dein Main-Hero</legend>
          <div className="profile-hero-toolbar">
            <label className="request-field hero-search"><span className="sr-only">Helden suchen</span><input type="search" value={heroSearch} onChange={(event) => setHeroSearch(event.target.value)} placeholder="Helden suchen" /></label>
            <span className="request-hint" aria-live="polite">{heroes.length} von {HEROES.length} Helden</span>
          </div>
          <div className="hero-grid profile-hero-grid" role="group" aria-label="Main-Hero" aria-describedby={describedBy('hero')}>
            {heroes.map((item) => <button type="button" key={item.slug} className={`hero-option${hero === item.name ? ' is-selected' : ''}`} aria-pressed={hero === item.name} aria-invalid={invalid('hero')} onClick={() => setHero(item.name)}>
              <img src={heroImage(item.name) ?? ''} alt="" loading="lazy" /><span>{item.name}</span>{hero === item.name && <b aria-hidden="true">✓</b>}
            </button>)}
          </div>
          {heroes.length === 0 && <p className="request-hint">Kein Held gefunden. Versuch einen anderen Namen.</p>}
          {hero && <p className="request-hint mt-2">Ausgewählt: <strong>{hero}</strong></p>}{errorMessage('hero')}
        </fieldset>
        <fieldset className="request-section" aria-describedby={describedBy('experience')}><legend>Deine Spielerfahrung</legend>
          <div className="choice-list">
            {keysOf(PLAYER_EXPERIENCE).map((key) => <label key={key} className="choice-option">
              <input type="radio" name="experience" value={key} checked={experience === key} aria-invalid={invalid('experience')} onChange={() => setExperience(key)} />
              <span>{PLAYER_EXPERIENCE[key]}</span>
            </label>)}
          </div>
          {errorMessage('experience')}
        </fieldset>
        <fieldset className="request-section" aria-describedby={describedBy('time')}><legend>Wann passt es dir?</legend>
          <p className="request-hint">Mehrere Antworten sind möglich. Den genauen Termin stimmt ihr später gemeinsam ab.</p>
          <div className="choice-list">
            {keysOf(TIMES).map((key) => <label key={key} className="choice-option">
              <input type="checkbox" value={key} checked={times.includes(key)} aria-invalid={invalid('time')} onChange={() => setTimes(toggle(times, key))} />
              <span>{TIMES[key]}</span>
            </label>)}
          </div>
          {errorMessage('time')}
        </fieldset>
        <fieldset className="request-section"><legend>Was willst du verbessern?</legend>
          <div className="choice-row">{FOCUS_AREAS.map((value) => <button type="button" key={value} className={`choice-chip${focus.includes(value) ? ' is-selected' : ''}`} aria-pressed={focus.includes(value)} aria-invalid={invalid('problems')} aria-describedby={describedBy('problems')} onClick={() => setFocus(toggle(focus, value))}>{value}</button>)}</div>
          <label className="request-field mt-4"><span>Noch etwas dazu? <small>Optional</small></span><textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Zum Beispiel eine Situation, in der du oft hängen bleibst" /></label>{errorMessage('problems')}
        </fieldset>
        <div className="request-section">
          {coachesIsError && isAgentError(coachesError) && (
            <div className="mb-3"><AgentRefusalBanner message={coachesError.message} /></div>
          )}
          <label className="request-field"><span>Wunschcoach <small>Optional</small></span>
          <select value={coachId} onChange={(event) => setCoachId(event.target.value)}>
            <option value="">Kein Wunsch, jeder Coach passt</option>
            {activeCoaches.map((coach) => <option key={coach.id} value={coach.id}>{coach.display_name}</option>)}
            {coachId && !activeCoaches.some((coach) => coach.id === coachId) && <option value={coachId}>Ausgewählter Coach</option>}
          </select>
        </label>
          <p className="request-hint mt-2">Dein Wunschcoach bekommt eine eigene Nachricht, außer er ist gerade im Urlaub oder gehört zur Leitung. Vorrang hat er nicht, übernehmen kann jeder Coach.</p>
        </div>
        <p className="request-hint">Steam musst du für die Anfrage nicht verknüpfen.</p>
        {submit.isError && <p className="request-error" role="alert">{apiErrorText(submit.error, 'Deine Anfrage konnte nicht gespeichert werden. Versuch es bitte erneut.')}</p>}
        <div className="request-actions"><Link to="/" className="btn-ghost">Abbrechen</Link><button type="submit" className="btn-amber" aria-disabled={submit.isPending} aria-busy={submit.isPending}>{submit.isPending ? 'Wird gesendet' : 'Anfrage senden'}<span aria-hidden="true">→</span></button></div>
      </form>}
    </div>
  )
}
