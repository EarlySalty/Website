import { COUNTED, FACTS, INTERVALS, MATCHES, GAP, LOOKAHEAD, FRAGEN } from './data.js'

const format = (digits) => {
  const nf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return (n) => nf.format(n)
}
export const n0 = format(0)
export const d1 = format(1)

export const share = (id) => (100 * COUNTED[id].hits) / COUNTED[id].total
const pct = (id) => d1(share(id))

export const STAGES = [
  { id: 'alt', key: 'old', name: 'Alte Regeln' },
  { id: 'modell', key: 'm0', name: 'Modell' },
  { id: 'vorschau', key: 'm15', name: 'Modell + 1,5 s Vorschau' },
]

const perStage = Object.fromEntries(STAGES.flatMap(({ id, key }) => [
  [`bild-${id}`, pct(`real_${key}_kill_screen`)],
  [`zeuge-${id}`, pct(`real_${key}_killer_vis`)],
  [`treffer-${id}`, n0(COUNTED[`real_${key}_kill_screen`].hits)],
  [`sauber-${id}`, pct(`real_unseen_${key}_kill_screen`)],
  [`schnitte-${id}`, d1(FACTS[`real_${key}_cuts`])],
]))

const total = COUNTED.real_old_kill_screen.total
const intervalText = (id) => INTERVALS[id].map(n0)
const [modelLow, modelHigh] = intervalText('real_gain_model_only_kill_screen')
const [lookLow, lookHigh] = intervalText('real_gain_lookahead_only_kill_screen')

export const FILL = {
  ...perStage,
  kills: n0(total),
  matches: n0(MATCHES.length),
  'matches-training': n0(FACTS.overlap_real10),
  'matches-sauber': n0(MATCHES.length - FACTS.overlap_real10),
  'kills-sauber': n0(COUNTED.real_unseen_old_kill_screen.total),
  'verpasst-alt': n0(total - COUNTED.real_old_kill_screen.hits),
  'verpasst-vorschau': n0(total - COUNTED.real_m15_kill_screen.hits),
  'plus-modell-von': modelLow,
  'plus-modell-bis': modelHigh,
  'plus-vorschau-von': lookLow,
  'plus-vorschau-bis': lookHigh,
  'kampf-vorschau': pct('real_m15_same_fight'),
  puffer: d1(LOOKAHEAD[3].sekunden),
  eingaben: n0(FACTS.model_inputs),
  baeume: n0(FACTS.model_trees),
  kilobyte: n0(FACTS.model_size / 1000),
  minuten: n0(FACTS.train_minutes),
  'training-matches': n0(FACTS.train_matches),
  'training-zeilen': n0(FACTS.train_rows / 1e6),
  'training-niedrig': n0(FACTS.low_matches),
  'training-niedrig-anteil': d1(FACTS.low_share),
  fragen: n0(FRAGEN.gesamt),
  'fragen-zeit': n0(FRAGEN.zeilen[0].anzahl),
  'urne-fragen': n0(FACTS.urn_unused),
  'sim-matches': n0(FACTS.test_matches),
  'sim-kills': n0(FACTS.test_kills),
  'sim-null': d1(LOOKAHEAD[0].wert),
  'sim-halb': d1(LOOKAHEAD[1].wert),
  'sim-voll': d1(LOOKAHEAD[3].wert),
  'sim-zeuge': d1(FACTS['sim_la_1.5_killer_vis']),
  'sim-zweit': d1(FACTS.sim_modelb),
  'sim-zweit-zeuge': d1(FACTS.sim_modelb_killer_vis),
  'gap-zeuge-echt': d1(GAP[1].echt),
  'gap-punkte': n0(FACTS.gap_kill_screen),
  'gap-zeuge-punkte': n0(FACTS.gap_killer_vis),
  'gap-ziel': d1(FACTS.sim_target_points),
  'alt-training': n0(FACTS.old_model_train_matches),
  'alt-doppelt': n0(FACTS.overlap_old_model_375),
  'split-match': n0(FACTS.split_splits),
  'split-zeit': n0(FACTS.split_time),
  'split-gesamt': n0(FACTS.split_total),
  'split-extra': n0(FACTS.split_extra_total),
  'split-extra-match': d1(FACTS.split_extra),
  wegwurf: n0(FACTS.cell_bug),
  varianten: n0(FACTS.variants_reused),
  'abstimm-matches': n0(FACTS.tuning_matches),
  fenster: n0(FACTS.archive_window),
}
