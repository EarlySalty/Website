# Base-Guardian-Analysepaket

## Status

Stand 28. Dezember 2026: SQL ausgeführt (DuckDB 2.0.1), synthetische Prüfung 31/31 bestanden, Zähleinheit belegt, Messung auf den öffentlichen Datendateien der Deadlock-API (`extract.py`, `analyze.py`). Lambda-Schreibweise in den Abfragen auf `lambda x:` umgestellt (`->` läuft ab DuckDB 2.0 nicht mehr).

## Dateien

- `ANALYSE-ERGAENZUNG.md`: Fragen, Zähleinheit, Ergebnisdarstellung und Freigabeschritte.
- `queries/audit.sql`: Vollständige, schreibgeschützte Prüfung von Fallzahlen, Ausschlüssen, fehlenden Rängen, Erstereignissen und Beobachtungsfenstern.
- `queries/first.sql`: Erstes Base-Guardian-Ereignis, Zeitpunkt, Ranggruppe, Soul-Lage, verbleibende Matchzeit und Verlauf der folgenden fünf Minuten.
- `queries/milestones.sql`: Erster, zweiter und dritter unterschiedlicher Eintrag je Besitzer-Team.
- `queries/counts.sql`: Eigene und gegnerische Verluste bei festen Spielzeiten.
- `core.sql`, `audit.sql`, `first.sql`, `milestones.sql`, `counts.sql`: Gemeinsame Abfragelogik und einzelne Ausgabezweige. Die vollständigen Dateien unter `queries/` sind aus diesen Teilen zusammengesetzt.
- `tests/run.sql`: Eigenständige synthetische Prüfsammlung für eine leere DuckDB-Sitzung. Sie enthält 21 künstliche Matches und 31 vorbereitete Assertions.
- `tests/setup.sql`, `tests/assertions.sql`: Bestandteile derselben Prüfsammlung.
- `extract.py`, `analyze.py`: Messung auf den Datendateien.
- `dump_files.json`: Datenstand und Dateiliste des veröffentlichten Laufs.
- `counting-unit/`: Belege zur Zähleinheit.
- `manifest.json`: Status und SHA-256-Prüfsummen, keine Ergebnisse.

## Anbindung an den bestehenden Auswertungspfad

Die Dateien unter `queries/` enthalten je eine SELECT-Abfrage in DuckDB-Syntax. Über `execute_query` (`https://api.deadlock-api.com/v1/mcp`) laufen sie nicht durch: Die Quelle bricht nach 45 Sekunden ab, auch bei kleinen Teilfenstern. Gerechnet wird deshalb ungeteilt auf den veröffentlichten Datendateien (`https://data.deadlock-api.com/v2/manifest.json`).

Voraussetzung: Python mit dem Paket `duckdb` 2.0.1 (Erweiterungen `httpfs` und `vortex`). Manifest in ein eigenes leeres Verzeichnis laden, dann:

```sh
python -I extract.py /pfad/manifest.json /pfad/p106.duckdb
python -I analyze.py /pfad/manifest.json /pfad/p106.duckdb
```

`extract.py` lädt aus allen Dateien der Partition 106 (Basis, Delta, Residual der aktuellen Generation) nur die benötigten Spalten ohne `account_id` und merkt sich geladene Dateien, ein Abbruch setzt also auf. `analyze.py` führt die vier Abfragen und `../base_window.sql` aus und schreibt `../base_{audit,first,milestones,counts,window}.json` mit Abrufzeit sowie `dump_files.json` mit Datenstand und Dateiliste.

## Synthetische Prüfung

```sh
duckdb -bail :memory: < tests/run.sql
```

Ergebnis am 28. Dezember 2026: 31 Assertions, 31 bestanden. Abgedeckt sind unter anderem Besitzer-/Angreifer-Zuordnung, Doppelzeilen, widersprüchliche Zeilen und Fallzeiten, Nullzeitstempel, fehlende Spieler und Telemetrie, Gleichzeitigkeit, fehlende oder veraltete Souls und die Grenzen fester Zeitpunkte.

`tests/run.sql` erzeugt temporäre Testtabellen und geht nicht an den öffentlichen Server.

## Datenregeln

Das Match-ID-Fenster bleibt [106000000, 107000000). Normal, Ranked und TeamWin werden wie im bestehenden Report gefiltert. Das Audit zählt 84.001 Kandidaten-Matches und 83.619 auswertbare. Das ist mehr als die 63.438 der Kapitel davor, weil die Quelle Matches im Fenster nachgeliefert hat.

Die neueste vollständige Spielerzeile wird je Match und Slot ausgewählt. Bei mehreren unterschiedlichen Zeilen mit demselben neuesten Zeitstempel wird das Match ausgeschlossen. Match-Metadaten müssen über die zwölf Spieler übereinstimmen. Die Metadaten müssen außerdem einen gültigen Core-Verlust des Verlierer-Teams enthalten. Damit wird ein insgesamt leerer Objective-Datensatz nicht als „kein Base Guardian gefallen“ ausgegeben. Dieser zusätzliche Filter kann beispielsweise Aufgabe-Matches ohne reguläres Endereignis ausschließen; das begrenzt die Vergleichbarkeit mit dem bisherigen Report.

Base-Ereignisse mit Zeitstempel null zählen nicht als zerstört. Identische Dubletten werden zusammengefasst. Verschiedene positive Zeitstempel für denselben Besitzer und dieselbe Base-ID werden nicht willkürlich auf den ersten oder letzten Wert reduziert; das betroffene Match wird ausgeschlossen.

Bei den Soul-Werten müssen zwölf verschiedene Spieler an derselben Stützstelle vorliegen. Für ein Ereignis wird eine gemeinsame Stützstelle strikt davor verwendet, maximal 300 Sekunden alt. Die Statistiken genau in der Ereignissekunde gehören nicht zur Vorher-Kontrolle.

Abbrecher sind grundsätzlich enthalten, soweit die übrigen Qualitätsbedingungen erfüllt sind. Die Ausgabe enthält zusätzliche Zähler zum Nachrechnen ohne markierte Abbrecher. Der Abbrecherstatus stammt aus `abandon_match_time_s > 0`.

Die Rohdaten werden von der Quelle nachträglich aktualisiert. Abfragen gegen verschiedene Snapshot-Stände können abweichende Nenner erzeugen. Für den publizierten Stand sind Snapshot beziehungsweise Abrufzeit, exakte Query und unveränderte Antwort zu archivieren.

## Ergebnisregeln

`attacker_wins / matches` beschreibt beim ersten Fall die beobachtete Siegquote des Angreifers. `defender_wins / matches` beschreibt Siege trotz des erfassten Verlusts. Die Spalten zu den folgenden fünf Minuten teilen sich in früh beendete und weiterlaufende Matches; Folgeereignisse der weiterlaufenden Matches verwenden deren Zahl als Nenner.

In den Verluststufen und Momentaufnahmen kann dasselbe Match beide Team-Perspektiven beitragen. `team_observations` und `distinct_matches` sind deshalb getrennt. Die Perspektiven sind keine unabhängigen Match-Beobachtungen. In der gespiegelten Matrix ergeben symmetrische Zustände wie 1:1 durch die Konstruktion genau 50 Prozent Siege; daraus wird kein eigener Befund abgeleitet. Für Unsicherheitsintervalle über solche Team-Beobachtungen ist eine Auswertung mit Match-Clustern erforderlich.

Die getrennten `map_version`-Ausgaben werden nicht ungeprüft zusammengemischt. `low`, `mid`, `high` bezeichnen die Badge-Gruppen 10 bis 49, 50 bis 79 und 80 bis 119. `all` ist jeweils die Gesamtgruppe. `unknown` bei Souls bezeichnet tatsächlich fehlende oder ungeeignete Messwerte.

Die Grundraten sind keine kausalen Gebäude-Effekte. Auch nach Aufteilung nach Souls bleiben Zeitpunkt, andere Objectives, Teamzusammensetzung und Spielverlauf mögliche Erklärungen. Die Momentaufnahmen betreffen zu diesem Zeitpunkt noch laufende Matches.

## Quellen und Ausgangsstand

- Öffentliche Datenquelle und MCP: https://deadlock-api.com/data-dumps
- MCP-Endpunkt: https://api.deadlock-api.com/v1/mcp
- API-Zuordnung von Base Guardians und Objective-Besitzer: https://github.com/deadlock-api/deadlock-api/blob/master/website/src/queries/tracker-queries.ts
- Bestehender Analyse-Branch: https://github.com/EarlySalty/Website/pull/141
- Ausgangscommit des vorhandenen Reports: `e7910e7e3e27c12c5023f5e2c7bf5725d39126ca`

## Zähleinheit

Je Lane und Team stehen zwei Base Guardians. Die Match-Metadaten führen je Lane und Team höchstens einen `BarrackBossLane`-Eintrag; seine Zeit entspricht dem Tod des zweiten Guardians. Ein Eintrag bedeutet also: beide Guardians dieser Lane sind gefallen. Belege und Gegenfälle (einzelne fehlende Zeitstempel) liegen unter `counting-unit/`.
