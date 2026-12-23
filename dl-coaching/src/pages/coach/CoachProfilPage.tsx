import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { coachingPlatform, type CoachSelf } from '@/api/client'
import { apiErrorText, isNotFound } from '@/lib/apiError'
import { useAppQuery } from '@/lib/useAppQuery'
import { RequireCoach } from '@/components/coaching/Guards'
import { EmptyState, PageIntro, PageSpinner, QueryNotice } from '@/components/ui'
import { dateOnly, validateProfileRanges } from '@/lib/coachProfile'
import { RANKS } from '@/lib/coachingRequest'
import { HEROES, heroImage } from '@/lib/heroes'
import { COACH_EXPERIENCE, TIMES, keysOf } from '@/lib/labels'

const TITLE = 'Mein Profil'
const PURPOSE = 'Hier pflegst du dein Coach-Profil, nach dem der Bot dir passende Anfragen vorschlägt.'
const NO_PROFILE_PURPOSE = 'Hier pflegt jeder Coach sein Coach-Profil, nach dem der Bot passende Anfragen vorschlägt.'

function toggle(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value]
}

function HeroPicker({ legend, hint, selected, onChange }: { legend: string; hint: string; selected: string[]; onChange: (next: string[]) => void }) {
  const [search, setSearch] = useState('')
  const heroes = HEROES.filter((hero) => hero.name.toLocaleLowerCase('de').includes(search.trim().toLocaleLowerCase('de')))
  return (
    <fieldset className="request-section">
      <legend>{legend}</legend>
      <p className="request-hint">{hint}</p>
      <div className="profile-hero-toolbar">
        <label className="request-field hero-search"><span className="sr-only">{legend} suchen</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Helden suchen" /></label>
        <span className="request-hint" aria-live="polite">{heroes.length} von {HEROES.length} Helden · {selected.length} ausgewählt</span>
      </div>
      <div className="hero-grid profile-hero-grid" role="group" aria-label={legend}>
        {heroes.map((hero) => {
          const active = selected.includes(hero.name)
          return (
            <button type="button" key={hero.slug} className={`hero-option${active ? ' is-selected' : ''}`} aria-pressed={active} onClick={() => onChange(toggle(selected, hero.name))}>
              <img src={heroImage(hero.name) ?? ''} alt="" loading="lazy" /><span>{hero.name}</span>{active && <b aria-hidden="true">✓</b>}
            </button>
          )
        })}
      </div>
      {heroes.length === 0 && <p className="request-hint mt-2">Keine passenden Helden gefunden.</p>}
      {selected.length > 0 && <p className="request-hint mt-2">Ausgewählt: <strong>{selected.join(', ')}</strong></p>}
    </fieldset>
  )
}

function ProfileForm({ me }: { me: CoachSelf }) {
  const qc = useQueryClient()
  const [bio, setBio] = useState(me.bio ?? '')
  const [specialties, setSpecialties] = useState((me.specialties ?? []).join(', '))
  const [twitch, setTwitch] = useState(me.twitch_url ?? '')
  const [mainHeroes, setMainHeroes] = useState<string[]>(me.main_heroes ?? [])
  const [wantedHeroes, setWantedHeroes] = useState<string[]>(me.wanted_heroes ?? [])
  const [rankMin, setRankMin] = useState(me.rank_min ?? '')
  const [rankMax, setRankMax] = useState(me.rank_max ?? '')
  const [experience, setExperience] = useState(me.coach_experience ?? '')
  const [times, setTimes] = useState<string[]>(me.time_keys ?? [])
  const [vacationFrom, setVacationFrom] = useState(dateOnly(me.vacation_from))
  const [vacationUntil, setVacationUntil] = useState(dateOnly(me.vacation_until))
  const [attempted, setAttempted] = useState(false)
  const errors = validateProfileRanges({ rankMin, rankMax, vacationFrom, vacationUntil })
  const save = useMutation({
    mutationFn: () => coachingPlatform.updateCoachMe({
      bio: bio.trim(),
      specialties: specialties.split(',').map((s) => s.trim()).filter(Boolean),
      twitch_url: twitch.trim(),
      main_heroes: mainHeroes,
      wanted_heroes: wantedHeroes,
      rank_min: rankMin || null,
      rank_max: rankMax || null,
      coach_experience: experience || null,
      time_keys: times,
      vacation_from: vacationFrom || null,
      vacation_until: vacationUntil || null,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coach-me'] })
      qc.invalidateQueries({ queryKey: ['coach-summary'] })
      qc.invalidateQueries({ queryKey: ['coaches'] })
    },
  })
  const invalid = (key: string) => attempted && !!errors[key]
  const errorMessage = (key: string) => (invalid(key) ? <p id={`${key}-error`} className="request-error" role="alert">{errors[key]}</p> : null)

  return (
    <form className="request-form !max-w-none" noValidate onSubmit={(event) => {
      event.preventDefault()
      setAttempted(true)
      if (Object.keys(errors).length === 0) save.mutate()
    }}>
      <div className="request-section">
        <label className="request-field"><span>Über dich <small>Steht in deinem öffentlichen Profil</small></span>
          <textarea rows={4} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Wer bist du, was coachst du gern, was bringst du mit" />
        </label>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label className="request-field"><span>Schwerpunkte <small>Mit Komma getrennt</small></span>
            <input value={specialties} onChange={(e) => setSpecialties(e.target.value)} placeholder="Laning, Macro, Farming" />
          </label>
          <label className="request-field"><span>Twitch-Link <small>Optional</small></span>
            <input value={twitch} onChange={(e) => setTwitch(e.target.value)} placeholder="https://twitch.tv/deinname" />
          </label>
        </div>
      </div>
      <HeroPicker legend="Main Heroes" hint="Helden, die du selbst am besten spielst." selected={mainHeroes} onChange={setMainHeroes} />
      <HeroPicker legend="Wunsch-Helden" hint="Helden, zu denen du gern Anfragen bekommst." selected={wantedHeroes} onChange={setWantedHeroes} />
      <fieldset className="request-section" aria-describedby={invalid('rank') ? 'rank-error' : undefined}><legend>Rangbereich</legend>
        <p className="request-hint">Anfragen aus diesem Bereich schlägt dir der Bot vor.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="request-field"><span>Niedrigster Rang</span>
            <select value={rankMin} onChange={(e) => setRankMin(e.target.value)} aria-invalid={invalid('rank')}>
              <option value="">Keine Angabe</option>
              {RANKS.map((rank) => <option key={rank} value={rank}>{rank}</option>)}
            </select>
          </label>
          <label className="request-field"><span>Höchster Rang</span>
            <select value={rankMax} onChange={(e) => setRankMax(e.target.value)} aria-invalid={invalid('rank')}>
              <option value="">Keine Angabe</option>
              {RANKS.map((rank) => <option key={rank} value={rank}>{rank}</option>)}
            </select>
          </label>
        </div>
        {errorMessage('rank')}
      </fieldset>
      <fieldset className="request-section"><legend>Deine Erfahrung als Coach</legend>
        <div className="choice-list">
          {keysOf(COACH_EXPERIENCE).map((key) => <label key={key} className="choice-option">
            <input type="radio" name="coach-experience" value={key} checked={experience === key} onChange={() => setExperience(key)} />
            <span>{COACH_EXPERIENCE[key]}</span>
          </label>)}
        </div>
      </fieldset>
      <fieldset className="request-section"><legend>Wann kannst du coachen?</legend>
        <div className="choice-list">
          {keysOf(TIMES).map((key) => <label key={key} className="choice-option">
            <input type="checkbox" value={key} checked={times.includes(key)} onChange={() => setTimes(toggle(times, key))} />
            <span>{TIMES[key]}</span>
          </label>)}
        </div>
      </fieldset>
      <fieldset className="request-section" aria-describedby={invalid('vacation') ? 'vacation-error' : undefined}><legend>Urlaub</legend>
        <p className="request-hint">In dieser Zeit bekommst du keine Vorschläge und keine Zuweisungen. Deinen Urlaub sehen nur du und die Leitung.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="request-field"><span>Von</span>
            <input type="date" value={vacationFrom} onChange={(e) => setVacationFrom(e.target.value)} aria-invalid={invalid('vacation')} />
          </label>
          <label className="request-field"><span>Bis</span>
            <input type="date" value={vacationUntil} min={vacationFrom || undefined} onChange={(e) => setVacationUntil(e.target.value)} aria-invalid={invalid('vacation')} />
          </label>
        </div>
        {(vacationFrom || vacationUntil) && <button type="button" className="btn-ghost mt-3 !text-xs" onClick={() => { setVacationFrom(''); setVacationUntil('') }}>Urlaub entfernen</button>}
        {errorMessage('vacation')}
      </fieldset>
      {save.isError && <p className="request-error" role="alert">{apiErrorText(save.error, 'Dein Profil konnte nicht gespeichert werden. Bitte erneut versuchen.')}</p>}
      {save.isSuccess && <p className="request-hint" role="status" style={{ color: 'var(--green)' }}>Dein Profil ist gespeichert.</p>}
      <div className="request-actions"><button type="submit" className="btn-amber" aria-busy={save.isPending} disabled={save.isPending}>{save.isPending ? 'Wird gespeichert' : 'Profil speichern'}</button></div>
    </form>
  )
}

function CoachProfil() {
  const profile = useAppQuery({ queryKey: ['coach-me'], queryFn: () => coachingPlatform.coachMe(), retry: false })
  const me = profile.data
  const noProfile = !me && isNotFound(profile.error)
  const notice = <QueryNotice queries={[profile]} message="Dein Profil konnte nicht geladen werden." />
  if (profile.isPending) return <PageSpinner />
  if (!me && !noProfile) return <div className="content-grid py-16">{notice}</div>
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={noProfile ? NO_PROFILE_PURPOSE : PURPOSE} />
      {me ? <>{notice}<ProfileForm me={me} /></> : <EmptyState title="Kein Coach-Profil" copy="Für dein Konto ist kein Coach eingetragen. Ein Profil gibt es erst, wenn du als Coach aufgenommen bist." />}
    </div>
  )
}

export default function CoachProfilPage() {
  return <RequireCoach title={TITLE} purpose={PURPOSE}><CoachProfil /></RequireCoach>
}
