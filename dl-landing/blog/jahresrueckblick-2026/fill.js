import {
  STAND, MITGLIEDER, VOICE, TWITCH, EVENTS, CODE,
} from './data.js';

const nf = new Intl.NumberFormat('de-DE');
export const n0 = (n) => nf.format(n);
const rund = (n, schritt) => n0(Math.round(n / schritt) * schritt);
const abgerundet = (n, schritt) => n0(Math.floor(n / schritt) * schritt);

export const FILL = {
  stand: STAND,
  konten: n0(MITGLIEDER.konten),
  bereinigt: n0(MITGLIEDER.bereinigt),
  'bereinigt-rund': rund(MITGLIEDER.bereinigt, 100),
  'start-rund': rund(MITGLIEDER.start, 100),
  'neu-geblieben': abgerundet(MITGLIEDER.neu_geblieben, 100),
  'aktiv-rund': rund(MITGLIEDER.aktiv, 10),
  'voice-stunden': n0(VOICE.stunden),
  'voice-menschen': n0(VOICE.menschen),
  'voice-100': n0(VOICE.ab_100h),
  'voice-gleichzeitig': n0(VOICE.rekord_gleichzeitig),
  'voice-rekord': n0(VOICE.rekord_menschen),
  'lanes-rund': rund(VOICE.lanes, 100),
  'jahre-voice': n0(Math.floor(VOICE.stunden / 24 / 365)),
  raids: n0(TWITCH.raids),
  'zuschauer-rund': rund(TWITCH.zuschauer, 100),
  'partner-neu': n0(TWITCH.partner_neu),
  'partner-eingetragen': n0(TWITCH.partner_eingetragen),
  'partner-aktiv': n0(TWITCH.partner_aktiv),
  gebannt: abgerundet(TWITCH.gebannt, 1000),
  'cup-teams': n0(EVENTS.cup_teams),
  'cup-spieler': n0(EVENTS.cup_spieler),
  'pug-teams': n0(EVENTS.pug_teams),
  'pug-spieler': n0(EVENTS.pug_spieler),
  scrims: n0(EVENTS.scrims),
  coachings: n0(EVENTS.coachings),
  coaches: n0(EVENTS.coaches),
  gecoacht: n0(EVENTS.gecoacht),
  'coaching-stunden': n0(EVENTS.coaching_stunden),
  commits: n0(CODE.commits),
  'code-tage': n0(CODE.tage),
  projekte: n0(CODE.projekte),
  artikel: n0(CODE.artikel),
  patchnotes: n0(CODE.patchnotes),
};
