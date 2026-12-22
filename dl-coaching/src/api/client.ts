import type { User } from '@/types'
import type { ScrimCommandCenter } from '@/lib/commandCenter'
import { parseErrorBody } from '@/lib/errorText'

export type { ScrimCommandCenter }

const BASE = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api`

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly agent = false,
    readonly code: string | null = null,
    readonly category: string | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export async function parseErrorResponse(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => null)
  const parsed = parseErrorBody(body)
  return new ApiError(parsed.detail, res.status, parsed.agent, parsed.code, parsed.category)
}

export const readSignal = () => AbortSignal.timeout(12_000)

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    signal: options?.method ? undefined : readSignal(),
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  })
  if (!res.ok) {
    throw await parseErrorResponse(res)
  }
  return res.json()
}

export const auth = {
  me: () => request<{ user: User | null }>('/auth/me'),
  logout: () => request('/auth/logout', { method: 'POST' }),
}

export interface CoachProfile {
  id: string
  display_name: string
  discord_username: string
  avatar_url: string | null
  bio: string | null
  specialties: string[]
  availability: Record<string, string>
  status: string
  avg_rating: number
  total_reviews: number
  total_sessions: number
  twitch_url?: string | null
  main_heroes?: string[]
  wanted_heroes?: string[]
  rank_min?: string | null
  rank_max?: string | null
  coach_experience?: string | null
  time_keys?: string[]
  completed_sessions?: number
}

export interface CoachReview {
  id: string
  coach_id: string
  user_display_name: string
  rating: number
  feedback_text: string | null
  improved_areas: string | null
  created_at: string
}

export interface CoachApplication {
  discord_user_id: number
  discord_username: string
  display_name: string
  application_text: string
  experience_text: string
  rank: string
  specialties: string[]
  availability: Record<string, string>
}

export interface CoachingRequest {
  id: string
  discord_username: string
  rank: string
  subrank: string
  hero: string | null
  games_played: string | null
  hours_played: string | null
  availability: string | null
  current_problems: string | null
  status: string
  created_at: string
}

export interface CreateCoachingRequest {
  display_name?: string
  rank: string
  subrank?: string
  hero?: string
  current_problems: string
  experience_key: string
  time_keys: string[]
  preferred_coach_id?: string
}

export const coaching = {
  listCoaches: (params?: { specialty?: string; min_rating?: number }) => {
    const query = new URLSearchParams(params as Record<string, string>).toString()
    return request<CoachProfile[]>(`/coaching/coaches${query ? `?${query}` : ''}`)
  },
  getCoach: (id: string) => request<CoachProfile>(`/coaching/coaches/${id}`),
  getCoachReviews: (id: string) => request<CoachReview[]>(`/coaching/coaches/${id}/reviews`),

  createProfile: (data: Partial<CoachProfile>) =>
    request<CoachProfile>('/coaching/coaches/profile', { method: 'POST', body: JSON.stringify(data) }),

  applyToBeCoach: (data: CoachApplication) =>
    request('/coaching/coaches/apply', { method: 'POST', body: JSON.stringify(data) }),

  listRequests: (status?: string) => {
    const query = status ? `?status=${status}` : ''
    return request<CoachingRequest[]>(`/coaching/requests${query}`)
  },
  createRequest: (data: CreateCoachingRequest) =>
    request<CoachingRequest>('/coaching/requests', { method: 'POST', body: JSON.stringify(data) }),
}

// Scrims

/** Struktur der Wochen-Verfügbarkeit — 1:1 zum Backend (serde). from/to = Minuten seit Mitternacht (0..1440). */
export type DayStatus = 'available' | 'unavailable' | 'unknown'

export interface DaySlot {
  status: DayStatus
  from: number | null
  to: number | null
}

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

export interface ScrimWindow {
  day: Weekday
  from: number
  to: number
}

export interface WeeklyAvailability {
  mon: DaySlot
  tue: DaySlot
  wed: DaySlot
  thu: DaySlot
  fri: DaySlot
  sat: DaySlot
  sun: DaySlot
}

export interface DayOverlap {
  available: number
  unavailable: number
  unknown: number
  window_from: number | null
  window_to: number | null
  full_squad: boolean
  unavailable_ids: number[]
  unknown_ids: number[]
}

export interface WeeklyOverlap {
  mon: DayOverlap
  tue: DayOverlap
  wed: DayOverlap
  thu: DayOverlap
  fri: DayOverlap
  sat: DayOverlap
  sun: DayOverlap
}

export interface ScrimParticipant {
  id: number
  display_name: string
  rank: string | null
  roles: string | null
  availability: string | null
  availability_slots: WeeklyAvailability
  availability_confirmed: boolean
  status: string
  source: string
}

export interface ScrimTeam {
  id: number
  name: string
  coach: string | null
  /** Snowflake als String — eine rohe Zahl sprengt JS-Zahlen. */
  discord_role_id: string | null
  /** Snowflake als String — eine rohe Zahl sprengt JS-Zahlen. */
  discord_channel_id: string | null
  /** Uebliche Spielzeit in Minuten seit Mitternacht; null = keine hinterlegt. Kein Wochentag — der wird pro Woche ausgehandelt. */
  default_from: number | null
  default_to: number | null
  /** Snowflake als String — eine rohe Zahl sprengt JS-Zahlen. */
  coach_discord_id: string | null
}

/** Auswaehlbarer Coach fuers Team-Dropdown (aktive Coaches mit Discord-Konto). */
export interface ScrimCoach {
  discord_user_id: string
  display_name: string
  avatar_url: string | null
}

export interface ScrimTeamMember {
  participant_id: number
  display_name: string
  role: string | null
  is_captain: boolean
  is_bench: boolean
}

export interface ScrimNextMatch {
  id: number
  opponent_team_name: string | null
  when_text: string | null
  scheduled_at: string | null
  status: string
}

export interface ScrimMeResponse {
  participant: ScrimParticipant | null
  team: ScrimTeam | null
  members: ScrimTeamMember[]
  next_match: ScrimNextMatch | null
}

export interface ScrimSignupRequest {
  rank?: string
  roles?: string
  availability?: string
  availability_slots?: WeeklyAvailability
}

export interface ScrimCreateTeamRequest {
  name: string
  coach?: string | null
  coach_discord_id?: string | null
  default_from?: number | null
  default_to?: number | null
}

/** Weggelassen = unveraendert, null = loeschen, Wert = setzen. */
export interface ScrimPatchTeamRequest {
  name?: string
  coach?: string | null
  coach_discord_id?: string | null
  default_from?: number | null
  default_to?: number | null
}

export interface ScrimAnnounceRequest {
  note?: string | null
}

export interface ScrimAnnounceResponse {
  message_id: string | null
  ok: boolean
  detail: string
}

/** Aus welchem Topf Kandidaten kommen: feste Teams aus dem Spieler-Pool, Einspringer von der Auswechselbank. */
export type ScrimPoolSource = 'players' | 'reserve'

export interface ScrimSuggestRosterRequest {
  window?: ScrimWindow | null
  size?: number
  pool?: ScrimPoolSource
}

export interface ScrimRosterSuggestionCandidate {
  participant_id: number
  display_name: string
  rank: string | null
  roles: string | null
  availability: string | null
  availability_slots: WeeklyAvailability
  availability_confirmed: boolean
  status: string
  source: string
  fit_minutes: number
  fit_ratio: number
}

export interface ScrimRosterSuggestResponse {
  team: ScrimTeam
  requested_size: number
  fit_count: number
  best_window: ScrimWindow | null
  candidates: ScrimRosterSuggestionCandidate[]
}

export interface ScrimPoolParticipant extends ScrimParticipant {
  discord_linked: boolean
  notes: string | null
  team: ScrimTeam | null
  role: string | null
  is_captain: boolean
  is_bench: boolean
}

export interface ScrimTeamBoardMember {
  participant_id: number
  display_name: string
  rank: string | null
  roles: string | null
  is_captain: boolean
  is_bench: boolean
  discord_linked: boolean
  availability_confirmed: boolean
  availability: WeeklyAvailability
  notes: string | null
}

export interface ScrimTeamBoardResponse {
  team: ScrimTeam
  members: ScrimTeamBoardMember[]
  overlap: WeeklyOverlap
}

export interface DiscordSyncStatus {
  ok: boolean
  detail: string
}

export interface ScrimParticipantPatchResponse extends ScrimPoolParticipant {
  discord_sync: DiscordSyncStatus
}

export interface ScrimDiscordResyncResponse {
  discord_sync: DiscordSyncStatus
}

export interface ScrimParticipantPatch {
  status?: string
  // number = Team zuweisen, null = aus Team entfernen, weggelassen = unverändert
  team_id?: number | null
  is_bench?: boolean
  is_captain?: boolean
  notes?: string
  rank?: string
  roles?: string
}

/** Aushilfe bestätigen: Team-Rolle für diese Session, Auswechselspieler-Status bleibt. */
export interface ScrimSubstituteRequest {
  participant_id: number
  window: ScrimWindow
}

export interface ScrimSubstituteResponse {
  participant: ScrimPoolParticipant
  discord_sync: DiscordSyncStatus
  dm: DiscordSyncStatus
}

export const scrims = {
  /**
   * Orga-Lagebild in einem Aufruf. Existiert nur im Proxy-Modus (SCRIM_BACKEND_MODE=proxy) —
   * der Legacy-Router mountet diese Route nicht und antwortet mit 404.
   */
  commandCenter: () => request<ScrimCommandCenter>('/scrim/command-center'),
  me: () => request<ScrimMeResponse>('/scrim/me'),
  signup: (data: ScrimSignupRequest) =>
    request<ScrimParticipant>('/scrim/signup', { method: 'POST', body: JSON.stringify(data) }),
  setAvailability: (data: WeeklyAvailability) =>
    request<ScrimParticipant>('/scrim/me/availability', { method: 'PUT', body: JSON.stringify(data) }),
  teams: () => request<ScrimTeam[]>('/scrim/teams'),
  coaches: () => request<ScrimCoach[]>('/scrim/coaches'),
  createTeam: (data: ScrimCreateTeamRequest) =>
    request<ScrimTeam>('/scrim/teams', { method: 'POST', body: JSON.stringify(data) }),
  patchTeam: (id: number, data: ScrimPatchTeamRequest) =>
    request<ScrimTeam>(`/scrim/teams/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  announceTeam: (id: number, data: ScrimAnnounceRequest) =>
    request<ScrimAnnounceResponse>(`/scrim/teams/${id}/announce`, { method: 'POST', body: JSON.stringify(data) }),
  teamBoard: (id: number) => request<ScrimTeamBoardResponse>(`/scrim/teams/${id}/board`),
  suggestRoster: (id: number, data: ScrimSuggestRosterRequest) =>
    request<ScrimRosterSuggestResponse>(`/scrim/teams/${id}/suggest`, { method: 'POST', body: JSON.stringify(data) }),
  confirmSubstitute: (teamId: number, data: ScrimSubstituteRequest) =>
    request<ScrimSubstituteResponse>(`/scrim/teams/${teamId}/substitute`, { method: 'POST', body: JSON.stringify(data) }),
  pool: (status?: string) => {
    const query = status ? `?${new URLSearchParams({ status }).toString()}` : ''
    return request<ScrimPoolParticipant[]>(`/scrim/pool${query}`)
  },
  updateParticipant: (id: number, data: ScrimParticipantPatch) =>
    request<ScrimParticipantPatchResponse>(`/scrim/participants/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  resyncDiscord: (id: number) =>
    request<ScrimDiscordResyncResponse>(`/scrim/participants/${id}/resync-discord`, { method: 'POST' }),
}

export interface CoacheeListItem {
  id: string | null
  profile_missing?: true
  discord_username: string | null
  display_name: string | null
  rank: string | null
  current_focus: string | null
  open_goals: number
  sessions: number
}

export interface CoacheeProfile {
  id: string
  discord_user_id: number
  discord_username: string | null
  display_name: string | null
  rank: string | null
  main_heroes_json: string | null
  current_focus: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface Milestone {
  id: string
  goal_id: string
  title: string
  description: string | null
  achieved: number
  achieved_at: string | null
  sort_order: number
  created_at: string
}

export interface Goal {
  id: string
  coachee_id: string
  coach_id: string | null
  session_id: string | null
  title: string
  description: string | null
  status: 'open' | 'active' | 'done' | 'dropped'
  sort_order: number
  target_date: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
  milestones: Milestone[]
}

export interface SessionNote {
  id: string
  session_id: string | null
  coachee_id: string
  coach_id: string | null
  content: string
  visibility: 'coach_only' | 'shared_with_user'
  created_at: string
  updated_at: string
  is_own?: boolean
}

export interface PlatformSession {
  id?: string
  request_id?: string
  coach_id?: string | null
  coachee_id?: string | null
  discord_user_id?: number
  discord_username?: string | null
  status: string
  started_at: string | null
  completed_at: string | null
  created_at?: string | null
  coach_display: string | null
}

export interface MyRequest {
  id: string
  bot_request_id: number | null
  status: string
  hero: string | null
  rank: string | null
  created_at: string
  coach_display: string | null
  thread_url: string | null
}

export interface Appointment {
  id: string
  coach_id: string | null
  coachee_id: string | null
  scheduled_at: string
  duration_minutes: number
  title: string | null
  note: string | null
  status: 'scheduled' | 'done' | 'cancelled' | string
  coachee_display?: string | null
  coach_display?: string | null
  created_at?: string
  updated_at?: string
}

export interface CoachOnboarding {
  profile_complete: boolean
  heroes_set: boolean
  ranks_set: boolean
  experience_set: boolean
  times_set: boolean
}

export interface CoachProfileFields {
  main_heroes: string[]
  wanted_heroes: string[]
  rank_min: string | null
  rank_max: string | null
  coach_experience: string | null
  time_keys: string[]
  vacation_from: string | null
  vacation_until: string | null
}

export interface CoachSelf extends Partial<CoachProfileFields> {
  id: string
  display_name: string | null
  discord_username: string | null
  avatar_url: string | null
  bio: string | null
  specialties: string[]
  twitch_url: string | null
  status: string
  avg_rating: number
  total_reviews: number
  total_sessions: number
  profile_complete?: boolean
  onboarding?: CoachOnboarding
}

export interface CoachSelfPatch extends Partial<CoachProfileFields> {
  bio?: string
  specialties?: string[]
  twitch_url?: string
}

export interface CoachSummary {
  suggestions: number
  claimed: number
  no_time: number
  no_reaction: number
  assignments: number
  releases: number
  completions: number
  completions_with_takeaways: number
  active_coachings: number
  profile_complete: boolean
  on_vacation: boolean
  can_author: boolean
}

export interface CoachCoaching {
  session_id: string
  coachee_id: string | null
  player_display: string | null
  status: string
  started_at: string | null
  completed_at: string | null
  created_at: string | null
  has_takeaways: boolean
  thread_url: string | null
}

export interface CoachingRequestInfo {
  bot_request_id: number | null
  hero: string | null
  rank: string | null
  experience_key: string | null
  time_keys: string[]
  current_problems: string | null
  steam_linked: boolean
}

export interface CoachProtocol {
  id: string
  session_id: string | null
  content: string | null
  created_at: string | null
  coach_display: string | null
}

export interface CoachCoachingDetail {
  session: CoachCoaching
  player: { coachee_id: string | null; display_name: string | null; rank: string | null; current_focus: string | null; profile_missing?: true }
  request: CoachingRequestInfo | null
  takeaways: SessionNote[]
  goals: Goal[]
  protocols: CoachProtocol[]
  thread_url: string | null
}

export interface OpenRequest {
  bot_request_id: number | null
  created_at: string
  hero: string | null
  rank: string | null
  experience_key: string | null
  time_keys: string[]
  current_problems: string | null
  wish_coach_display: string | null
  steam_linked: boolean
  no_time: string[]
  card_url: string | null
}

export interface PrecheckMatch {
  hero: string
  result: string
  kda: string
  duration_s: number
  played_at: string
}

export interface Precheck {
  available: boolean
  summary?: { matches: number; win_rate: number; avg_kda: string; top_heroes: string[] } | null
  matches?: PrecheckMatch[]
}

export interface LeitungCoachRow {
  coach_id: string
  display_name: string | null
  suggestions: number
  claimed: number
  no_time: number
  no_reaction: number
  assignments: number
  releases: number
  completions: number
  completions_with_takeaways: number
  profile_complete: boolean
  vacation_from: string | null
  vacation_until: string | null
}

export interface Leitung {
  heads: {
    open_requests: number
    oldest_open_at: string | null
    median_claim_hours: number | null
    assignment_share: number | null
    takeaway_share: number | null
  }
  coaches: LeitungCoachRow[]
}

export interface CoacheeDetail {
  profile: CoacheeProfile
  goals: Goal[]
  notes: SessionNote[]
  sessions: PlatformSession[]
  appointments?: Appointment[]
}

export interface MyCoaching {
  profile: CoacheeProfile | null
  requests?: MyRequest[]
  goals: Goal[]
  notes: SessionNote[]
  sessions: PlatformSession[]
  appointments?: Appointment[]
}

export const coachingPlatform = {
  listCoachees: () => request<{ coachees: CoacheeListItem[] }>('/coaching/platform/coachees'),
  getCoachee: (id: string) => request<CoacheeDetail>(`/coaching/platform/coachees/${id}`),
  updateCoachee: (
    id: string,
    data: Partial<Pick<CoacheeProfile, 'display_name' | 'rank' | 'main_heroes_json' | 'current_focus' | 'notes'>>
  ) => request(`/coaching/platform/coachees/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  createGoal: (coacheeId: string, data: { title: string; description?: string; target_date?: string; session_id?: string }) =>
    request<{ id: string }>(`/coaching/platform/coachees/${coacheeId}/goals`, { method: 'POST', body: JSON.stringify(data) }),
  updateGoal: (goalId: string, data: { title?: string; description?: string; status?: string; sort_order?: number; target_date?: string }) =>
    request(`/coaching/platform/goals/${goalId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteGoal: (goalId: string) => request(`/coaching/platform/goals/${goalId}`, { method: 'DELETE' }),

  createMilestone: (goalId: string, data: { title: string; description?: string }) =>
    request<{ id: string }>(`/coaching/platform/goals/${goalId}/milestones`, { method: 'POST', body: JSON.stringify(data) }),
  updateMilestone: (milestoneId: string, data: { title?: string; achieved?: boolean; sort_order?: number }) =>
    request(`/coaching/platform/milestones/${milestoneId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteMilestone: (milestoneId: string) => request(`/coaching/platform/milestones/${milestoneId}`, { method: 'DELETE' }),

  listAppointments: (scope: 'mine' | 'all' = 'mine') =>
    request<{ appointments: Appointment[] }>(`/coaching/platform/appointments?scope=${scope}`),
  createAppointment: (data: { coachee_id: string; scheduled_at: string; duration_minutes?: number; title?: string; note?: string }) =>
    request<{ id: string }>('/coaching/platform/appointments', { method: 'POST', body: JSON.stringify(data) }),
  updateAppointment: (id: string, data: { scheduled_at?: string; duration_minutes?: number; title?: string; note?: string; status?: string }) =>
    request(`/coaching/platform/appointments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  coachMe: () => request<CoachSelf>('/coaching/platform/coaches/me'),
  updateCoachMe: (data: CoachSelfPatch) =>
    request<CoachSelf>('/coaching/platform/coaches/me', { method: 'PATCH', body: JSON.stringify(data) }),
  coachSummary: () => request<CoachSummary>('/coaching/platform/coach/summary'),
  coachCoachings: () => request<CoachCoaching[]>('/coaching/platform/coach/coachings'),
  coachCoaching: (sessionId: string) =>
    request<CoachCoachingDetail>(`/coaching/platform/coach/coachings/${encodeURIComponent(sessionId)}`),
  openRequests: () => request<OpenRequest[]>('/coaching/platform/coach/anfragen'),
  precheck: (botRequestId: number) =>
    request<Precheck>(`/coaching/platform/requests/${botRequestId}/precheck`),
  leitung: () => request<Leitung>('/coaching/platform/leitung'),

  createNote: (coacheeId: string, data: { content: string; visibility?: string; session_id?: string }) =>
    request<{ id: string }>(`/coaching/platform/coachees/${coacheeId}/notes`, { method: 'POST', body: JSON.stringify(data) }),
  updateNote: (noteId: string, data: { content?: string; visibility?: string }) =>
    request(`/coaching/platform/notes/${noteId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteNote: (noteId: string) => request(`/coaching/platform/notes/${noteId}`, { method: 'DELETE' }),

  me: () => request<MyCoaching>('/coaching/platform/me'),
  deleteMyNote: (noteId: string) =>
    request(`/coaching/platform/me/notes/${encodeURIComponent(noteId)}`, { method: 'DELETE' }),
}
