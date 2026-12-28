import {
  KORPUS, RAENGE, BENCHMARK, AUDIT, TELEMETRIE, METHODEN, PAUSE, REPLAY_TEST, ML, AUSBLICK,
} from './data.js';
import {
  FILL, COUNTS, FMT, n0, d1, d2, lobbyEinsVon,
} from './fill.js';
import {
  GOLD, TEAL, svgEl, buildTable, wireTableToggles, countUp, createCharts,
} from '../../src/charts.js';
import { wireShare } from '../../src/share-card.js';

const {
  renderBars, renderGroupedBars, renderHBars, chartFrame, attachTooltip, legend,
} = createCharts({ prefix: 'bl' });

wireTableToggles('bl');

const q = (sel) => document.querySelector(sel);
const pct = (fmtFn) => (n) => `${fmtFn(n)} %`;
const vonN = (k, n) => `${n0(k)} von ${n0(n)}`;

/* ── Kapitel 1: bestaetigte Cheats je Rang ────────────────────── */
renderBars(q('[data-chart="cheats"]'), RAENGE.map((r) => ({
  key: r.rang,
  label: r.rang,
  value: Math.round(r.pro10k * 10) / 10,
  dim: !r.korridor,
  tip: [
    ['Bestätigte Cheats je 10.000', FMT.pro10k(r.pro10k)],
    ['Bestätigte Cheats', n0(r.cheats)],
    ['Gerankte Spieler-Matches', n0(r.zeilen)],
  ],
})), {
  height: 260, padT: 26, targetTicks: 3,
  ariaLabel: 'Bestätigte Cheats je 10.000 gerankte Spieler-Matches, nach Rang',
});

const summeZeilen = RAENGE.reduce((a, r) => a + r.zeilen, 0);
const summeCheats = RAENGE.reduce((a, r) => a + r.cheats, 0);
buildTable('cheats',
  ['Rang', 'Gerankte Spieler-Matches', 'Bestätigte Cheats', 'je 10.000'],
  [
    ...RAENGE.map((r) => [r.rang, n0(r.zeilen), n0(r.cheats), FMT.pro10k(r.pro10k)]),
    ['<b>Alle Ränge</b>', `<b>${n0(summeZeilen)}</b>`, `<b>${n0(summeCheats)}</b>`,
      `<b>${FMT.pro10k((summeCheats / summeZeilen) * 1e4)}</b>`],
  ]);

/* ── Kapitel 1: VeryNotable-Quote je Rang ─────────────────────── */
renderBars(q('[data-chart="very"]'), RAENGE.map((r) => ({
  key: r.rang,
  label: r.rang,
  value: r.very,
  tip: [
    ['VeryNotable', pct(FMT.very)(r.very)],
    ['Notable', pct(FMT.notable)(r.notable)],
    ['Lobbys mit VeryNotable', `${pct(FMT.lobbyVery)(r.lobby_very)} (etwa 1 von ${n0(lobbyEinsVon(r))})`],
    ['VeryNotable-Fälle', `${n0(r.very_n)} von ${n0(r.okt_nov)}`],
  ],
})), {
  height: 260, padT: 26, targetTicks: 3,
  ariaLabel: 'VeryNotable-Quote nach Rang, Oktober und November 2026',
});

const summeOktNov = RAENGE.reduce((a, r) => a + r.okt_nov, 0);
buildTable('very',
  ['Rang', 'Ungelabelte Spieler-Matches', 'VeryNotable', 'Notable', 'Lobbys mit VeryNotable', 'etwa 1 von', 'Lobbys mit Notable'],
  [
    ...RAENGE.map((r) => [
      r.rang, n0(r.okt_nov), pct(FMT.very)(r.very), pct(FMT.notable)(r.notable),
      pct(FMT.lobbyVery)(r.lobby_very), n0(lobbyEinsVon(r)), pct(FMT.lobbyNotable)(r.lobby_notable),
    ]),
    ['<b>Alle Ränge</b>', `<b>${n0(summeOktNov)}</b>`, '', '', '', '', ''],
  ]);

/* ── Kapitel 2: Median-z je Rang, zwei Linien um die Nulllinie ── */
function renderDivergingLines(host, rows, opts = {}) {
  if (!host || !rows.length) return;
  const f = chartFrame(host, opts);
  const step = opts.step || 0.2;
  const werte = rows.flatMap((r) => [r.a, r.b]);
  const kLo = Math.min(0, Math.floor(Math.min(...werte) / step));
  const kHi = Math.max(0, Math.ceil(Math.max(...werte) / step));
  const lo = kLo * step;
  const hi = kHi * step;
  const y = (v) => f.padT + f.plotH * ((hi - v) / (hi - lo));
  const slot = f.plotW / rows.length;
  const x = (i) => f.padL + slot * i + slot / 2;

  for (let k = kLo; k <= kHi; k += 1) {
    const v = k * step;
    f.svg.appendChild(svgEl('line', {
      x1: f.padL, x2: f.W - f.padR, y1: y(v), y2: y(v),
      class: k === 0 ? 'bl-grid-line bl-zero-line' : 'bl-grid-line',
    }));
    const t = svgEl('text', { x: f.padL - 8, y: y(v) + 3.5, 'text-anchor': 'end', class: 'bl-axis-label' });
    t.textContent = k === 0 ? '0' : FMT.z(v).replace(/0$/, '');
    f.svg.appendChild(t);
  }

  [['a', GOLD], ['b', TEAL]].forEach(([feld, farbe]) => {
    const d = rows.map((r, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(r[feld]).toFixed(1)}`).join(' ');
    f.svg.appendChild(svgEl('path', {
      d, fill: 'none', stroke: farbe, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
    }));
    rows.forEach((r, i) => {
      const dot = svgEl('circle', { cx: x(i), cy: y(r[feld]), r: 3.4, fill: farbe, class: 'bl-mark bl-dot' });
      dot.dataset.idx = String(i);
      f.svg.appendChild(dot);
    });
  });

  rows.forEach((r, i) => {
    const t = svgEl('text', { x: x(i), y: f.H - 10, 'text-anchor': 'middle', class: 'bl-axis-label' });
    t.textContent = r.label;
    f.svg.appendChild(t);
    const hit = svgEl('rect', {
      x: f.padL + slot * i, y: f.padT, width: slot, height: f.plotH,
      fill: 'none', 'pointer-events': 'all', class: 'bl-hit',
    });
    hit.dataset.idx = String(i);
    f.svg.appendChild(hit);
  });

  attachTooltip(host, f.svg, rows, opts);
  legend(host, [[opts.nameA, GOLD], [opts.nameB, TEAL]]);
}

renderDivergingLines(q('[data-chart="zwerte"]'), RAENGE.map((r) => ({
  key: r.rang,
  label: r.rang,
  a: r.z_acc,
  b: r.z_hs,
  tip: [
    ['Trefferquote (Median z)', FMT.z(r.z_acc), GOLD],
    ['Kopftrefferquote (Median z)', FMT.z(r.z_hs), TEAL],
  ],
})), {
  height: 270, padT: 22, padL: 48,
  nameA: 'Trefferquote, Median z', nameB: 'Kopftrefferquote, Median z',
  ariaLabel: 'Median der helden-normierten Treffer- und Kopftrefferquote nach Rang',
});

buildTable('zwerte',
  ['Rang', 'Median z Trefferquote', 'Median z Kopftreffer', `Anteil z Treffer ≥ ${FILL['z-acc-schwelle']}`,
    `Anteil z Kopftreffer ≥ ${FILL['z-hs-schwelle']}`, 'Notable'],
  RAENGE.map((r) => [
    r.rang, FMT.z(r.z_acc), FMT.z(r.z_hs), pct(FMT.zAnteil)(r.z_acc_35), pct(FMT.zAnteil)(r.z_hs_4),
    pct(FMT.notable)(r.notable),
  ]));

/* ── Kapitel 3: Benchmark ─────────────────────────────────────── */
const B = BENCHMARK;
const benchRows = [
  { name: 'Haupt-Cheater erkannt', sub: 'VeryNotable oder Notable', k: B.erkannt, n: B.primaer, p: B.erkannt_pct },
  { name: 'davon VeryNotable', k: B.very, n: B.primaer, p: B.very_pct },
  { name: 'davon Notable', k: B.notable, n: B.primaer, p: B.notable_pct },
  { name: `${n0(B.hs99_tage)}-Tage-Kontoprofil`, sub: 'nur Kopftrefferquote', k: B.hs99, n: B.primaer, p: B.hs99_pct },
  { name: 'Kontrollspieler fälschlich markiert', k: B.kontrollen_fp, n: B.kontrollen, p: B.kontrollen_fp_pct, color: TEAL },
];
renderHBars(q('[data-chart="benchmark"]'), benchRows.map((r) => ({
  name: r.name,
  sub: r.sub,
  value: r.p,
  display: `${vonN(r.k, r.n)} · ${d1(r.p)} %`,
  color: r.color,
})), { maxValue: 100, ariaLabel: 'Benchmark mit 14 gemeldeten Cheater-Matches' });

buildTable('benchmark',
  ['Gruppe', 'Markiert', 'Anteil'],
  [
    ...benchRows.map((r) => [r.sub ? `${r.name} (${r.sub})` : r.name, vonN(r.k, r.n), `${d1(r.p)} %`]),
    [`Duo-Partner`, n0(B.duo), ''],
    [`Spieler-Matches gesamt`, n0(B.spieler_matches), ''],
  ]);

buildTable('methoden',
  ['Methode', 'So funktioniert es', 'Wer blind bleibt', 'Was hilft'],
  METHODEN.map((m) => [`<b>${m.name}</b>`, m.wie, m.blind, m.gegen]));

/* ── Kapitel 4: Pausen-Uhr ────────────────────────────────────── */
renderGroupedBars(q('[data-chart="pause"]'), PAUSE.demos.map((d) => ({
  key: `${d.label} · ${n0(d.pausen)} Pausen, ${d1(d.sek)} s`,
  label: d.label,
  a: d.uh_vor,
  b: d.uh_nach,
  tip: [
    ['U/H vor dem Fix', FMT.uh(d.uh_vor), GOLD],
    ['U/H nach dem Fix', FMT.uh(d.uh_nach), TEAL],
  ],
})), {
  height: 250, padT: 22,
  nameA: 'vor dem Fix', nameB: 'nach dem Fix',
  ariaLabel: 'U/H vor und nach dem Fix auf fünf pausierten Demos',
});

buildTable('pause',
  ['Demo', 'Pausen', 'Pausenzeit', 'U/H vorher', 'U/H nachher', 'Hidden Tracking vorher', 'Hidden Tracking nachher'],
  [
    ...PAUSE.demos.map((d) => [
      d.label, n0(d.pausen), `${d1(d.sek)} s`, FMT.uh(d.uh_vor), FMT.uh(d.uh_nach),
      `${FMT.ht(d.ht_vor)} s`, `${FMT.ht(d.ht_nach)} s`,
    ]),
    [`Unpausierte Referenz (${n0(PAUSE.referenz_demos)} Demos)`, '0', '0,0 s',
      `${FILL['pause-ref-von']} bis ${FILL['pause-ref-bis']}`, '', '', ''],
  ]);

/* ── Kapitel 5: Replay-Test ───────────────────────────────────── */
const signalName = (s) => `${s.name}${s.uhr ? ' *' : ''}`;
renderHBars(q('[data-chart="replay-auc"]'), REPLAY_TEST.signale.map((s) => ({
  name: signalName(s),
  sub: s.sub,
  value: s.auc,
  display: d2(s.auc),
  color: s.gewertet ? GOLD : TEAL,
})), { maxValue: 1, ariaLabel: 'Welche Replay-Signale markierte Spieler verraten' });

buildTable('replay-auc',
  ['Messwert', 'AUC', 'Fließt in die Replay-Einstufung ein', 'Hängt an der Replay-Uhr'],
  REPLAY_TEST.signale.map((s) => [
    s.sub ? `${s.name} (${s.sub})` : s.name, d2(s.auc), s.gewertet ? 'ja' : 'nein', s.uhr ? 'ja' : 'nein',
  ]));

const stufe = (k, n) => `${n0(k)} (${d1((k / n) * 100)} %)`;
buildTable('replay-stufen',
  ['Gruppe', 'Spieler', 'Sehr ungewöhnlich', 'Ungewöhnlich', 'Typisch', 'Zu wenig Daten'],
  REPLAY_TEST.gruppen.map((g) => [
    g.name, n0(g.n), stufe(g.strong, g.n), stufe(g.notable, g.n), n0(g.typical), n0(g.wenig),
  ]));

const kartenSignale = ['Trefferquote', 'Fadenkreuz am Gegner', 'Flicks', 'Silent Aim', 'Snaps'];
wireShare(q('[data-replay-share]'), () => ({
  eyebrow: 'Cheat-Erkennung in Deadlock',
  title: 'Was verrät einen Cheater im Replay?',
  rows: kartenSignale.map((name) => {
    const s = REPLAY_TEST.signale.find((r) => r.name === name);
    return { label: s.name, value: d2(s.auc), share: s.auc };
  }),
  note: `Trennschärfe (AUC) gegen Valves Markierung: 0,5 ist ein Münzwurf, 1,0 trennt perfekt. ${FILL['rt-matches']} Matches, ${FILL['rt-spieler']} Spieler, Auswahl aus zehn Messwerten.`,
}), () => 'deadlock-cheater-replay-signale', () => `${window.location.origin}${window.location.pathname}#replay-test`);

/* ── Kapitel 6: Fehlalarme nach Spielzeitraum ─────────────────── */
renderGroupedBars(q('[data-chart="aeren"]'), ML.aeren.map((e) => ({
  key: e.label,
  label: e.label,
  a: e.fp_v3,
  b: e.fp_v4a,
  tip: [
    ['v3, ausgeliefert', pct(FMT.fp)(e.fp_v3), GOLD],
    ['v4a, gestoppt', pct(FMT.fp)(e.fp_v4a), TEAL],
    ['Ungelabelte Spieler-Matches', n0(e.n)],
  ],
})), {
  height: 260, padT: 22,
  nameA: 'v3, ausgeliefert', nameB: 'v4a, gestoppt',
  ariaLabel: 'Fehlalarme im versiegelten Test nach Spielzeitraum',
});

const summe = (feld) => ML.aeren.reduce((a, e) => a + e[feld], 0);
buildTable('aeren',
  ['Zeitraum', 'Ungelabelte Spieler-Matches', 'Fehlalarme v3', 'Fehlalarme v4a', 'Cheats gefunden v3', 'Cheats gefunden v4a', 'streng v3', 'streng v4a'],
  [
    ...ML.aeren.map((e) => [
      e.label, n0(e.n), pct(FMT.fp)(e.fp_v3), pct(FMT.fp)(e.fp_v4a),
      vonN(e.cheats_v3, e.n_cheats), vonN(e.cheats_v4a, e.n_cheats), n0(e.strikt_v3), n0(e.strikt_v4a),
    ]),
    ['<b>Gesamt</b>', `<b>${n0(summe('n'))}</b>`, '', '',
      `<b>${vonN(summe('cheats_v3'), summe('n_cheats'))}</b>`, `<b>${vonN(summe('cheats_v4a'), summe('n_cheats'))}</b>`,
      `<b>${n0(summe('strikt_v3'))}</b>`, `<b>${n0(summe('strikt_v4a'))}</b>`],
  ]);

/* ── Kapitel 7 und 8: Tabellen ────────────────────────────────── */
buildTable('ausblick',
  ['Baustein', 'Stand', 'Ziel'],
  AUSBLICK.schritte.map((s) => [`<b>${s.was}</b>`, s.stand, s.ziel]));

buildTable('quellen',
  ['Quelle', 'Umfang', 'Zeitraum'],
  [
    ['Trainingstabelle DeadlockDetect',
      `${FILL['korpus-gesamt']} Spieler-Matches, davon ${FILL['korpus-gerankt']} gerankt; ${FILL['cheats-gesamt']} bestätigte Cheats, ${FILL.exploits} bestätigte Exploits`,
      `${FILL['korpus-von']} bis ${FILL['korpus-bis']}`],
    ['Ungelabelte Spieler-Matches',
      `${FILL['oktnov-gerankt']} gerankt, dazu ${n0(KORPUS.okt_nov_unbekannt)} ohne Rang`,
      'Oktober und November 2026'],
    ['Benchmark gemeldeter Matches',
      `${n0(B.matches)} Matches, ${n0(B.spieler_matches)} Spieler-Matches, ${n0(B.primaer)} Haupt-Cheater, ${n0(B.duo)} Duo-Partner, ${n0(B.kontrollen)} Kontrollen`,
      'Dezember 2026'],
    ['Datenbank-Audit Body-Aim-Signal',
      `${n0(AUDIT.einmal_accounts)} einmalig gesehene Konten, ${n0(AUDIT.alle_matches)} bewertete Spieler-Matches`,
      'Dezember 2026'],
    ['Replay-Telemetrie',
      `${n0(TELEMETRIE.demos)} Demos für Kontrollwerte; ${n0(PAUSE.demos.length)} pausierte und ${n0(PAUSE.referenz_demos)} unpausierte Demos für den Pausen-Fix; ${FILL['pause-probes']} Aufdeckungs-Proben`,
      'Dezember 2026'],
    ['Replay-Test gegen Valves Markierung',
      `${FILL['rt-matches']} Matches, ${FILL['rt-spieler']} Spieler, davon ${FILL['rt-markiert']} von Valve markiert`,
      'Herbst 2026'],
    ['Pausen-Vergleich',
      `${FILL['pk-matches']} nachgeschlagene Matches, davon ${FILL['pk-mit']} pausiert`,
      'November und Dezember 2026'],
    ['Review des ML-Kandidaten',
      `${n0(ML.test_cheats)} Cheats im versiegelten Test, ${n0(ML.train_cheats)} Cheats und ${FILL['ml-neg']} Kontrollen im Training, Dezember-Benchmark mit ${n0(ML.dez_n)} Haupt-Cheatern`,
      'Dezember 2026'],
    ['Replay-Korpus',
      `rund ${FILL['aus-parquet']} Mio. Rohzeilen aus Rang-Abzeichen ${FILL['aus-badge-von']} bis ${FILL['aus-badge-bis']}; ${FILL['aus-demos-ok']} von ${FILL['aus-demos-gesamt']} Replays extrahiert`,
      'Stand Dezember 2026'],
  ]);

/* ── Zahlen im Text ───────────────────────────────────────────── */
document.querySelectorAll('[data-fill]').forEach((el) => {
  const value = FILL[el.dataset.fill];
  if (value !== undefined) el.textContent = value;
});

document.querySelectorAll('[data-fill-count]').forEach((el) => {
  const c = COUNTS[el.dataset.fillCount];
  if (!c) return;
  el.dataset.count = String(c.value);
  el.dataset.decimals = String(c.decimals);
  el.textContent = c.decimals
    ? new Intl.NumberFormat('de-DE', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals }).format(c.value)
    : n0(c.value);
});

/* SVG-1.1-kompatible Hit-Flaechen (fill="none" statt nur CSS fill:transparent) */
document.querySelectorAll('.bl-chart rect.bl-hit').forEach((rect) => {
  rect.setAttribute('fill', 'none');
  rect.setAttribute('pointer-events', 'all');
});

countUp();
