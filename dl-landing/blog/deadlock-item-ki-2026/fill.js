import {
  FACTS, COMPARE, COMPARE_N, PATCHED, PATCHED_N, BLIND, VEIL_WALKER_BEBOP, DECAY_RUNS, DECAY_N,
  TRANSFER_N, RANKS, HEROES, HERO_BUYS, POPULAR,
} from './data.js'

const format = (digits) => {
  const formatter = new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  })
  return (value) => formatter.format(value)
}

export const n0 = format(0)
export const d1 = format(1)
export const d2 = format(2)
export const signed = (digits) => (value) => `${value < 0 ? 'minus' : 'plus'} ${format(digits)(Math.abs(value))}`
export const feel = (value) => d1(value * 100)
export const percent = (value) => `${d1(value)} %`
export const factor = (value) => (value >= 10 ? n0(value) : d1(value))

const fact = (id) => FACTS[id].value
const byId = (rows, id) => rows.find((row) => row.id === id)
const blind = (name) => BLIND.find((row) => row.item === name)
const hero = (name) => HEROES.find((row) => row.hero === name)
const rank = (name) => RANKS.find((row) => row.rank === name)
const firstChoice = (item) => HEROES.filter((row) => row.top[0].item === item).length
const leastSpecial = HEROES.reduce((a, b) => (b.signature.factor < a.signature.factor ? b : a))
const plus = signed(1)
const plusFine = signed(2)

export const FILL = {
  'blind-items': n0(BLIND.length),
  'blind-groups': n0(new Set(BLIND.map((row) => row.fold)).size),
  'blind-per-group': n0(BLIND.filter((row) => row.fold === 1).length),
  'snatch-feel': feel(blind('Spirit Snatch').feel),
  'snatch-buys': n0(blind('Spirit Snatch').buys),
  'decay-feel': feel(blind('Decay').feel),
  'decay-buys': n0(DECAY_N),
  'leap-feel': feel(blind('Majestic Leap').feel),
  'relic-feel': feel(blind('Cursed Relic').feel),
  'relic-top5': d1(blind('Cursed Relic').top5),
  'veil-feel': feel(blind('Veil Walker').feel),
  'veil-bebop': d1(VEIL_WALKER_BEBOP),
  'feel-mean': feel(fact('blind_ctx_mean')),
  'blind-top5': d1(fact('blind_top5_mean')),
  'feel-passive': feel(fact('blind_ctx_passive')),
  'feel-active': feel(fact('blind_ctx_active')),
  'passive-n': n0(FACTS.blind_ctx_passive.n),
  'active-n': n0(FACTS.blind_ctx_active.n),
  'blind-90': n0(fact('blind_ge_90')),
  'blind-70': n0(fact('blind_ge_70')),
  'known-top5': d1(fact('ceiling_macro_item_only_top5')),
  'hidden-top5': d1(fact('blind_fold1_top5')),
  'shiv-decay': d1(fact('main_hero_decay')),
  'pocket-leap': d1(fact('main_hero_majestic_leap')),

  'count-top5': d1(byId(COMPARE, 'count').top5),
  'count-last-top5': d1(byId(COMPARE, 'countLast').top5),
  'net-top5': d1(byId(COMPARE, 'net').top5),
  'final-buys': n0(COMPARE_N),
  'item-top1': d1(fact('test_buy_only_v2_itemonly_top1')),
  'item-top5': d1(fact('test_buy_only_v2_itemonly_top5')),
  'buy-top1': d1(fact('test_buy_only_v2_top1')),
  'all-top1': d1(fact('test_overall_v2_top1')),
  'save-top1': d1(fact('test_overall_b0_top1')),

  'count-stable': d1(byId(PATCHED, 'countLast').stable),
  'count-changed': d1(byId(PATCHED, 'countLast').changed),
  'net-stable': d1(byId(PATCHED, 'net').stable),
  'net-changed': d1(byId(PATCHED, 'net').changed),
  'stable-n': n0(PATCHED_N.stable),
  'changed-n': n0(PATCHED_N.changed),

  'live-1': plus(DECAY_RUNS[0].diffPp),
  'live-2': plus(DECAY_RUNS[1].diffPp),
  'live-3': plus(DECAY_RUNS[2].diffPp),
  'decay-spread': d1(fact('decay_base_spread')),
  'noise-mean': d1(fact('seed_noise_mean')),
  'heal-1': plusFine(fact('decay_antiheal_vs_placebo_run1')),
  'heal-2': plusFine(fact('decay_antiheal_vs_placebo_run2')),
  'average-gain': d1(fact('ens2_ctx')),
  'average-low': d1(FACTS.ens2_ctx.interval[0]),
  'average-high': d1(FACTS.ens2_ctx.interval[1]),
  'average-n': n0(FACTS.ens2_ctx.n),

  'high-on-low': d1(fact('transfer_high_on_low')),
  'low-on-low': d1(fact('transfer_low_on_low')),
  'mixed-on-low': d1(fact('transfer_mixed_on_low')),
  'high-on-high': d1(fact('transfer_high_on_high')),
  'low-on-high': d1(fact('transfer_low_on_high')),
  'transfer-low-n': n0(TRANSFER_N.low),
  'transfer-high-n': n0(TRANSFER_N.high),
  'rank-initiate': d1(fact('tier_initiate_allrank_top1')),
  'rank-ascendant': d1(fact('tier_ascendant_allrank_top1')),
  'rank-eternus': d1(fact('tier_eternus_allrank_top1')),
  'eternus-buys': n0(rank('Eternus').buys),

  heroes: n0(fact('heroes_covered')),
  'hero-buys': n0(HERO_BUYS),
  'pocket-share': d1(hero('Pocket').signature.share),
  'pocket-factor': factor(hero('Pocket').signature.factor),
  'shiv-factor': factor(hero('Shiv').signature.factor),
  'least-hero': leastSpecial.hero,
  'least-item': leastSpecial.signature.item,
  'least-factor': factor(leastSpecial.signature.factor),
  'burst-first': n0(firstChoice('Mystic Burst')),
  'popular-item': POPULAR[0].item,
  'popular-share': d1(POPULAR[0].share),

  'eternus-only': d1(fact('eternus_only_top1')),
  'eternus-broad': d1(fact('v2_rank_eternus')),
  'leak-before': feel(fact('leak_auc_before')),
  'leak-after': feel(fact('leak_auc_after')),
  'bonus-before': d1(fact('bias_trick_0')),
  'bonus-after': d1(fact('bias_trick_2')),
  replays: n0(fact('replay_demos')),
  'replay-placebo': d1(fact('replay_blind_network_share')),
  'ability-change': plusFine(fact('hero_text_effect')),
  'guide-yes': d2(fact('v2_guide_followed')),
  'guide-no': d2(fact('v2_guide_none')),

  'train-matches': n0(fact('split_train_matches_v2')),
  'train-decisions': n0(fact('split_train_decisions_v2')),
  'prelim-matches': n0(fact('split_validation_matches')),
  'prelim-decisions': n0(fact('split_validation_decisions')),
  'final-matches': n0(fact('split_test_matches')),
  'final-decisions': n0(fact('split_test_decisions')),
  'new-accounts': d1(fact('test_accounts_unseen_share')),
  'test-accounts': n0(fact('test_accounts')),
  'known-decisions': n0(100 - fact('test_decisions_unseen_share')),
  'new-top1': d1(fact('test_unseen_accounts_v2_top1')),
  'clock-feel': feel(fact('timing_only_auc')),
}
