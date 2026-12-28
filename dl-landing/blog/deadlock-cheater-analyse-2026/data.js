/* ──────────────────────────────────────────────────────────────
   Datengrundlage fuer den Report "Cheater in Deadlock".
   Einzige Zahlenquelle der Seite: Text, Kacheln, Figuren und
   Tabellen werden aus diesen Werten gerendert.

   Quellen (alle nur lesend ausgewertet, Stand 28.12.2026):
   - Trainingstabelle des DeadlockDetect-Modells (1.250.382 Spieler-
     Matches, Oktober 2024 bis 2. November 2026)
   - Benchmark aus 14 gemeldeten Cheater-Matches (Dezember 2026)
   - Audit der DeadlockDetect-Datenbank (payload_cache)
   - Laufzeit-Probe und gespeicherte Replay-Berichte von 5 pausierten
     und 2 unpausierten Demos
   - Unabhaengiges Review des ML-Kandidaten v4a (Re-Scoring beider
     Modelle, Aufschluesselung nach Spielzeitraum)

   Anonymisierung: keine Spielernamen, keine Steam- oder Account-IDs,
   keine Match-IDs. Demos heissen nur Demo A bis E.
   ────────────────────────────────────────────────────────────── */

export const STAND = '2026-12-28';

/* Trainingstabelle, gesamter Korpus */
export const KORPUS = {
  zeilen_gesamt: 1250382,
  von: '2024-10-01',
  bis: '2026-11-02',
  zeilen_gerankt: 221412,
  zeilen_unbekannt: 1028970,
  cheats_bestaetigt: 461,
  cheats_gerankt: 240,
  cheats_unbekannt: 221,
  exploits_bestaetigt: 195,
  okt_nov_gerankt: 194536,
  okt_nov_unbekannt: 1020279,
  lobby_groesse: 12,
};

/* Je Rang. zeilen/cheats/pro10k/exploits: alle gerankten Zeilen des
   Korpus. Alle uebrigen Spalten: ungelabelte gerankte Zeilen aus
   Oktober und November 2026 (okt_nov).
   very / notable: Anteil der Spieler-Matches, die das ausgelieferte
   Modell v3 als VeryNotable bzw. Notable markiert (Prozent).
   lobby_very / lobby_notable: rechnerischer Anteil der 12er-Lobbys
   mit mindestens einem markierten Spieler, 1 - (1 - p)^12.
   z_acc / z_hs: Median der helden-normierten Trefferquote bzw.
   Kopftrefferquote (Standardabweichungen).
   z_acc_35 / z_hs_4: Anteil mit z_acc >= 3,5 bzw. z_hs >= 4 (Prozent). */
export const RAENGE = [
  { rang: 'Initiate',  zeilen: 11616, cheats: 0,  pro10k: 0.00,  exploits: 2,  okt_nov: 10792, very_n: 1,  z_acc: -0.317, z_hs: 0.125,  very: 0.009, notable: 0.565, lobby_notable: 6.6,  lobby_very: 0.11, z_hs_4: 0.361, z_acc_35: 0.083 },
  { rang: 'Seeker',    zeilen: 27756, cheats: 3,  pro10k: 1.08,  exploits: 4,  okt_nov: 26019, very_n: 12, z_acc: -0.182, z_hs: 0.089,  very: 0.046, notable: 0.507, lobby_notable: 5.9,  lobby_very: 0.55, z_hs_4: 0.223, z_acc_35: 0.054 },
  { rang: 'Alchemist', zeilen: 28608, cheats: 18, pro10k: 6.29,  exploits: 5,  okt_nov: 26194, very_n: 23, z_acc: -0.100, z_hs: 0.011,  very: 0.088, notable: 0.542, lobby_notable: 6.3,  lobby_very: 1.05, z_hs_4: 0.153, z_acc_35: 0.115 },
  { rang: 'Arcanist',  zeilen: 26628, cheats: 16, pro10k: 6.01,  exploits: 7,  okt_nov: 23630, very_n: 32, z_acc: -0.019, z_hs: 0.006,  very: 0.135, notable: 0.576, lobby_notable: 6.7,  lobby_very: 1.61, z_hs_4: 0.140, z_acc_35: 0.135 },
  { rang: 'Ritualist', zeilen: 24624, cheats: 20, pro10k: 8.12,  exploits: 25, okt_nov: 20810, very_n: 39, z_acc: 0.023,  z_hs: -0.035, very: 0.187, notable: 0.764, lobby_notable: 8.8,  lobby_very: 2.23, z_hs_4: 0.115, z_acc_35: 0.231 },
  { rang: 'Emissary',  zeilen: 22632, cheats: 24, pro10k: 10.60, exploits: 21, okt_nov: 18425, very_n: 36, z_acc: 0.068,  z_hs: -0.034, very: 0.195, notable: 0.771, lobby_notable: 8.9,  lobby_very: 2.32, z_hs_4: 0.125, z_acc_35: 0.212 },
  { rang: 'Archon',    zeilen: 21444, cheats: 39, pro10k: 18.19, exploits: 20, okt_nov: 18235, very_n: 29, z_acc: 0.087,  z_hs: -0.044, very: 0.159, notable: 0.773, lobby_notable: 8.9,  lobby_very: 1.89, z_hs_4: 0.115, z_acc_35: 0.192, korridor: true },
  { rang: 'Oracle',    zeilen: 21168, cheats: 54, pro10k: 25.51, exploits: 28, okt_nov: 17729, very_n: 35, z_acc: 0.142,  z_hs: -0.057, very: 0.197, notable: 0.993, lobby_notable: 11.3, lobby_very: 2.34, z_hs_4: 0.192, z_acc_35: 0.237, korridor: true },
  { rang: 'Phantom',   zeilen: 21648, cheats: 29, pro10k: 13.40, exploits: 22, okt_nov: 19736, very_n: 49, z_acc: 0.207,  z_hs: -0.056, very: 0.248, notable: 1.003, lobby_notable: 11.4, lobby_very: 2.94, z_hs_4: 0.162, z_acc_35: 0.228, korridor: true },
  { rang: 'Ascendant', zeilen: 10404, cheats: 30, pro10k: 28.84, exploits: 13, okt_nov: 8746,  very_n: 10, z_acc: 0.272,  z_hs: -0.050, very: 0.114, notable: 0.995, lobby_notable: 11.3, lobby_very: 1.36, z_hs_4: 0.080, z_acc_35: 0.194, korridor: true },
  { rang: 'Eternus',   zeilen: 4884,  cheats: 7,  pro10k: 14.33, exploits: 7,  okt_nov: 4220,  very_n: 7,  z_acc: 0.540,  z_hs: -0.004, very: 0.166, notable: 1.374, lobby_notable: 15.3, lobby_very: 1.97, z_hs_4: 0.095, z_acc_35: 0.261 },
];

/* Schwellen des ausgelieferten Modells v3. VeryNotable: in allen drei
   Blickwinkeln (Spieler, Kontext, Lobby) im obersten Prozent der
   Referenz. Notable: Balanced-Policy, auf rund 1 Prozent markierte
   ungelabelte Spieler-Matches kalibriert. */
export const FLAGS = {
  very_schwelle_pct: 1,
  notable_ziel_pct: 1,
  z_acc_schwelle: 3.5,
  z_hs_schwelle: 4,
};

/* Benchmark aus 14 gemeldeten Cheater-Matches, Modell v3 vor allen
   Aenderungen. Prozentwerte wie im Benchmark-Bericht gerundet. */
export const BENCHMARK = {
  matches: 14,
  spieler_matches: 168,
  primaer: 16,
  duo: 4,
  kontrollen: 148,
  erkannt: 9,
  erkannt_pct: 56.2,
  very: 7,
  very_pct: 43.8,
  notable: 2,
  notable_pct: 12.5,
  hs99: 4,
  hs99_pct: 25.0,
  hs99_tage: 60,
  kontrollen_fp: 0,
  kontrollen_fp_pct: 0.0,
  verpasst: 7,
  pausiert: 9,
  body_zhs_von: -1.2,
  body_zhs_bis: 0.6,
};

/* Audit des neuen Body-Aim-Signals auf der eigenen Datenbank */
export const AUDIT = {
  einmal_accounts: 2145,
  einmal_treffer: 6,
  einmal_pct: 0.28,
  alle_matches: 2670,
  alle_treffer: 12,
  alle_pct: 0.45,
};

/* Ausloesebedingung des neuen Body-Aim-Signals */
export const BODYAIM = {
  min_treffer: 150,
  z_acc_min: 2.4,
  perzentil: 95,
  z_hs_max: 2.0,
};

/* Gemessene Kontrollwerte der 64-Hz-Replay-Telemetrie auf 6 Demos */
export const TELEMETRIE = {
  demos: 6,
  luft_von: 1.3,
  luft_bis: 3.1,
  kampf_von: 23,
  kampf_bis: 34,
  luft_kegel_grad: 45,
  luft_reichweite: 800,
  wallhit_von: 3,
  wallhit_bis: 10,
};

/* Die fuenf beobachteten Methoden */
export const METHODEN = [
  {
    name: 'Stat-Dumping',
    wie: 'Schüsse ins Leere außerhalb von Kämpfen drücken die öffentliche Trefferquote auf Normalmaß.',
    blind: 'Jeder Detektor, der nur die Gesamt-Trefferquote eines Matches sieht.',
    gegen: 'Replay trennt Kampfschüsse von Luftschüssen ohne Gegner im Kegel und ohne Schaden an irgendeinem Ziel.',
  },
  {
    name: 'Body-Aimbot und Toggling',
    wie: 'Der Aimlock zielt auf den Torso statt auf den Kopf und wird nur in einzelnen Kämpfen eingeschaltet.',
    blind: 'Kopftreffer-Regeln und 60-Tage-Profile, die nur die Kopftrefferquote messen.',
    gegen: 'Neutrales Forensik-Signal für dauerhaft hohe Trefferquote bei normaler Kopftrefferquote, ohne Shotgun-Helden.',
  },
  {
    name: 'Wallhack und ESP',
    wie: 'Verdeckte Gegner werden durch Wände verfolgt, Ecken werden vorgezielt.',
    blind: 'Alles, was nur Endstatistiken liest.',
    gegen: 'Sichtlinien-Tracking im Replay gegen die Kartengeometrie. Der Wall-Hit-Zähler bleibt bis zur Kalibrierung ausgeblendet.',
  },
  {
    name: 'Auto-Parry und Auto-Dodge',
    wie: 'Paraden und Ausweichbewegungen kommen schneller, als ein Mensch reagieren kann.',
    blind: 'Endstatistiken, in denen eine Parade nur eine Zahl ist.',
    gegen: 'Reaktionszeiten aus dem Replay für Paraden, auch gegen Angriffe von hinten. Ausweich-Fähigkeiten sind in Arbeit.',
  },
  {
    name: 'Booster-Duo',
    wie: 'Ein Cheater spielt gezielt in einer Party mit dem Account, der hochgezogen werden soll.',
    blind: 'Verfahren, die Party-Mitspieler pauschal mitverdächtigen.',
    gegen: 'Party-Beziehung strikt vom eigenen Aim-Wert des Mitspielers getrennt.',
  },
];

/* Pausen-Uhr in Source 2. Werte aus der Laufzeit-Probe (Demo A) und
   aus den gespeicherten Replay-Berichten vor und nach dem Fix.
   uh: Anteil der Zielzeit auf verdeckte Gegner, die zu diesem
   Zeitpunkt nicht aufgedeckt waren (Mittel ueber 12 Spieler).
   ht: summierte Sekunden "hidden tracking" im Match. */
export const PAUSE = {
  tick_hz: 64,
  tickbase_offset_ticks: 2976,
  tickbase_offset_s: 46.5,
  probes: 1841,
  segmente: 5,
  delta_s: -0.016,
  referenz_von: 0.20,
  referenz_bis: 0.22,
  referenz_demos: 2,
  paritaet_max_uh: 0.008,
  demos: [
    { label: 'Demo A', pausen: 4, sek: 114.6, uh_vor: 0.896, uh_nach: 0.189, ht_vor: 10.8, ht_nach: 0.5 },
    { label: 'Demo B', pausen: 4, sek: 25.3,  uh_vor: 0.724, uh_nach: 0.249, ht_vor: 7.8,  ht_nach: 0.0 },
    { label: 'Demo C', pausen: 2, sek: 43.1,  uh_vor: 0.323, uh_nach: 0.184, ht_vor: 1.8,  ht_nach: 0.0 },
    { label: 'Demo D', pausen: 2, sek: 20.2,  uh_vor: 0.300, uh_nach: 0.238, ht_vor: 4.6,  ht_nach: 4.6 },
    { label: 'Demo E', pausen: 4, sek: 69.2,  uh_vor: 0.367, uh_nach: 0.210, ht_vor: 4.6,  ht_nach: 3.4 },
  ],
};

export const REFERENZ_NEU = { matches: 2000, spieler: 24000 };

export const PAUSEN_KORPUS = {
  matches: 114, ohne: 52, mit: 62, ohne_pct: 0.2, mit_pct: 22.8, haufen: 15, haufen_min: 5,
};

export const REPLAY_TEST = {
  matches: 704,
  spieler: 8448,
  auc_gesamt: 0.96,
  signale: [
    { name: 'Trefferquote', auc: 0.98, gewertet: true },
    { name: 'Fadenkreuz am Gegner', sub: 'beim Schießen', auc: 0.92, gewertet: true },
    { name: 'Vorzielen', sub: 'schon am Ziel, als es auftaucht', auc: 0.81, gewertet: true, uhr: true },
    { name: 'Sofortschuss nach dem Zoomen', auc: 0.77, gewertet: true },
    { name: 'Schüsse auf verdeckte Gegner', auc: 0.72, gewertet: true, uhr: true },
    { name: 'Zielen auf verdeckte Gegner', auc: 0.68, gewertet: true, uhr: true },
    { name: 'Verfolgen verdeckter Gegner', auc: 0.66, gewertet: true, uhr: true },
    { name: 'Flicks', sub: 'ruckartig aufs Ziel', auc: 0.59, gewertet: false },
    { name: 'Silent Aim', sub: 'Schuss neben der Kamera, aber nah am Gegner', auc: 0.58, gewertet: false },
    { name: 'Snaps', sub: 'sprunghafte Kamera', auc: 0.45, gewertet: false },
  ],
  gruppen: [
    { name: 'Von Valve markiert', n: 335, strong: 84, notable: 180, typical: 70, wenig: 1 },
    { name: 'Nicht markiert, normale Matches', n: 4224, strong: 13, notable: 123, typical: 4076, wenig: 12 },
    { name: 'Nicht markiert, annullierte Matches', n: 3865, strong: 39, notable: 183, typical: 3630, wenig: 13 },
    { name: 'Nicht markiert, zwei Einzelfall-Matches', n: 24, strong: 0, notable: 2, typical: 22, wenig: 0 },
  ],
  alt_matches: 46,
  silent_vor: 0.70,
  silent_nach: 0.52,
  verfolgung_vor: 491,
  verfolgung_nach: 270,
  reaktion: { auc: 0.88, verdeckt_s: 1.5, fenster_s: 0.3, strong_vor: 90, strong_nach: 109, mind_notable: 267, normal_vor: 0.47, normal_nach: 0.58, replays: 711, matches: 703 },
  erste_markiert: 19,
  hs_markiert: 70,
  hs_andere: 20,
};

/* ML-Kandidat v4a gegen das ausgelieferte Modell v3 */
export const ML = {
  fpr_ziel_pct: 1,
  test_cheats: 91,
  matched_v3: 73,
  matched_v4a: 80,
  matched_v3_pct: 80.2,
  matched_v4a_pct: 87.9,
  gewinn_pp: 7.7,
  balanced_v3: 72,
  balanced_v4a: 80,
  auc_context_v3: 0.9795,
  auc_context_v4a: 0.9931,
  p_gt_0: 0.999,
  bags: 20,
  train_cheats: 331,
  train_cheats_alt: 137,
  train_negative: 859196,
  train_negative_alt: 2787,
  anteil_drei_tage: 99.4,
  era_auc_v3: [0.57, 0.57, 0.58],
  era_auc_v4a: [0.73, 0.81, 0.83],
  ttk_fehlt_alt: 90.4,
  ttk_fehlt_neu: 3.9,
  helden_alt: 26,
  helden_neu: 44,
  helden_nur_neu: 18,
  helden_nur_neu_anteil: 47,
  dez_n: 16,
  dez_v3: 9,
  dez_v4a: 9,
  dez_very_v3: 7,
  dez_very_v4a: 6,
  body_n: 12,
  body_v3: 12,
  body_v4a: 11,
  /* Versiegelter Test nach Spielzeitraum. fp: Anteil der ungelabelten
     Spieler-Matches, die die Balanced-Policy markiert (Prozent).
     cheats: gefundene Cheats unter n_cheats (Balanced-Policy),
     strikt: gefundene Cheats unter der Fewest-FP-Policy. */
  aeren: [
    { label: 'Okt 2024 bis Jun 2025', n: 847,   fp_v3: 3.42, fp_v4a: 38.02, n_cheats: 43, cheats_v3: 33, cheats_v4a: 40, strikt_v3: 29, strikt_v4a: 34 },
    { label: 'Jul bis Dez 2025',      n: 124,   fp_v3: 2.42, fp_v4a: 3.23,  n_cheats: 1,  cheats_v3: 1,  cheats_v4a: 1,  strikt_v3: 1,  strikt_v4a: 1 },
    { label: 'Jan bis Jun 2026',      n: 657,   fp_v3: 2.13, fp_v4a: 2.74,  n_cheats: 12, cheats_v3: 11, cheats_v4a: 11, strikt_v3: 9,  strikt_v4a: 9 },
    { label: 'Jul bis Sep 2026',      n: 386,   fp_v3: 3.11, fp_v4a: 4.92,  n_cheats: 12, cheats_v3: 8,  cheats_v4a: 9,  strikt_v3: 7,  strikt_v4a: 7 },
    { label: 'Okt bis Nov 2026',      n: 30000, fp_v3: 0.85, fp_v4a: 0.78,  n_cheats: 23, cheats_v3: 19, cheats_v4a: 19, strikt_v3: 15, strikt_v4a: 12 },
  ],
};

/* Ausblick: Replay-Korpus und naechste Bausteine */
export const AUSBLICK = {
  parquet_zeilen_ca: 7500000,
  badge_von: 93,
  badge_bis: 114,
  demos_ok: 10001,
  demos_gesamt: 10015,
  demos_hz: 16,
  schritte: [
    { was: 'Replay-Referenz neu bauen', stand: 'live seit 28. Dezember 2026', ziel: 'neu ausgewertete pausierte Matches bekommen wieder eine Replay-Einstufung, als Nächstes den Test aus Kapitel 5 damit wiederholen' },
    { was: '64-Hz-Validierungsebene', stand: 'geplant', ziel: 'Kampf-Trefferquote, Luftschüsse und Distanz-Kopftreffer über den extrahierten Replay-Korpus kalibrieren' },
    { was: 'Kugel-Geometrie für Wall-Hits', stand: 'geplant', ziel: 'eigenes Kollisionsmodell, Wall-Hit-Zähler erst zurück in die Ansicht, wenn er bei unter 0,5 Prozent der Kontrollspieler auslöst' },
    { was: 'Zeitlich gematchtes ML-Modell', stand: 'geplant', ziel: 'Kontrollen aus denselben Wochen und Patches wie die Cheats, Fehlalarme je Zeitraum und Era-AUC von höchstens etwa 0,6 als Pflichtzeilen' },
    { was: 'Ausweich-Reaktionen', stand: 'in Arbeit', ziel: 'Reaktionszeit von Ausweich-Fähigkeiten auf Projektile als weiteres Replay-Signal' },
  ],
};
