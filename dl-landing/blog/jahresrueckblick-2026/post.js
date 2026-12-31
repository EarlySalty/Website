import {
  MITGLIEDER, VOICE, TWITCH, CODE,
} from './data.js';
import { FILL, n0 } from './fill.js';
import {
  MONATE_KURZ, monatLang, buildTable, wireTableToggles, countUp, createCharts,
} from '../../src/charts.js';

const { renderBars, renderLine, renderHBars } = createCharts({ prefix: 'bl' });
const q = (sel) => document.querySelector(sel);
const kurz = (key) => MONATE_KURZ[Number(key.slice(5)) - 1];
const summe = (rows, i) => rows.reduce((a, r) => a + r[i], 0);

wireTableToggles('bl');

renderLine(q('[data-chart="mitglieder"]'), MITGLIEDER.monate.map(([key, value]) => ({
  key: `Ende ${monatLang(key)}`,
  label: kurz(key),
  value,
  tip: [['Mitglieder', `rund ${n0(value)}`]],
})), {
  height: 270, padR: 20, targetTicks: 3,
  ariaLabel: 'Mitglieder am Monatsende 2026, ohne Bots und auffällige Beitrittswellen',
});
buildTable('mitglieder', ['Monatsende', 'Mitglieder'],
  MITGLIEDER.monate.map(([key, value]) => [monatLang(key), n0(value)]));

renderBars(q('[data-chart="voice"]'), VOICE.monate.map(([key, value, menschen]) => ({
  key: monatLang(key),
  label: kurz(key),
  value,
  tip: [['Stunden im Voice', n0(value)], ['Verschiedene Menschen', n0(menschen)]],
})), {
  height: 270, padT: 26, targetTicks: 4,
  ariaLabel: 'Gemeinsame Stunden im Voice pro Monat 2026',
});
buildTable('voice', ['Monat', 'Stunden im Voice', 'Verschiedene Menschen'],
  VOICE.monate.map(([key, value, menschen]) => [monatLang(key), n0(value), n0(menschen)]));

const stunde = (h) => `${h} bis ${h + 1} Uhr`;
renderBars(q('[data-chart="uhrzeit"]'), VOICE.uhrzeit.map((value, h) => ({
  key: stunde(h),
  label: String(h),
  value,
  tip: [['Stunden im Voice', n0(value)]],
})), {
  height: 250, padT: 26, targetTicks: 3, labelEvery: 3,
  ariaLabel: 'Stunden im Voice nach Uhrzeit, ganzes Jahr 2026',
});
buildTable('uhrzeit', ['Uhrzeit', 'Stunden im Voice'],
  VOICE.uhrzeit.map((value, h) => [stunde(h), n0(value)]));

renderBars(q('[data-chart="raids"]'), TWITCH.monate.map(([key, value, zuschauer]) => ({
  key: monatLang(key),
  label: kurz(key),
  value,
  tip: [['Raids', n0(value)], ['Weitergereichte Zuschauer', n0(zuschauer)]],
})), {
  height: 270, padT: 26, targetTicks: 4,
  ariaLabel: 'Raids im Streamer-Netzwerk pro Monat 2026',
});
buildTable('raids', ['Monat', 'Raids', 'Weitergereichte Zuschauer'], [
  ...TWITCH.monate.map(([key, value, zuschauer]) => [monatLang(key), n0(value), n0(zuschauer)]),
  ['<b>2026</b>', `<b>${n0(summe(TWITCH.monate, 1))}</b>`, `<b>${n0(summe(TWITCH.monate, 2))}</b>`],
]);

renderBars(q('[data-chart="commits"]'), CODE.monate.map(([key, value]) => ({
  key: monatLang(key),
  label: kurz(key),
  value,
  tip: [['Code-Änderungen', n0(value)]],
})), {
  height: 270, padT: 26, targetTicks: 3,
  ariaLabel: 'Code-Änderungen pro Monat 2026',
});
buildTable('commits', ['Monat', 'Code-Änderungen'], [
  ...CODE.monate.map(([key, value]) => [monatLang(key), n0(value)]),
  ['<b>2026</b>', `<b>${n0(summe(CODE.monate, 1))}</b>`],
]);

renderHBars(q('[data-chart="bereiche"]'), CODE.bereiche.map(([name, sub, value]) => ({ name, sub, value })), {
  ariaLabel: 'Code-Änderungen nach Bereich 2026',
});
buildTable('bereiche', ['Bereich', 'Code-Änderungen'], [
  ...CODE.bereiche.map(([name, , value]) => [name, n0(value)]),
  ['<b>Zusammen</b>', `<b>${n0(summe(CODE.bereiche, 2))}</b>`],
]);

document.querySelectorAll('[data-fill]').forEach((el) => {
  const value = FILL[el.dataset.fill];
  if (value !== undefined) el.textContent = value;
});

document.querySelectorAll('.bl-chart rect.bl-hit').forEach((rect) => {
  rect.setAttribute('fill', 'none');
  rect.setAttribute('pointer-events', 'all');
});

countUp();
