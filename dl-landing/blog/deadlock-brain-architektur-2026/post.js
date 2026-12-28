const BENCH = [
  { name: 'meta_stat (Hero)', sub: 'Live p95 auf v118 Head', bMs: 1667, aMs: 17.5, bBuf: 54400, aBuf: 5660 },
  { name: 'build_snapshot (30 h)', sub: 'Live max auf v118 Head', bMs: 1514, aMs: 4.5, bBuf: 67700, aBuf: 104 },
  { name: 'hero_profile (4 Sektionen)', sub: 'Cold Live auf v118 Head', bMs: 586, aMs: 1.4, bBuf: 15100, aBuf: 40 },
  { name: 'patch_history (CHANGES)', sub: 'Live p95 auf v119/v121 Head', bMs: 461, aMs: 28, bBuf: 23641, aBuf: 1284 },
  { name: 'silent_updates (60er Window)', sub: 'Live p95 vor/nach v124', bMs: 271.8, aMs: 30, bBuf: 18500, aBuf: 310 },
  { name: 'search_docs (Deadlock Seelen)', sub: 'Live p95 vor/nach v123', bMs: 133.5, aMs: 61.9, bBuf: 41716, aBuf: 8851 },
  { name: 'site_generation / version', sub: 'Full-Hash auf 1-Zeilen-Counter', bMs: 67, aMs: 0.2, bBuf: 900, aBuf: 2 },
]

const MONTHS = [
  { lbl: 'Mai', count: 2 },
  { lbl: 'Jun', count: 44 },
  { lbl: 'Jul', count: 94 },
  { lbl: 'Aug', count: 2 },
  { lbl: 'Sep', count: 469 },
  { lbl: 'Okt', count: 1179, peak: true },
  { lbl: 'Nov', count: 626 },
  { lbl: 'Dez*', count: 318 },
]

const PHASES = [
  {
    num: 'Phase 1',
    title: 'Prototyp und Rust-Port',
    date: 'Mai bis Jun. 2026 · 46 Commits',
    built: 'Start mit Python, SQLite und YouTube-Transkripten. Am 24. Juni kompletter Port in einen Cargo-Workspace und Wechsel auf strukturierte Spieldaten.',
    prob: 'Wiki-Scrapes brachen häufig ab. Build-Vorschläge kamen nur auf 0,35 Alignment mit echten Top-Builds.',
    sol: 'deadlock-data als Primärquelle angebunden, Build-Scorer auf 0,78 Alignment verbessert und Zero-Yield-Ledger gegen Endlos-Retries eingebaut.',
  },
  {
    num: 'Phase 2',
    title: 'Umzug von SQLite auf Postgres',
    date: 'Jul. bis Aug. 2026 · 96 Commits',
    built: 'Alle 36 Basistabellen nach PostgreSQL (sqlx) migriert, Steam- und Forum-Patchnotes direkt importiert und den ersten MCP-Server gebaut.',
    prob: 'Die SQLite-Brücke bremste parallele Abfragen aus. Forum-Patchnotes wechselten regelmäßig ihr Format.',
    sol: 'Reine Rust-Postgres-Runtime ohne SQLite, kanonische Patch-Timeline und Quarantäne für unsichere Forum-Einträge.',
  },
  {
    num: 'Phase 3',
    title: 'Production-Kern und P8-Rückbau',
    date: 'Sep. bis Okt. 2026 · 1.648 Commits',
    built: 'Eigene Brain-Postgres (raw, canon, serve, ops), brain-serve HTTP-API, SHA-256-Receipts, Build-Reasoner und kompletter Rückbau der Python-Reste (P8).',
    prob: 'Durch das schnelle Wachstum entstanden 11 verschachtelte Tool-Wrapper, 37 Mikro-Tools und schwere Read-Time-Views über Millionen Zeilen.',
    sol: 'Fester Publish-Vertrag mit Receipt-Prüfung, getrennte Secrets ohne Token-Dateien und ein sauberer Release- und Rollback-Ablauf.',
  },
  {
    num: 'Phase 4',
    title: 'Fix-Welle und Text-Gates',
    date: 'Nov. 2026 · 626 Commits',
    built: 'Multi-Turn-Dialoge, Discord-Channel-Leserechte, Objective-Regeln und eine nächtliche Release-Probe mit 60 Fragen.',
    prob: '52 % aller Commits waren fix:-Patches. Neun Text-Gates und 140 KB Prompt-Text im Rust-Code sorgten für Wiederholungen. Die Probe stand auf 97 %, echte Fragen bei 26,8 %.',
    sol: 'Nach dem 190-Fragen-Eval die Symptom-Fixes im Alt-Kernel gestoppt und ein vollständiges Architektur-Audit gemacht.',
  },
  {
    num: 'Phase 5',
    title: 'Audit, Causal Graph und Read-Heads',
    date: '7. bis 10. Dez. 2026 · ca. 190 Commits',
    built: 'Wissens-Merge in knowledge/, Causal Item Graph in Rust (dbrain-causal-graph), Doppel-Audit und feste SQL-Regeln.',
    prob: 'Live-History-Scans (bis 67.700 Buffers) und doppelte Tool-Läufe in final_validation führten zu 57014-Timeouts.',
    sol: 'O(1)-Ingest-Watermarks, Commit-Time Read-Heads (v112 bis v122) mit Generation-Swap und 1-Zeilen-Versionszähler. Timeouts fielen von 12 auf 0.',
  },
  {
    num: 'Phase 6',
    title: 'Core v2 (und Memory-Branches)',
    date: '10. bis 12. Dez. 2026 · ca. 128 Commits',
    built: 'Neuer Crate brain-core-v2 auf main (Migrationen v123 bis v125 live): durchgehend async, 6 Domain-Tools plus submit_answer, Pre-Resolver (< 5 ms) und Shadow-Tabelle.',
    prob: 'brain-core-v2 ist bereits migriert, aber noch nicht in brain-serve verdrahtet. Fünf Punkte in Paket 5 stehen vor dem Umschalten noch offen.',
    sol: 'Paket 5 fertigstellen, Schattenbetrieb und 190-Fragen-Vergleich fahren, danach umschalten und den alten Kernel entfernen.',
  },
]

const RAGS = [
  {
    title: 'Naive / Standard RAG',
    status: 'Verworfen',
    cls: 'br-status--rust',
    what: 'Texte in Stücke teilen, in einer Vektor-DB speichern und die obersten Treffer in den Prompt kopieren.',
    fit: 'Mischt alte und neue Patch-Stände und liegt bei konkreten Spielwerten oft daneben (rund 40 % Fehlerquote). Für Zahlen aus Deadlock ungeeignet.',
  },
  {
    title: 'Multi-Query RAG',
    status: 'Option für Docs',
    cls: 'br-status--gold',
    what: 'Das Modell formuliert mehrere Suchvarianten einer Frage und fasst die Treffer zusammen.',
    fit: 'Derzeit nicht aktiv. Sinnvoll für ungenau gestellte Guide- oder Community-Fragen, nicht nötig für exakte Helden- und Item-Lookups.',
  },
  {
    title: 'Hybrid Search RAG',
    status: 'Teilweise aktiv',
    cls: 'br-status--teal',
    what: 'Kombiniert Vektorsuche mit Volltextsuche (BM25/tsvector) über Reciprocal Rank Fusion (RRF).',
    fit: 'Bisher läuft nur die lexikalische Hälfte (Postgres tsvector und pg_trgm). Dense-Vektoren + RRF für Docs sind als nächster Ausbau geplant, damit auch Synonyme treffen.',
  },
  {
    title: 'Self-RAG',
    status: 'Abgeschafft',
    cls: 'br-status--rust',
    what: 'Ein Prüf-Schritt bewertet jede Antwort-Passage erneut auf Relevanz und Belegbarkeit.',
    fit: 'Im Alt-Kernel als neun Text-Gates plus Verifier-LLM nachgebaut. Ergebnis waren 24 Korrekturrunden auf 44 Fragen. Core v2 streicht diese Schleifen.',
  },
  {
    title: 'Corrective RAG (CRAG)',
    status: 'Ohne Zusatz-LLM',
    cls: 'br-status--gold',
    what: 'Stuft abgerufene Treffer vor der Antwort als brauchbar, mehrdeutig oder unbrauchbar ein.',
    fit: 'Core v2 bildet das ohne zweiten Modellaufruf über feste Tool-Zustände ab (ok, empty, not_found, timeout, unavailable).',
  },
  {
    title: 'GraphRAG',
    status: 'Im Einsatz',
    cls: 'br-status--teal',
    what: 'Folgt Kanten zwischen Entitäten in einem Knowledge-Graph statt nur Textblöcke zu suchen.',
    fit: 'Läuft als Rust-Crate dbrain-causal-graph (Hero-zu-Item Win-Lift und Counter-Kanten) zusammen mit canon.relation für Kit-Beziehungen.',
  },
  {
    title: 'Agentic RAG',
    status: 'Hauptmuster',
    cls: 'br-status--teal',
    what: 'Ein Agent wählt je nach Frage passende Werkzeuge aus und holt Daten aus mehreren Quellen.',
    fit: 'Passt zu gemischten Quellen (SQL, Graph, API, Discord, Docs). Core v2 bündelt das auf sechs Domain-Tools.',
  },
  {
    title: 'Multi-Hop RAG',
    status: 'Aktiv',
    cls: 'br-status--teal',
    what: 'Ein erster Abruf liefert Zwischenergebnisse, mit denen ein zweiter Abruf gezielt weiterfragt.',
    fit: 'Bisher brauchten auch einfache Fragen zwei Schritte (find_entity, dann get_hero). Der Pre-Resolver erledigt Schritt 1 im Speicher in unter 5 ms.',
  },
]

const INCIDENTS = [
  {
    cat: 'db',
    cls: 'br-status--teal',
    status: 'Gelöst (v112–v125)',
    title: 'Live-History-Scans sprengten das 500-ms-Limit (57014)',
    sym: 'meta_stat p95 lag bei 1.667 ms, build_snapshot bei 1.514 ms mit bis zu 67.700 Shared Buffers pro Abfrage.',
    cau: 'Views lasen zur Anfragezeit über Millionen append-only Zeilen. Opake SECURITY-DEFINER-Funktionen verhinderten Index-Pushdown.',
    fix: 'Commit-Time Read-Heads mit atomarem Generation-Swap (40 bis 104 Buffers) und feste EXPLAIN-Pflicht für jede SQL-Änderung.',
  },
  {
    cat: 'db',
    cls: 'br-status--teal',
    status: 'Gelöst (v113/v117)',
    title: 'final_validation führte alle DB-Tools erneut aus (22 von 25 Abbrüchen)',
    sym: 'Fertige Antworten brachen im letzten Schritt mit Zeitüberschreitung ab.',
    cau: 'Der Abschluss-Check rief alle Postgres-Tools komplett noch einmal auf und verdoppelte damit das Timeout-Risiko.',
    fix: '1-Zeilen-Versionszähler (0,14 ms) statt erneuter Tool-Ausführung. Ein fehlgeschlagener Re-Read bricht fertige Antworten nicht mehr ab.',
  },
  {
    cat: 'llm',
    cls: 'br-status--gold',
    status: 'Core v2 Cutover',
    title: 'Neun Text-Gates und Verifier-LLM erzeugten Korrekturschleifen',
    sym: '24 Nachbesserungsrunden auf 44 echte Fragen (jeweils +35k Tokens und +4 s) sowie 140 KB Prompt-Text im Rust-Code.',
    cau: 'Regex-Zahlenprüfung (value_gate) und Post-Hoc-Verifier lehnten richtige Antworten wegen Format- oder Datumsdetails ab.',
    fix: 'Core v2 entfernt die neun Repair-Loops und den Hot-Path-Verifier und nutzt stattdessen ein typisiertes submit_answer-Schema.',
  },
  {
    cat: 'llm',
    cls: 'br-status--gold',
    status: 'Core v2 Cutover',
    title: '60 feste Testfragen zeigten ein verzerrtes Bild',
    sym: 'Rund 200 LLM-Aufrufe pro Release (7 bis 8 Mio. Tokens) meldeten 97 % grün, während echte Fragen bei 26,8 % lagen.',
    cau: 'Monatelange Nachjustierung auf immer dieselben 60 Testformulierungen statt auf echte Chat-Fragen.',
    fix: '190 echte Twitch-Fragen als Haupt-Benchmark, eigener Probe-Slot und deterministischer Replay-Check.',
  },
  {
    cat: 'ops',
    cls: 'br-status--gold',
    status: 'Core v2 Cutover',
    title: '10-Minuten-Serverfrist gegen 65-Sekunden-Bot-Timeout',
    sym: 'Der Bot brach nach 65 s ab, während LLM-Runden und DB-Threads im Hintergrund noch minutenlang weiterliefen.',
    cau: 'Die Frist des Aufrufers wurde ignoriert, und blockierende Aufrufe in spawn_blocking ließen sich nicht sauber abbrechen.',
    fix: 'Durchgehend natives Async in Core v2 mit durchgereichter Aufrufer-Frist (maximal 60 s) und sofortigem CancellationToken.',
  },
  {
    cat: 'ops',
    cls: 'br-status--teal',
    status: 'Gelöst (Paket 0/1)',
    title: 'Unnötige Ingest-Läufe und Pool-Warmups (keep_warm)',
    sym: 'Unveränderte Quellen starteten 160-MB-Ingest-Läufe samt Folgejobs. Pool-Warmups erzeugten zusätzliche Last auf Postgres.',
    cau: 'Fehlende Änderungsprüfung vor dem Ingest und pauschale OnSuccess-Trigger ohne Diff-Check.',
    fix: 'O(1)-Watermark-Vorabprüfung (< 50 ms, Exit 0 bei unveränderten Daten), Trigger nur bei echtem Diff, keep_warm entfernt.',
  },
]

function renderArch(mode) {
  const el = document.getElementById('arch-svg-wrap')
  if (!el) return
  if (mode === 'before') {
    el.innerHTML = `
      <svg viewBox="0 0 880 236" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Vorher: Legacy Core v1 Ablauf">
        <defs>
          <marker id="aDim" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L8 5 L0 9 z" fill="#8d867a"/></marker>
          <marker id="aRust" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L8 5 L0 9 z" fill="#c9664c"/></marker>
        </defs>
        <text x="12" y="18" font-size="11" font-weight="700" fill="#e3917b" class="br-mono">Vorher: Legacy brain-kernel (sync in async, 37 Tools, 9 Repair-Loops)</text>

        <rect x="12" y="36" width="114" height="66" rx="8" fill="#161616" stroke="rgba(200,168,107,0.32)" stroke-width="1.3"/>
        <text x="69" y="60" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">Bot / Caller</text>
        <text x="69" y="76" text-anchor="middle" font-size="10" fill="#b5aea2">65 s Timeout</text>
        <text x="69" y="91" text-anchor="middle" font-size="9.5" fill="#e3917b">Frist ignoriert</text>

        <line x1="126" y1="69" x2="156" y2="69" stroke="#8d867a" stroke-width="1.5" marker-end="url(#aDim)"/>

        <rect x="160" y="36" width="154" height="66" rx="8" fill="#1c1312" stroke="#c9664c" stroke-width="1.3"/>
        <text x="237" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">brain-kernel</text>
        <text x="237" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">spawn_blocking (600 s)</text>
        <text x="237" y="91" text-anchor="middle" font-size="9.5" fill="#e3917b">~34k Tok · 140 KB Text</text>

        <line x1="314" y1="69" x2="344" y2="69" stroke="#8d867a" stroke-width="1.5" marker-end="url(#aDim)"/>

        <rect x="348" y="36" width="154" height="66" rx="8" fill="#1a1711" stroke="#c8a86b" stroke-width="1.3"/>
        <text x="425" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">11 Wrapper-Layer</text>
        <text x="425" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">37 Mikro-Tools</text>
        <text x="425" y="91" text-anchor="middle" font-size="9.5" fill="#efd49d">keep_warm + 3 Pools</text>

        <line x1="502" y1="69" x2="532" y2="69" stroke="#8d867a" stroke-width="1.5" marker-end="url(#aDim)"/>

        <rect x="536" y="36" width="156" height="66" rx="8" fill="#1c1312" stroke="#c9664c" stroke-width="1.3"/>
        <text x="614" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">Live History Views</text>
        <text x="614" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">15k bis 68k Buffers</text>
        <text x="614" y="91" text-anchor="middle" font-size="9.5" fill="#e3917b">57014 ab 500 ms</text>

        <line x1="692" y1="69" x2="722" y2="69" stroke="#8d867a" stroke-width="1.5" marker-end="url(#aDim)"/>

        <rect x="726" y="36" width="142" height="66" rx="8" fill="#1c1312" stroke="#c9664c" stroke-width="1.3"/>
        <text x="797" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">9 Gates + Verifier</text>
        <text x="797" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">final_validation Re-Run</text>
        <text x="797" y="91" text-anchor="middle" font-size="9.5" fill="#e3917b">22/25 Abbrüche hier</text>

        <path d="M 797 102 V 154 H 237 V 106" fill="none" stroke="#c9664c" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#aRust)"/>
        <rect x="372" y="139" width="290" height="28" rx="6" fill="#161616" stroke="#c9664c" stroke-width="1.2"/>
        <text x="517" y="157" text-anchor="middle" font-size="10.5" fill="#e3917b">Korrekturschleifen: 24× auf 44 Fragen (+35k Tok / +4 s)</text>

        <rect x="12" y="184" width="856" height="40" rx="8" fill="#161616" stroke="rgba(201,102,76,0.4)" stroke-width="1.2"/>
        <text x="28" y="209" font-size="11.5" font-weight="700" fill="#e3917b">Real-Eval Baseline:</text>
        <text x="165" y="209" font-size="11.5" fill="#f2eee6">51/190 korrekt (26,8 %) · 27 falsch abgelehnt · 25 Fehler · Median 13,8 s · p90 24,5 s</text>
      </svg>`
  } else {
    el.innerHTML = `
      <svg viewBox="0 0 880 236" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Nachher: Core v2 und Read-Head Ablauf">
        <defs>
          <marker id="aGold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L8 5 L0 9 z" fill="#c8a86b"/></marker>
          <marker id="aTeal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L8 5 L0 9 z" fill="#55978f"/></marker>
        </defs>
        <text x="12" y="18" font-size="11" font-weight="700" fill="#8fd2ca" class="br-mono">Nachher: Core v2 + Read-Heads (async, 6 Domain-Tools, kein Verifier-LLM)</text>

        <rect x="12" y="36" width="114" height="66" rx="8" fill="#161616" stroke="rgba(200,168,107,0.34)" stroke-width="1.3"/>
        <text x="69" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">Caller + Cache</text>
        <text x="69" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">Deadline ≤60 s</text>
        <text x="69" y="91" text-anchor="middle" font-size="9.5" fill="#8fd2ca">Scoped Cache</text>

        <line x1="126" y1="69" x2="152" y2="69" stroke="#c8a86b" stroke-width="1.5" marker-end="url(#aGold)"/>

        <rect x="156" y="36" width="144" height="66" rx="8" fill="#1a1711" stroke="#c8a86b" stroke-width="1.3"/>
        <text x="228" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">Pre-Resolver</text>
        <text x="228" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">Alias-Map im RAM</text>
        <text x="228" y="91" text-anchor="middle" font-size="9.5" fill="#8fd2ca">&lt; 5 ms · spart Hop 1</text>

        <line x1="300" y1="69" x2="326" y2="69" stroke="#c8a86b" stroke-width="1.5" marker-end="url(#aGold)"/>

        <rect x="330" y="36" width="158" height="66" rx="8" fill="#1a1711" stroke="#c8a86b" stroke-width="1.3"/>
        <text x="409" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">Async Engine v2</text>
        <text x="409" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">6 Domain-Tools · ≤10k Tok</text>
        <text x="409" y="91" text-anchor="middle" font-size="9.5" fill="#efd49d">Stabiler Prefix-Cache</text>

        <line x1="488" y1="69" x2="514" y2="69" stroke="#55978f" stroke-width="1.5" marker-end="url(#aTeal)"/>

        <rect x="518" y="36" width="174" height="66" rx="8" fill="#121b19" stroke="#55978f" stroke-width="1.3"/>
        <text x="605" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">Read-Heads + Graph</text>
        <text x="605" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">PG v112–v125 + Causal</text>
        <text x="605" y="91" text-anchor="middle" font-size="9.5" fill="#8fd2ca">p95 1 bis 62 ms · 0 Locks</text>

        <line x1="692" y1="69" x2="718" y2="69" stroke="#55978f" stroke-width="1.5" marker-end="url(#aTeal)"/>

        <rect x="722" y="36" width="146" height="66" rx="8" fill="#121b19" stroke="#55978f" stroke-width="1.3"/>
        <text x="795" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="#f2eee6">submit_answer</text>
        <text x="795" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">Festes Ausgabe-Schema</text>
        <text x="795" y="91" text-anchor="middle" font-size="9.5" fill="#8fd2ca">Version-Check 0,14 ms</text>

        <rect x="12" y="120" width="276" height="46" rx="8" fill="#161616" stroke="rgba(200,168,107,0.22)" stroke-width="1.1"/>
        <text x="26" y="139" font-size="11" font-weight="700" fill="#f2eee6">Zugriffsrechte im Server-Code</text>
        <text x="26" y="155" font-size="10" fill="#b5aea2">Channel-Leserechte und Scopes vor dem LLM-Aufruf</text>

        <rect x="302" y="120" width="276" height="46" rx="8" fill="#161616" stroke="rgba(200,168,107,0.22)" stroke-width="1.1"/>
        <text x="316" y="139" font-size="11" font-weight="700" fill="#f2eee6">Zwei Pools (Read + Async Trace)</text>
        <text x="316" y="155" font-size="10" fill="#b5aea2">Kein synchroner COMMIT/fsync auf dem Antwortpfad</text>

        <rect x="592" y="120" width="276" height="46" rx="8" fill="#161616" stroke="rgba(200,168,107,0.22)" stroke-width="1.1"/>
        <text x="606" y="139" font-size="11" font-weight="700" fill="#f2eee6">Atomarer Generation-Swap</text>
        <text x="606" y="155" font-size="10" fill="#b5aea2">Rechenarbeit beim Publish, Reader lesen ohne Locks</text>

        <rect x="12" y="184" width="856" height="40" rx="8" fill="#121b19" stroke="rgba(85,151,143,0.45)" stroke-width="1.2"/>
        <text x="28" y="209" font-size="11.5" font-weight="700" fill="#8fd2ca">Stand und Cutover-Ziel:</text>
        <text x="190" y="209" font-size="11.5" fill="#f2eee6">Read-Heads live (0× 57014, 26/27 Rerun) · Core v2 Ziel: ≥ 70 % korrekt · Median &lt; 6 s · Cache ≥ 85 %</text>
      </svg>`
  }
}

function renderBench(metric) {
  const box = document.getElementById('bench-container')
  if (!box) return
  const maxV = metric === 'latency' ? 1700 : 68000
  const unit = metric === 'latency' ? 'ms' : 'Buffers'
  box.innerHTML = BENCH.map((d) => {
    const b = metric === 'latency' ? d.bMs : d.bBuf
    const a = metric === 'latency' ? d.aMs : d.aBuf
    const pb = Math.max(2, Math.min(100, (b / maxV) * 100))
    const pa = Math.max(1.2, Math.min(100, (a / maxV) * 100))
    const ratio = b / Math.max(a, 0.1)
    const factor = ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)
    return `
      <div class="br-bench-row">
        <div class="br-bench-top">
          <div><span class="br-bench-name">${d.name}</span> <span class="br-bench-note">(${d.sub})</span></div>
          <div class="br-mono" style="font-size:0.78rem;">
            <span style="color:var(--bone-faint);">${b.toLocaleString('de-DE')}</span> →
            <strong style="color:#8fd2ca;">${a.toLocaleString('de-DE')} ${unit}</strong>
            <span style="color:var(--gold-bright);">(${factor}×)</span>
          </div>
        </div>
        <div class="br-track"><div class="br-fill br-fill--before" style="width:${pb}%"></div></div>
        <div class="br-track"><div class="br-fill br-fill--after" style="width:${pa}%"></div></div>
      </div>`
  }).join('')
}

function renderIncidents(cat) {
  const grid = document.getElementById('inc-grid')
  if (!grid) return
  const list = cat === 'all' ? INCIDENTS : INCIDENTS.filter((i) => i.cat === cat)
  grid.innerHTML = list.map((i) => `
    <article class="br-inc-card">
      <div class="br-inc-top">
        <h3 class="br-inc-title">${i.title}</h3>
        <span class="br-status ${i.cls} br-mono">${i.status}</span>
      </div>
      <div class="br-inc-rows">
        <div class="br-inc-row"><span class="br-inc-k">Symptom</span><span>${i.sym}</span></div>
        <div class="br-inc-row"><span class="br-inc-k">Ursache</span><span>${i.cau}</span></div>
        <div class="br-inc-row"><span class="br-inc-k" style="color:#8fd2ca;">Änderung</span><span>${i.fix}</span></div>
      </div>
    </article>`).join('')
}

function init() {
  const ragGrid = document.getElementById('rag-grid')
  if (ragGrid) {
    ragGrid.innerHTML = RAGS.map((r) => `
      <article class="br-rag-card">
        <div class="br-rag-head">
          <div class="br-rag-name">${r.title}</div>
          <span class="br-status ${r.cls} br-mono">${r.status}</span>
        </div>
        <p class="br-rag-what">${r.what}</p>
        <div class="br-rag-fit">${r.fit}</div>
      </article>`).join('')
  }

  const vel = document.getElementById('vel-chart')
  if (vel) {
    vel.innerHTML = MONTHS.map((m) => {
      const h = Math.max(7, Math.round((m.count / 1179) * 134))
      return `
        <div class="br-vel-col ${m.peak ? 'is-peak' : ''}" title="${m.lbl} 2026: ${m.count} Commits">
          <div class="br-vel-val br-mono">${m.count}</div>
          <div class="br-vel-bar" style="height:${h}px"></div>
          <div class="br-vel-lbl br-mono">${m.lbl}</div>
        </div>`
    }).join('')
  }

  const tl = document.getElementById('timeline')
  if (tl) {
    tl.innerHTML = PHASES.map((p) => `
      <article class="br-tl-item">
        <div>
          <span class="br-tl-phase br-mono">${p.num}</span>
          <div class="br-tl-title">${p.title}</div>
          <div class="br-tl-date br-mono">${p.date}</div>
        </div>
        <div class="br-tl-cols">
          <div class="br-tl-box"><strong>Gebaut</strong>${p.built}</div>
          <div class="br-tl-box br-tl-box--prob"><strong>Problem</strong>${p.prob}</div>
          <div class="br-tl-box br-tl-box--sol"><strong>Änderung</strong>${p.sol}</div>
        </div>
      </article>`).join('')
  }

  document.querySelectorAll('#arch-toggle button').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#arch-toggle button').forEach((x) => x.classList.toggle('is-active', x === b))
      renderArch(b.dataset.mode)
    })
  })

  document.querySelectorAll('#bench-toggle button').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#bench-toggle button').forEach((x) => x.classList.toggle('is-active', x === b))
      renderBench(b.dataset.metric)
    })
  })

  document.querySelectorAll('#inc-filters button').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#inc-filters button').forEach((x) => x.classList.toggle('is-active', x === b))
      renderIncidents(b.dataset.cat)
    })
  })

  renderArch('after')
  renderBench('latency')
  renderIncidents('all')
}

init()
