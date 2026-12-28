import { FACTS, LIMITS, CHARTS } from './data.js'

const formatter = (min, max = min) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: min, maximumFractionDigits: max })
const F0 = formatter(0)
const F1 = formatter(1)
const F2 = formatter(2)
const F3 = formatter(3)
const F4 = formatter(4)

const clean = (text) => text.replace('-', '−')
export const int = (n) => clean(F0.format(n))
export const dec1 = (n) => clean(F1.format(n))
export const dec2 = (n) => clean(F2.format(n))
export const dec3 = (n) => clean(F3.format(n))
export const dec4 = (n) => clean(F4.format(n))
export const signed = (n, format = dec2) => `${n > 0 ? '+' : ''}${format(n)}`

const value = (id) => FACTS[id].value
const [low, high] = [0, 1]
const bound = (id, side) => FACTS[id].interval[side]
const pair = (id) => value(id).match(/[\d.]+/g).map(Number)
const example = (item) => CHARTS.examples.find((row) => row.item === item)
const price = (souls) => CHARTS.price.find((row) => row.price === souls)
const biasLimits = CHARTS.bias.map((row) => row.upper_limit)

export const FILL = {
  broken: signed(value('broken_338')),
  brokenShort: signed(value('broken_338'), dec1),
  brokenN: int(FACTS.broken_338.n),
  brokenLow: dec1(bound('broken_338', low)),
  brokenHigh: dec1(bound('broken_338', high)),
  counterSum: dec1(LIMITS.counter_sum),
  broken165: signed(value('broken_165')),
  broken165N: int(FACTS.broken_165.n),
  trainMatches: int(value('corpus_train_matches')),
  trainDecisions: int(value('corpus_train_decisions')),
  validationMatches: int(value('corpus_validation_matches')),
  testMatches: int(value('corpus_test_matches')),
  testDecisions: int(FACTS.leak_v11_auc.n),
  recentShare: dec1(value('corpus_recent_share')),
  features: int(LIMITS.features),
  tier800: signed(price(800).raw_gap),
  tier1600: signed(price(1600).raw_gap),
  tier3200: signed(price(3200).raw_gap),
  tier6400: signed(price(6400).raw_gap),
  tier6400History: signed(CHARTS.priceHistory.at(-1).raw_gap),
  tier6400AllRanks: signed(CHARTS.priceAllRanks.at(-1).raw_gap),
  metalGap: signed(example('Metal Skin').raw_gap),
  metalWinrate: dec2(example('Metal Skin').win_rate),
  metalBuys: int(example('Metal Skin').buys),
  leakAuc: dec2(value('leak_v1_auc')),
  leakN: int(FACTS.leak_v1_auc.n),
  fixedAuc: dec2(value('leak_v11_auc')),
  parity: dec3(value('gate_parity_test')),
  parityLow: dec2(LIMITS.parity_low),
  parityHigh: dec2(LIMITS.parity_high),
  trendZ: dec3(value('gate_pre_z_test')),
  zLimit: dec2(LIMITS.pre_z),
  trendB: dec3(value('gate_pre_b_test')),
  trendBLimit: dec3(LIMITS.pre_b),
  coverage: dec1(value('gate_cov_test')),
  coverageLimit: dec1(LIMITS.cov),
  precision: dec3(value('gate_se')),
  precisionLimit: dec3(LIMITS.se),
  accountZ: dec3(value('gate_account')),
  cellsTrend: int(value('cells_pre')),
  cellsAccount: int(value('cells_acc')),
  cellsAll: int(FACTS.cells_pre.n),
  cellsChance: int(LIMITS.chance_cells),
  strongHit: int(pair('rep_v20_global_strong')[0]),
  strongAll: int(pair('rep_v20_global_strong')[1]),
  strongShare: dec1(CHARTS.agreement[0].observed),
  strongLow: dec1(bound('rep_v20_global_strong', low)),
  strongHigh: dec1(bound('rep_v20_global_strong', high)),
  allShare: dec1(value('rep_v20_global_sign')),
  allItems: int(FACTS.rep_v20_global_sign.n),
  expectedAll: dec1(value('rep_expected_all')),
  heroOnly: dec1(value('rep_v20_hero_minus_global_sign')),
  novaTrain: signed(value('nova_v20_train')),
  novaTrainN: int(FACTS.nova_v20_train.n),
  novaTest: signed(value('nova_v20_test')),
  novaTestN: int(FACTS.nova_v20_test.n),
  novaLow: signed(bound('nova_v20_test', low)),
  novaHigh: signed(bound('nova_v20_test', high)),
  emblem: signed(value('emblem_test')),
  emblemN: int(FACTS.emblem_test.n),
  emblemLow: signed(bound('emblem_test', low)),
  emblemHigh: signed(bound('emblem_test', high)),
  emblemTrain: signed(LIMITS.emblem_train),
  emblemHeroes: int(LIMITS.emblem_heroes),
  emblemHeroesAll: int(LIMITS.emblem_heroes_all),
  betaV1: int(value('beta_v1')),
  betaV11: int(value('beta_v11')),
  betaV12: int(value('beta_v12')),
  betaNow: int(value('beta_v13')),
  hitWithout: dec2(pair('beta_v20_top1')[0]),
  hitWith: dec2(pair('beta_v20_top1')[1]),
  hitN: int(FACTS.beta_v20_top1.n),
  errorLinear: dec3(value('progress_ga_lin')),
  errorNeural: dec3(value('progress_v20')),
  v21Best: dec1(value('v21_best')),
  v21Target: int(LIMITS.v21_target),
  v21NeuralLow: dec2(pair('v21_neural')[0]),
  v21NeuralHigh: dec2(pair('v21_neural')[1]),
  v21NeuralTarget: dec2(LIMITS.v21_neural_target),
  gooseShare: dec1(value('goose_share')),
  gooseWithout: dec2(value('gate_without_goose')),
  gooseEffect: dec2(value('gate_effect_without_goose')),
  biasLow: dec4(Math.min(...biasLimits)),
  biasHigh: dec4(Math.max(...biasLimits)),
  biasLimit: dec4(LIMITS.bias_limit),
}

const gapStats = (item) => {
  const row = example(item)
  return [
    ['Preis', `${int(row.price)} Souls`],
    ['Käufe', int(row.buys)],
    ['Winrate der Käufer', `${dec2(row.win_rate)} %`],
    ['Roher Abstand', `${signed(row.raw_gap)} Punkte`],
  ]
}

export const TRAP = 'f'
export const FACT = 'w'

export const QUIZ = [
  {
    item: 'Frenzy', stats: gapStats('Frenzy'), answer: TRAP,
    claim: 'Frenzy ist nachweislich ein starkes Item.',
    why: 'Der Abstand zeigt nur, wer nach dem Kauf öfter gewonnen hat. Ob Frenzy geholfen hat oder die Partie schon gut lief, trennt diese Zahl nicht.',
  },
  {
    item: 'Items für 6.400 Souls', answer: TRAP,
    stats: [['Items', int(price(6400).items)], ['Mittlerer roher Abstand', `${FILL.tier6400} Punkte`]],
    claim: 'Teure Items gewinnen Matches.',
    why: 'Zur teuersten Stufe passt auch die umgekehrte Geschichte: Wer vorne liegt, kann sie sich eher leisten. Die Tabelle allein entscheidet das nicht.',
  },
  {
    item: 'Metal Skin', stats: gapStats('Metal Skin'), answer: FACT,
    claim: 'Wer Metal Skin gekauft hat, hat in diesen Daten seltener gewonnen.',
    why: 'Als Beobachtung stimmt das. Eine Schwäche des Items belegt es nicht: Metal Skin ist eine Reaktion auf Gefahr, die beim Kauf schon da war.',
  },
  {
    item: 'Colossus', answer: TRAP,
    stats: [...gapStats('Colossus'), ['Gegen Items zum gleichen Preis', `${signed(example('Colossus').same_price)} Punkte`]],
    claim: 'Selbst gegen gleich teure Items liegt Colossus vorne. Damit ist die Stärke belegt.',
    why: 'Der Vergleich ist fairer, weil der Preis wegfällt. Spielstand, Held und Können der Käufer können sich trotzdem unterscheiden.',
  },
  {
    item: 'Disarming Hex', stats: gapStats('Disarming Hex'), answer: TRAP,
    claim: 'Disarming Hex ist nachweislich schwach.',
    why: 'Auch ein negativer Abstand ist nur ein Abstand. Er sagt nicht, in welcher Lage das Item gekauft wurde und was ohne den Kauf passiert wäre.',
  },
  {
    item: 'Lucky Shot', stats: gapStats('Lucky Shot'), answer: FACT,
    claim: 'Käufer von Lucky Shot haben in diesen Daten öfter gewonnen.',
    why: 'Mehr steht in der Zahl nicht drin, und genau so formuliert ist sie richtig. Aus „Käufer haben öfter gewonnen“ wird aber noch kein „deshalb“.',
  },
  {
    item: 'Healing Nova', answer: TRAP,
    stats: [['Training', `${FILL.novaTrain} Punkte aus ${FILL.novaTrainN} Käufen`], ['Spätere Partien', `${FILL.novaTest} Punkte aus ${FILL.novaTestN} Käufen`]],
    claim: 'In jedem Training positiv, also ist die Wirkung bewiesen.',
    why: 'Mehrere Trainings mit überlappenden Partien sind keine unabhängigen Beweise. In den späteren Partien war der Wert negativ, aber so unsicher, dass auch das kein Urteil ist.',
  },
  {
    item: 'Fury Trance', answer: FACT,
    stats: [['Käufe', FILL.brokenN], ['Berechneter Wert', `${FILL.broken} Punkte`]],
    claim: 'Dieser Wert kann unmöglich stimmen.',
    why: 'Eine Siegchance kann um höchstens 100 Prozentpunkte steigen. Der Wert stammt aus unserer fehlerhaften Rechnung und ist zurückgezogen.',
  },
]

export const CHECKS = [
  'Wer kauft das Item: Führende oder Leute in Not?',
  'Womit wird verglichen: gleicher Preis, gleiche Lage?',
  'Wie viele Käufe stecken hinter der Zahl?',
  'Hält der Wert auch in späteren Partien?',
  'Gab es eine Fangfrage, bei der null herauskommen muss?',
]

const PENDING = '-'

export const parseAnswers = (text) => QUIZ.map((_, i) => ([TRAP, FACT].includes(text?.[i]) ? text[i] : null))
export const writeAnswers = (answers) => answers.map((answer) => answer ?? PENDING).join('')
export const parseChecks = (text) => CHECKS.map((_, i) => text?.[i] === '1')
export const writeChecks = (checks) => checks.map((done) => (done ? '1' : '0')).join('')

export const score = (answers) => {
  const count = (kind) => {
    const rounds = QUIZ.map((round, i) => ({ round, i })).filter(({ round }) => !kind || round.answer === kind)
    return { right: rounds.filter(({ round, i }) => answers[i] === round.answer).length, all: rounds.length }
  }
  return { total: count(), traps: count(TRAP), facts: count(FACT) }
}

const shareRow = (label, { right, all }) => ({ label, value: `${right} von ${all}`, share: right / all })

export function quizCard(answers) {
  const { total, traps, facts } = score(answers)
  const frenzy = example('Frenzy')
  return {
    eyebrow: 'Falle oder Fakt? Das Winrate-Quiz',
    title: `${total.right} von ${total.all} richtig erkannt`,
    rows: [
      shareRow('Fallen durchschaut', traps),
      shareRow('Fakten erkannt', facts),
      { label: `Frenzy: roher Abstand ${signed(frenzy.raw_gap)} Punkte`, value: 'kein Beweis', share: 0 },
      { label: `Metal Skin: roher Abstand ${FILL.metalGap} Punkte`, value: 'kein Beweis', share: 0 },
    ],
    note: 'Rohe Winrate-Abstände sind Beobachtungen und kein Beweis für starke oder schwache Items. Daten: Partien mit hohem Rang vor dem 30. November 2026.',
  }
}

export function checkCard(checks) {
  return {
    eyebrow: 'Checkliste zum Mitnehmen',
    title: '5 Fragen an jede Winrate-Tabelle',
    rows: CHECKS.map((label, i) => ({ label, value: checks[i] ? 'geklärt' : 'offen', share: checks[i] ? 1 : 0 })),
    note: 'Auch fünf geklärte Fragen machen aus einer Beobachtung keinen Beweis. Grundlage: Partien mit hohem Rang, Training vor dem 30. November, Kontrolle ab dem 10. Dezember 2026.',
  }
}
