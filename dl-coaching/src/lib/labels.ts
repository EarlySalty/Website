export type LabelTable = Readonly<Record<string, string>>

export const PLAYER_EXPERIENCE: LabelTable = {
  neu: 'Neu (unter 50 Spiele)',
  fortgeschritten: 'Fortgeschritten (50 bis 300 Spiele)',
  erfahren: 'Erfahren (300 bis 1000 Spiele)',
  veteran: 'Veteran (über 1000 Spiele)',
}

export const COACH_EXPERIENCE: LabelTable = {
  einsteiger: 'Neu als Coach',
  einige: 'Einige Coachings gegeben',
  erfahren: 'Erfahrener Coach',
}

export const TIMES: LabelTable = {
  werktags_nachmittag: 'Werktags nachmittags',
  werktags_abend: 'Werktags abends',
  wochenende_tagsueber: 'Wochenende tagsüber',
  wochenende_abend: 'Wochenende abends',
  flexibel: 'Flexibel',
}

export const SESSION_STATUS: LabelTable = {
  active: 'Läuft',
  waiting_survey: 'Wartet auf Umfrage',
  completed: 'Abgeschlossen',
  survey_completed: 'Abgeschlossen',
  cancelled: 'Abgebrochen',
}

export const REQUEST_STATUS: LabelTable = {
  pending: 'Offen',
  analyzing: 'Offen',
  analyzed: 'Offen',
  matched: 'Angenommen',
  completed: 'Abgeschlossen',
  cancelled: 'Geschlossen',
  invalid: 'Ungültig',
}

export const MATCH_RESULT: LabelTable = {
  win: 'Sieg',
  loss: 'Niederlage',
  not_scored: 'Nicht gewertet',
}

export const APPOINTMENT_STATUS: LabelTable = {
  scheduled: 'Geplant',
  done: 'Erledigt',
  cancelled: 'Abgesagt',
}

export function label(table: LabelTable, key: string | null | undefined): string {
  if (!key) return ''
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key
}

export function labelList(table: LabelTable, keys: readonly string[] | null | undefined): string[] {
  return (keys ?? []).map((key) => label(table, key))
}

export function keysOf(table: LabelTable): string[] {
  return Object.keys(table)
}
