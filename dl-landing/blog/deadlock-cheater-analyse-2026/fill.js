/* ──────────────────────────────────────────────────────────────
   Alle Zahlen, die im Fliesstext und in den Kacheln stehen, als
   formatierte Strings. Reines Modul ohne DOM, damit es auch in
   Node gegen den HTML-Text geprueft werden kann.
   ────────────────────────────────────────────────────────────── */
import {
  STAND, KORPUS, RAENGE, FLAGS, BENCHMARK, AUDIT, BODYAIM, TELEMETRIE,
  PAUSE, PAUSEN_KORPUS, REFERENZ_NEU, REPLAY_TEST, ML, AUSBLICK,
} from './data.js';

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const datum = (key) => {
  const [y, m, d] = key.split('-');
  return `${Number(d)}. ${MONATE[Number(m) - 1]} ${y}`;
};
const monat = (key) => {
  const [y, m] = key.split('-');
  return `${MONATE[Number(m) - 1]} ${y}`;
};

const nf = (min, max = min) => new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: min, maximumFractionDigits: max,
});
const f0 = nf(0);
const f1 = nf(1);
const f2 = nf(2);
const f3 = nf(3);
const f4 = nf(4);

export const n0 = (n) => f0.format(n);
export const d1 = (n) => f1.format(n);
export const d2 = (n) => f2.format(n);
export const d3 = (n) => f3.format(n);
export const d4 = (n) => f4.format(n);
const signed = (fmtFn) => (n) => {
  const text = fmtFn(Math.abs(n));
  if (/^[0,]+$/.test(text)) return `±${text}`;
  return n < 0 ? `−${text}` : `+${text}`;
};
export const s1 = signed(d1);
export const s2 = signed(d2);
export const s3 = signed(d3);

/* Einheitliche Formate je Kennzahl, ueberall gleich verwendet */
export const FMT = {
  pro10k: d1,          // bestaetigte Cheats je 10.000
  very: d3,            // VeryNotable-Quote in Prozent
  notable: d2,         // Notable-Quote in Prozent
  lobbyVery: d2,       // Lobbys mit VeryNotable in Prozent
  lobbyNotable: d1,    // Lobbys mit Notable in Prozent
  z: s2,               // Median-z
  zAnteil: d3,         // Anteil extremer z in Prozent
  uh: d3,              // U/H
  ht: d1,              // Sekunden hidden tracking
  fp: d2,              // Fehlalarmquote je Zeitraum in Prozent
};

const rang = (name) => RAENGE.find((r) => r.rang === name);
const ini = rang('Initiate');
const see = rang('Seeker');
const archon = rang('Archon');
const oracle = rang('Oracle');
const phantom = rang('Phantom');
const asc = rang('Ascendant');
const ete = rang('Eternus');

const maxPro10k = RAENGE.reduce((a, r) => (r.pro10k > a.pro10k ? r : a));
const maxVery = RAENGE.reduce((a, r) => (r.very > a.very ? r : a));
const zhsWerte = RAENGE.map((r) => r.z_hs);

/* Rechnerischer Lobby-Anteil aus der exakten Rate, 1 - (1 - p)^12, als "1 von X" */
export const lobbyEinsVon = (r) => {
  const p = r.very_n / r.okt_nov;
  const lobbyP = 1 - (1 - p) ** KORPUS.lobby_groesse;
  return Math.round(1 / lobbyP);
};

const [demoA, demoB, demoC, demoD, demoE] = PAUSE.demos;
const uhNach = PAUSE.demos.map((d) => d.uh_nach);
const [aeraAlt, , , aeraSep, aeraNeu] = ML.aeren;

const RT = REPLAY_TEST;
const [rtMarkiert, rtNormal] = RT.gruppen;
const anteil = (k, n) => (k / n) * 100;
const signal = (name) => RT.signale.find((r) => r.name === name);

const trainNeuCheats = ML.train_cheats - ML.train_cheats_alt;
const trainNeuNeg = ML.train_negative - ML.train_negative_alt;

export const FILL = {
  stand: datum(STAND),

  /* Korpus */
  'korpus-gesamt': n0(KORPUS.zeilen_gesamt),
  'korpus-mio': d2(KORPUS.zeilen_gesamt / 1e6),
  'korpus-von': monat(KORPUS.von),
  'korpus-bis': datum(KORPUS.bis),
  'korpus-gerankt': n0(KORPUS.zeilen_gerankt),
  'korpus-unbekannt': n0(KORPUS.zeilen_unbekannt),
  'korpus-unbekannt-mio': d2(KORPUS.zeilen_unbekannt / 1e6),
  'cheats-gesamt': n0(KORPUS.cheats_bestaetigt),
  'cheats-gerankt': n0(KORPUS.cheats_gerankt),
  'cheats-unbekannt': n0(KORPUS.cheats_unbekannt),
  exploits: n0(KORPUS.exploits_bestaetigt),
  'oktnov-gerankt': n0(KORPUS.okt_nov_gerankt),
  'oktnov-unbekannt': n0(KORPUS.okt_nov_unbekannt),
  lobby: n0(KORPUS.lobby_groesse),
  'lobby-andere': n0(KORPUS.lobby_groesse - 1),

  /* Kapitel 1 */
  'initiate-cheats': n0(ini.cheats),
  'seeker-pro10k': FMT.pro10k(see.pro10k),
  'archon-pro10k': FMT.pro10k(archon.pro10k),
  'oracle-pro10k': FMT.pro10k(oracle.pro10k),
  'phantom-pro10k': FMT.pro10k(phantom.pro10k),
  'max-pro10k': FMT.pro10k(maxPro10k.pro10k),
  'max-pro10k-rang': maxPro10k.rang,
  'max-pro10k-pct': d2(maxPro10k.pro10k / 100),
  'eternus-pro10k': FMT.pro10k(ete.pro10k),
  'eternus-cheats': n0(ete.cheats),
  'eternus-zeilen': n0(ete.zeilen),
  'very-schwelle': n0(FLAGS.very_schwelle_pct),
  'notable-ziel': n0(FLAGS.notable_ziel_pct),
  'max-very-rang': maxVery.rang,
  'phantom-very': FMT.very(phantom.very),
  'phantom-very-n': n0(phantom.very_n),
  'initiate-very': FMT.very(ini.very),
  'initiate-very-n': n0(ini.very_n),
  'seeker-very': FMT.very(see.very),
  'seeker-very-n': n0(see.very_n),
  'eternus-very': FMT.very(ete.very),
  'ascendant-very': FMT.very(asc.very),
  'faktor-very': d1((phantom.very_n / phantom.okt_nov) / (ini.very_n / ini.okt_nov)),
  'faktor-seeker': d1((phantom.very_n / phantom.okt_nov) / (see.very_n / see.okt_nov)),
  'phantom-lobby-very': FMT.lobbyVery(phantom.lobby_very),
  'phantom-lobby-eins': n0(lobbyEinsVon(phantom)),
  'initiate-lobby-eins': n0(lobbyEinsVon(ini)),

  /* Kapitel 2 */
  'zacc-initiate': FMT.z(ini.z_acc),
  'zacc-eternus': FMT.z(ete.z_acc),
  'zhs-max': FMT.z(Math.max(...zhsWerte)),
  'zhs-min': FMT.z(Math.min(...zhsWerte)),
  'zhs-eternus': FMT.z(ete.z_hs),
  'notable-eternus': FMT.notable(ete.notable),
  'notable-initiate': FMT.notable(ini.notable),
  'lobby-notable-eternus': FMT.lobbyNotable(ete.lobby_notable),
  'lobby-notable-initiate': FMT.lobbyNotable(ini.lobby_notable),
  'zacc35-initiate': FMT.zAnteil(ini.z_acc_35),
  'zacc35-eternus': FMT.zAnteil(ete.z_acc_35),
  'zhs4-initiate': FMT.zAnteil(ini.z_hs_4),
  'zhs4-eternus': FMT.zAnteil(ete.z_hs_4),
  'z-acc-schwelle': d1(FLAGS.z_acc_schwelle),
  'z-hs-schwelle': n0(FLAGS.z_hs_schwelle),

  /* Kapitel 3 */
  'bench-matches': n0(BENCHMARK.matches),
  'bench-spieler': n0(BENCHMARK.spieler_matches),
  'bench-primaer': n0(BENCHMARK.primaer),
  'bench-duo': n0(BENCHMARK.duo),
  'bench-kontrollen': n0(BENCHMARK.kontrollen),
  'bench-erkannt': n0(BENCHMARK.erkannt),
  'bench-erkannt-pct': d1(BENCHMARK.erkannt_pct),
  'bench-very': n0(BENCHMARK.very),
  'bench-notable': n0(BENCHMARK.notable),
  'bench-hs99': n0(BENCHMARK.hs99),
  'bench-hs99-tage': n0(BENCHMARK.hs99_tage),
  'bench-fp': n0(BENCHMARK.kontrollen_fp),
  'bench-verpasst': n0(BENCHMARK.verpasst),
  'bench-pausiert': n0(BENCHMARK.pausiert),
  'body-zhs-von': s1(BENCHMARK.body_zhs_von),
  'body-zhs-bis': s1(BENCHMARK.body_zhs_bis),
  'body-min-treffer': n0(BODYAIM.min_treffer),
  'body-zacc-min': d1(BODYAIM.z_acc_min),
  'body-perzentil': n0(BODYAIM.perzentil),
  'body-zhs-max': d1(BODYAIM.z_hs_max),
  'audit-einmal': n0(AUDIT.einmal_accounts),
  'audit-einmal-treffer': n0(AUDIT.einmal_treffer),
  'audit-einmal-pct': d2(AUDIT.einmal_pct),
  'audit-alle': n0(AUDIT.alle_matches),
  'audit-alle-treffer': n0(AUDIT.alle_treffer),
  'audit-alle-pct': d2(AUDIT.alle_pct),
  'tel-demos': n0(TELEMETRIE.demos),
  'tel-luft-von': d1(TELEMETRIE.luft_von),
  'tel-luft-bis': d1(TELEMETRIE.luft_bis),
  'tel-kampf-von': n0(TELEMETRIE.kampf_von),
  'tel-kampf-bis': n0(TELEMETRIE.kampf_bis),
  'tel-kegel': n0(TELEMETRIE.luft_kegel_grad),
  'tel-reichweite': n0(TELEMETRIE.luft_reichweite),
  'tel-wallhit-von': n0(TELEMETRIE.wallhit_von),
  'tel-wallhit-bis': n0(TELEMETRIE.wallhit_bis),

  /* Kapitel 4 */
  'pause-hz': n0(PAUSE.tick_hz),
  'pause-tick-ms': d1(1000 / PAUSE.tick_hz),
  'pause-offset-ticks': n0(PAUSE.tickbase_offset_ticks),
  'pause-offset-s': d1(PAUSE.tickbase_offset_s),
  'pause-probes': n0(PAUSE.probes),
  'pause-segmente': n0(PAUSE.segmente),
  'pause-delta': s3(PAUSE.delta_s),
  'pause-ref-von': d2(PAUSE.referenz_von),
  'pause-ref-bis': d2(PAUSE.referenz_bis),
  'pause-ref-demos': n0(PAUSE.referenz_demos),
  'pause-paritaet': FMT.uh(PAUSE.paritaet_max_uh),
  'ref-neu-matches': n0(REFERENZ_NEU.matches),
  'ref-neu-spieler': n0(REFERENZ_NEU.spieler),
  'pause-demos': n0(PAUSE.demos.length),
  'pause-a-pausen': n0(demoA.pausen),
  'pause-a-sek': d1(demoA.sek),
  'pause-a-uh-vor': FMT.uh(demoA.uh_vor),
  'pause-a-uh-nach': FMT.uh(demoA.uh_nach),
  'pause-a-ht-vor': FMT.ht(demoA.ht_vor),
  'pause-a-ht-nach': FMT.ht(demoA.ht_nach),
  'pause-b-uh-vor': FMT.uh(demoB.uh_vor),
  'pause-b-uh-nach': FMT.uh(demoB.uh_nach),
  'pause-b-ht-vor': FMT.ht(demoB.ht_vor),
  'pause-b-ht-nach': FMT.ht(demoB.ht_nach),
  'pause-c-uh-vor': FMT.uh(demoC.uh_vor),
  'pause-d-ht': FMT.ht(demoD.ht_nach),
  'pause-e-ht-vor': FMT.ht(demoE.ht_vor),
  'pause-e-ht-nach': FMT.ht(demoE.ht_nach),
  'pause-nach-min': FMT.uh(Math.min(...uhNach)),
  'pause-nach-max': FMT.uh(Math.max(...uhNach)),

  'pk-matches': n0(PAUSEN_KORPUS.matches),
  'pk-ohne': n0(PAUSEN_KORPUS.ohne),
  'pk-mit': n0(PAUSEN_KORPUS.mit),
  'pk-ohne-pct': d1(PAUSEN_KORPUS.ohne_pct),
  'pk-mit-pct': d1(PAUSEN_KORPUS.mit_pct),
  'pk-haufen': n0(PAUSEN_KORPUS.haufen),
  'pk-haufen-min': n0(PAUSEN_KORPUS.haufen_min),

  /* Kapitel 5 */
  'rt-matches': n0(RT.matches),
  'rt-andere': n0(RT.matches - 1),
  'rt-spieler': n0(RT.spieler),
  'rt-markiert': n0(rtMarkiert.n),
  'rt-unmarkiert': n0(RT.spieler - rtMarkiert.n),
  'rt-auc-gesamt': d2(RT.auc_gesamt),
  'rt-auc-treffer': d2(signal('Trefferquote').auc),
  'rt-auc-flick': d2(signal('Flicks').auc),
  'rt-auc-silent': d2(signal('Silent Aim').auc),
  'rt-m-strong': n0(rtMarkiert.strong),
  'rt-m-strong-pct': n0(anteil(rtMarkiert.strong, rtMarkiert.n)),
  'rt-m-notable-pct': n0(anteil(rtMarkiert.notable, rtMarkiert.n)),
  'rt-n-strong-pct': d1(anteil(rtNormal.strong, rtNormal.n)),
  'rt-n-notable-pct': d1(anteil(rtNormal.notable, rtNormal.n)),
  'rt-n-lobby': n0(1 / (1 - (1 - rtNormal.strong / rtNormal.n) ** KORPUS.lobby_groesse)),
  'rt-alt-matches': n0(RT.alt_matches),
  'rt-silent-vor': d2(RT.silent_vor),
  'rt-silent-nach': d2(RT.silent_nach),
  'rt-ht-vor': n0(RT.verfolgung_vor),
  'rt-ht-nach': n0(RT.verfolgung_nach),
  'rt-ht-weg': n0(anteil(RT.verfolgung_vor - RT.verfolgung_nach, RT.verfolgung_vor)),
  'rt-reak-auc': d2(RT.reaktion.auc),
  'rt-reak-verdeckt': d1(RT.reaktion.verdeckt_s),
  'rt-reak-fenster': d1(RT.reaktion.fenster_s),
  'rt-reak-vor': n0(RT.reaktion.strong_vor),
  'rt-reak-nach': n0(RT.reaktion.strong_nach),
  'rt-reak-gesamt': n0(RT.reaktion.mind_notable),
  'rt-reak-normal-vor': d2(RT.reaktion.normal_vor),
  'rt-reak-normal-nach': d2(RT.reaktion.normal_nach),
  'rt-reak-replays': n0(RT.reaktion.replays),
  'rt-reak-matches': n0(RT.reaktion.matches),
  'rt-erste-markiert': n0(RT.erste_markiert),
  'rt-hs-markiert': n0(RT.hs_markiert),
  'rt-hs-andere': n0(RT.hs_andere),

  /* Kapitel 6 */
  'ml-bags': n0(ML.bags),
  'ml-fpr': n0(ML.fpr_ziel_pct),
  'ml-test': n0(ML.test_cheats),
  'ml-matched-v3': n0(ML.matched_v3),
  'ml-matched-v4a': n0(ML.matched_v4a),
  'ml-matched-v3-pct': d1(ML.matched_v3_pct),
  'ml-matched-v4a-pct': d1(ML.matched_v4a_pct),
  'ml-gewinn': d1(ML.gewinn_pp),
  'ml-bal-v3': n0(ML.balanced_v3),
  'ml-bal-v4a': n0(ML.balanced_v4a),
  'ml-bal-gewinn': n0(ML.balanced_v4a - ML.balanced_v3),
  'ml-auc-v3': d4(ML.auc_context_v3),
  'ml-auc-v4a': d4(ML.auc_context_v4a),
  'ml-p': d3(ML.p_gt_0),
  'ml-train-cheats': n0(ML.train_cheats),
  'ml-train-alt': n0(ML.train_cheats_alt),
  'ml-neg': n0(ML.train_negative),
  'ml-neg-alt': n0(ML.train_negative_alt),
  'ml-drei-tage': d1(ML.anteil_drei_tage),
  'ml-rate-alt': d1((ML.train_cheats_alt / (ML.train_cheats_alt + ML.train_negative_alt)) * 100),
  'ml-rate-neu': d2((trainNeuCheats / (trainNeuCheats + trainNeuNeg)) * 100),
  'ml-era-v3': ML.era_auc_v3.map(d2).join(' / '),
  'ml-era-v4a': ML.era_auc_v4a.map(d2).join(' / '),
  'ml-era-v4a-max': d2(Math.max(...ML.era_auc_v4a)),
  'ml-ttk-alt': d1(ML.ttk_fehlt_alt),
  'ml-ttk-neu': d1(ML.ttk_fehlt_neu),
  'ml-helden-alt': n0(ML.helden_alt),
  'ml-helden-neu': n0(ML.helden_neu),
  'ml-helden-nur-neu': n0(ML.helden_nur_neu),
  'ml-helden-anteil': n0(ML.helden_nur_neu_anteil),
  'ml-alt-n': n0(aeraAlt.n),
  'ml-fp-alt-v3': FMT.fp(aeraAlt.fp_v3),
  'ml-fp-alt-v4a': FMT.fp(aeraAlt.fp_v4a),
  'ml-fp-neu-v3': FMT.fp(aeraNeu.fp_v3),
  'ml-fp-neu-v4a': FMT.fp(aeraNeu.fp_v4a),
  'ml-alt-gewinn': n0(aeraAlt.cheats_v4a - aeraAlt.cheats_v3),
  'ml-sep-gewinn': n0(aeraSep.cheats_v4a - aeraSep.cheats_v3),
  'ml-neu-n': n0(aeraNeu.n_cheats),
  'ml-neu-v3': n0(aeraNeu.cheats_v3),
  'ml-neu-v4a': n0(aeraNeu.cheats_v4a),
  'ml-strikt-v3': n0(aeraNeu.strikt_v3),
  'ml-strikt-v4a': n0(aeraNeu.strikt_v4a),
  'ml-strikt-verlust': n0(aeraNeu.strikt_v3 - aeraNeu.strikt_v4a),
  'ml-dez-n': n0(ML.dez_n),
  'ml-dez': n0(ML.dez_v3),
  'ml-dez-very-v3': n0(ML.dez_very_v3),
  'ml-dez-very-v4a': n0(ML.dez_very_v4a),
  'ml-body-n': n0(ML.body_n),
  'ml-body-v3': n0(ML.body_v3),
  'ml-body-v4a': n0(ML.body_v4a),

  /* Kapitel 7 */
  'aus-parquet': d1(AUSBLICK.parquet_zeilen_ca / 1e6),
  'aus-badge-von': n0(AUSBLICK.badge_von),
  'aus-badge-bis': n0(AUSBLICK.badge_bis),
  'aus-demos-ok': n0(AUSBLICK.demos_ok),
  'aus-demos-gesamt': n0(AUSBLICK.demos_gesamt),
  'aus-demos-hz': n0(AUSBLICK.demos_hz),
};

/* Kacheln mit Zaehl-Animation: Endwert und Nachkommastellen */
export const COUNTS = {
  't-pro10k': { value: maxPro10k.pro10k, decimals: 1 },
  't-very': { value: phantom.very, decimals: 3 },
  't-lobby': { value: lobbyEinsVon(phantom), decimals: 0 },
  't-fp': { value: aeraAlt.fp_v4a, decimals: 2 },
};
