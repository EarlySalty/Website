const BENCH = [
  { name: 'meta_stat (Hero)', sub: 'Live p95 → v118 Head', bMs: 1667, aMs: 17.5, bBuf: 54400, aBuf: 5660 },
  { name: 'build_snapshot (30 h)', sub: 'Live max → v118 Head', bMs: 1514, aMs: 4.5, bBuf: 67700, aBuf: 104 },
  { name: 'hero_profile (4 Sektionen)', sub: 'Cold Live → v118 Head', bMs: 586, aMs: 1.4, bBuf: 15100, aBuf: 40 },
  { name: 'patch_history (CHANGES)', sub: 'Live p95 → v119/v121 Head', bMs: 461, aMs: 28, bBuf: 23641, aBuf: 1284 },
  { name: 'silent_updates (60er Window)', sub: 'Live p95 vor/nach v124', bMs: 271.8, aMs: 30, bBuf: 18500, aBuf: 310 },
  { name: 'search_docs (Deadlock Seelen)', sub: 'Live p95 vor/nach v123', bMs: 133.5, aMs: 61.9, bBuf: 41716, aBuf: 8851 },
  { name: 'site_generation / version', sub: 'Full-Hash → 1-Zeilen-Counter', bMs: 67, aMs: 0.2, bBuf: 900, aBuf: 2 },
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
    num: 'Phase 01',
    title: 'Prototyp → Rust-Port',
    date: 'Mai – Jun 2026 · 46 Commits',
    built: 'Start mit Python, SQLite & YouTube-Transcripts. Am 24.06. kompletter Port in einen Cargo-Workspace und Wechsel auf strukturierte Spieldaten.',
    prob: 'Wiki-Scrapes waren brüchig, Build-Vorschläge erreichten nur 0.35 Alignment mit echten Top-Builds.',
    sol: 'Trusted Source deadlock-data angebunden, Build-Scorer auf 0.78 Alignment gehoben, Zero-Yield-Ledger gegen Endlos-Retries.',
  },
  {
    num: 'Phase 02',
    title: 'SQLite → Postgres Cutover',
    date: 'Jul – Aug 2026 · 96 Commits',
    built: 'Migration aller 36 Basistabellen nach PostgreSQL (sqlx), direkter Import von Steam- & Forum-Patchnotes sowie erster MCP-Server.',
    prob: 'SQLite-Brücke bremste parallele Zugriffe; Forum-Patchnotes wechselten ständig ihr Format.',
    sol: 'Native Rust-PG-Runtime ohne SQLite, kanonische Patch-Timeline und Quarantäne für unsichere Forum-Claims.',
  },
  {
    num: 'Phase 03',
    title: 'Production-Kern & P8-Abriss',
    date: 'Sep – Okt 2026 · 1.648 Commits',
    built: 'Eigene Brain-Postgres (raw / canon / serve / ops), brain-serve HTTP-API, SHA-256-Receipts, Build-Reasoner und kompletter Abriss aller Python-Altlasten (P8).',
    prob: 'Rasantes Wachstum erzeugte 11 verschachtelte Tool-Wrapper, 37 Mikro-Tools und schwere Read-Time-Views über Millionen Zeilen.',
    sol: 'Strikter Publish-Vertrag mit Receipt-Audit, Secrets-Trennung ohne Token-Dateien und sauberer Release-/Rollback-Helper.',
  },
  {
    num: 'Phase 04',
    title: 'Die Fix-Spirale & Text-Gates',
    date: 'Nov 2026 · 626 Commits',
    built: 'Multi-Turn-Dialoge, Discord-Channel-Leserechte, Objective-Regeln und nächtliche 60-Fragen-Release-Probe.',
    prob: '52 % aller Commits waren fix:-Patches. 9 Text-Rejection-Loops + 140 KB Rust-Prosa. Probe meldete 97 %, echte Fragen lagen bei 26,8 %.',
    sol: 'Erkenntnis nach dem 190-Fragen-Real-Eval: Symptom-Fixes im Alt-Kernel stoppen, tiefes Architektur-Audit fahren.',
  },
  {
    num: 'Phase 05',
    title: 'Audit, Causal Graph & Heads',
    date: '7.–10. Dez 2026 · ~190 Commits',
    built: 'Wissens-Merge in knowledge/, Pure-Rust Causal Item Intelligence Graph (dbrain-causal-graph), Doppel-Audit und feste SQL-Architekturregeln.',
    prob: 'Live-History-Scans (bis 67k Buffers) und doppelte Tool-Re-Execution in final_validation sorgten für 57014-Timeouts.',
    sol: 'O(1)-Ingest-Watermarks, Commit-Time Head-Tabellen (v112–v122) mit Generation-Swap und 1-Zeilen-Version. Timeouts: 12 → 0.',
  },
  {
    num: 'Phase 06',
    title: 'Clean-Slate Core v2 (+ Memory)',
    date: '10.–12. Dez 2026 · ~128 Commits',
    built: 'Neuer Crate brain-core-v2 auf main (v123–v125 live): 100 % async, 6 Domain-Tools + submit_answer, Pre-Resolver (< 5 ms), Shadow-Tabelle.',
    prob: 'brain-core-v2 ist bereits live-migriert, aber noch nicht in brain-serve verdrahtet — 5 Blocker in Paket 5 stehen noch vor dem Switch.',
    sol: 'Paket 5 abschließen, Schattenbetrieb + 190-Fragen-Vorher/Nachher-Beweis fahren, dann Cutover und Abriss des Alt-Kernels.',
  },
]

const RAGS = [
  {
    num: '01',
    title: 'Naive / Standard RAG',
    status: 'Bewusst verworfen',
    pill: 'br-pill--rust',
    icon: '<rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 9h8M8 13h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    what: 'Texte chunken → Vektor-DB → Top-k-Abschnitte in den Prompt.',
    fit: 'Verwechselt Patch-Stände und halluziniert Spielwerte (~40 % Fehlerquote). Für Deadlock-Zahlen unbrauchbar.',
  },
  {
    num: '02',
    title: 'Multi-Query RAG',
    status: 'Option für Docs',
    pill: 'br-pill--gold',
    icon: '<circle cx="6" cy="12" r="2.2" fill="currentColor"/><circle cx="18" cy="6" r="2.2" fill="currentColor"/><circle cx="18" cy="12" r="2.2" fill="currentColor"/><circle cx="18" cy="18" r="2.2" fill="currentColor"/><path d="M8.2 12 L15.8 6 M8.2 12 H15.8 M8.2 12 L15.8 18" stroke="currentColor" stroke-width="1.5"/>',
    what: 'LLM erzeugt mehrere Suchvarianten und dedupliziert Treffer.',
    fit: 'Aktuell nicht aktiv. Lohnt sich gezielt für unklare Community-/Guide-Fragen, nicht für exakte Helden-Lookups.',
  },
  {
    num: '03',
    title: 'Hybrid Search RAG',
    status: 'Halb aktiv → Upgrade!',
    pill: 'br-pill--teal',
    icon: '<path d="M5 7h6M5 17h6M13 12h6M11 7l2 5-2 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    what: 'Semantische Vektorsuche + Keyword/BM25 + Rank Fusion (RRF).',
    fit: 'Heute nur lexikalisch (Postgres tsvector + pg_trgm). Mit Dense-Vektoren + RRF für Docs werden auch Synonyme sicher gefunden.',
  },
  {
    num: '04',
    title: 'Self-RAG',
    status: 'Anti-Pattern gelernt',
    pill: 'br-pill--rust',
    icon: '<path d="M12 4a8 8 0 1 1-6.5 3.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M5 3v4.5h4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    what: 'Selbst-Reflexion prüft jedes Segment auf Relevanz & Support.',
    fit: 'Im Alt-Kernel als 9 Text-Gates + Verifier-LLM nachgebaut → 24 Repair-Runden auf 44 Fragen. Core v2 streicht diese Schleifen.',
  },
  {
    num: '05',
    title: 'Corrective RAG (CRAG)',
    status: 'Deterministisch gelöst',
    pill: 'br-pill--gold',
    icon: '<path d="M12 3l8 4v5c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V7l8-4z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9 12l2 2 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    what: 'Bewertet Treffer (Correct / Ambiguous / Incorrect) vor der Antwort.',
    fit: 'Core v2 löst das ohne Zusatz-LLM über explizite ToolStates (ok | empty | not_found | timeout | unavailable).',
  },
  {
    num: '06',
    title: 'GraphRAG',
    status: 'Stark im Einsatz',
    pill: 'br-pill--violet',
    icon: '<circle cx="6" cy="7" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="18" cy="7" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="18" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.5 7h7M7.3 9.2l3.5 6.5M16.7 9.2l-3.5 6.5" stroke="currentColor" stroke-width="1.6"/>',
    what: 'Traversiert Entitäten & Beziehungen über einen Knowledge-Graph.',
    fit: 'Pure-Rust Causal Item Graph (Hero → Item Win-Lift & Counter-Kanten) plus canon.relation für Kit-Abhängigkeiten.',
  },
  {
    num: '07',
    title: 'Agentic RAG',
    status: 'Unser Kernmuster',
    pill: 'br-pill--green',
    icon: '<rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    what: 'Agent plant Retrieval, wählt passende Tools und sammelt Evidenz.',
    fit: 'Perfekt für Multi-Source-Daten (SQL, Graph, API, Discord, Docs). Core v2 bündelt alles auf 6 klare Domain-Tools.',
  },
  {
    num: '08',
    title: 'Multi-Hop RAG',
    status: 'Aktiv + beschleunigt',
    pill: 'br-pill--green',
    icon: '<circle cx="5" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="19" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M7.5 12h2M14.5 12h2" stroke="currentColor" stroke-width="1.7"/>',
    what: 'Hop 1 liefert Zwischen-Evidenz, die den zweiten Retrieval-Schritt steuert.',
    fit: 'Standardfragen sparten bisher keinen Hop (find_entity → get_hero). Der Pre-Resolver eliminiert Hop 1 in < 5 ms.',
  },
]

const INCIDENTS = [
  {
    cat: 'db',
    pill: 'br-pill--green',
    status: 'Gelöst (v112–v125)',
    title: 'Live-History-Scans sprengten das 500-ms-Limit (SQLSTATE 57014)',
    sym: 'meta_stat p95 bei 1.667 ms, build_snapshot 1.514 ms — bis zu 67.700 Shared Buffers pro Call.',
    cau: 'Views scannten Millionen append-only Zeilen zur Lesezeit; opake SECURITY-DEFINER-Funktionen verhinderten Index-Pushdown.',
    fix: 'Commit-Time Head-Tabellen mit atomarem Generation-Swap (40–104 Buffers) + verbindliche EXPLAIN-Pflicht.',
  },
  {
    cat: 'db',
    pill: 'br-pill--green',
    status: 'Gelöst (v113/v117)',
    title: 'final_validation re-exekutierte alle DB-Tools (22 von 25 Abbrüchen)',
    sym: 'Fertige Antworten brachen im letzten Schritt mit „Zeitgrenze für Spielwerte“ ab.',
    cau: 'Der Abschluss-Check führte alle Postgres-Tools komplett erneut aus — doppeltes Timeout-Risiko bei jeder Antwort.',
    fix: '1-Zeilen-Versionszähler (0,14 ms) statt Tool-Re-Execution; fehlgeschlagener Re-Read bricht Antworten nie mehr ab.',
  },
  {
    cat: 'llm',
    pill: 'br-pill--gold',
    status: 'Core v2 Cutover',
    title: '9 Text-Prügel-Gates & Verifier-LLM verursachten Repair-Stürme',
    sym: '24 Repair-Runden auf 44 echte Fragen (je +35k Tokens, +4 s); 140 KB Prompt-Prosa in Rust kompiliert.',
    cau: 'Regex-Zahlenpolizei (value_gate) und Post-Hoc-Verifier lehnten richtige Antworten über Datums-/Format-Details ab.',
    fix: 'Core v2 entfernt alle 9 Repair-Loops & den Hot-Path-Verifier und nutzt ein striktes submit_answer-Schema.',
  },
  {
    cat: 'llm',
    pill: 'br-pill--gold',
    status: 'Core v2 Cutover',
    title: '95 % Probe-Traffic & Blindflug durch 60 statische Testfragen',
    sym: '200 LLM-Calls pro Release (7–8 Mio. Tokens) zeigten 97 % grün, während echte Fragen bei 26,8 % lagen.',
    cau: 'Monatelange Optimierung auf die immer gleichen 60 Probe-Formulierungen statt echter Nutzerfragen.',
    fix: '190 echte Twitch-Fragen als Haupt-Benchmark, eigener Probe-Slot und deterministischer Replay-Check.',
  },
  {
    cat: 'ops',
    pill: 'br-pill--gold',
    status: 'Core v2 Cutover',
    title: '10-Min-Server-Deadline vs. 65-s-Bot-Timeout + spawn_blocking',
    sym: 'Bot brach nach 65 s ab, aber LLM-Runden und DB-Threads liefen im Hintergrund minutenlang weiter.',
    cau: 'Caller-Deadlines wurden ignoriert und blockierende Calls in spawn_blocking nicht sauber abgebrochen.',
    fix: 'Durchgehend natives Async in Core v2 mit Caller-Deadline (Cap ≤60 s) und sofortigem CancellationToken.',
  },
  {
    cat: 'ops',
    pill: 'br-pill--green',
    status: 'Gelöst (Paket 0/1)',
    title: 'No-Op-Ingest-Kaskaden & Pool-Sabotage durch keep_warm',
    sym: 'Jobs starteten bei unveränderten Quellen 160-MB-Läufe plus Downstream-Kaskaden; Pool-Warmups belasteten PG.',
    cau: 'Fehlende Change-Watermarks und pauschale OnSuccess-Trigger ohne Änderungsprüfung.',
    fix: 'O(1)-Watermark-Vorabcheck (< 50 ms, Exit 0 bei No-Op), Path-Trigger nur bei Diff, keep_warm entfernt.',
  },
]

function renderArch(mode) {
  const el = document.getElementById('arch-svg-wrap')
  if (!el) return
  if (mode === 'before') {
    el.innerHTML = `
      <svg viewBox="0 0 880 236" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Vorher: Legacy Core v1 Architektur">
        <defs>
          <marker id="aDim" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L8 5 L0 9 z" fill="#8d867a"/></marker>
          <marker id="aRust" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L8 5 L0 9 z" fill="#dd6a4d"/></marker>
        </defs>
        <text x="12" y="18" font-size="11" font-weight="800" fill="#f4957c" class="br-mono">VORHER · LEGACY BRAIN-KERNEL (SYNC-IN-ASYNC, 37 TOOLS, 9 REPAIR-LOOPS)</text>

        <rect x="12" y="36" width="114" height="66" rx="10" fill="#161616" stroke="rgba(200,168,107,0.32)" stroke-width="1.4"/>
        <text x="69" y="60" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">Bot / Caller</text>
        <text x="69" y="76" text-anchor="middle" font-size="10" fill="#b5aea2">65 s Timeout</text>
        <text x="69" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#f4957c">Frist ignoriert</text>

        <line x1="126" y1="69" x2="156" y2="69" stroke="#8d867a" stroke-width="1.6" marker-end="url(#aDim)"/>

        <rect x="160" y="36" width="154" height="66" rx="10" fill="#211412" stroke="#dd6a4d" stroke-width="1.5"/>
        <text x="237" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">brain-kernel</text>
        <text x="237" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">spawn_blocking (600 s)</text>
        <text x="237" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#f4957c">~34k Tok · 140 KB Prosa</text>

        <line x1="314" y1="69" x2="344" y2="69" stroke="#8d867a" stroke-width="1.6" marker-end="url(#aDim)"/>

        <rect x="348" y="36" width="154" height="66" rx="10" fill="#1d1810" stroke="#c8a86b" stroke-width="1.5"/>
        <text x="425" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">11 Wrapper-Layer</text>
        <text x="425" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">37 Mikro-Tools</text>
        <text x="425" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#efd49d">keep_warm + 3 Pools</text>

        <line x1="502" y1="69" x2="532" y2="69" stroke="#8d867a" stroke-width="1.6" marker-end="url(#aDim)"/>

        <rect x="536" y="36" width="156" height="66" rx="10" fill="#211412" stroke="#dd6a4d" stroke-width="1.5"/>
        <text x="614" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">Live History Views</text>
        <text x="614" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">15k–68k Shared Buffers</text>
        <text x="614" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#f4957c">57014 @ 500 ms</text>

        <line x1="692" y1="69" x2="722" y2="69" stroke="#8d867a" stroke-width="1.6" marker-end="url(#aDim)"/>

        <rect x="726" y="36" width="142" height="66" rx="10" fill="#211412" stroke="#dd6a4d" stroke-width="1.5"/>
        <text x="797" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">9 Gates + Verifier</text>
        <text x="797" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">final_validation Re-Run</text>
        <text x="797" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#f4957c">22/25 Abbrüche hier</text>

        <path d="M 797 102 V 154 H 237 V 106" fill="none" stroke="#dd6a4d" stroke-width="1.7" stroke-dasharray="5 4" marker-end="url(#aRust)"/>
        <rect x="372" y="139" width="290" height="28" rx="14" fill="#161616" stroke="#dd6a4d" stroke-width="1.3"/>
        <text x="517" y="157" text-anchor="middle" font-size="10.5" font-weight="700" fill="#f4957c">Repair-Pingpong: 24× auf 44 Fragen (+35k Tok / +4 s)</text>

        <rect x="12" y="184" width="856" height="40" rx="10" fill="#161616" stroke="rgba(221,106,77,0.4)" stroke-width="1.2"/>
        <text x="28" y="209" font-size="11.5" font-weight="800" fill="#f4957c">Real-Eval Baseline:</text>
        <text x="165" y="209" font-size="11.5" fill="#f2eee6">51/190 voll korrekt (26,8 %) · 27 falsch abgelehnt · 25 Errors · Median 13,8 s · p90 24,5 s</text>
      </svg>`
  } else {
    el.innerHTML = `
      <svg viewBox="0 0 880 236" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Nachher: Core v2 + Read-Head Architektur">
        <defs>
          <marker id="aGold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L8 5 L0 9 z" fill="#c8a86b"/></marker>
          <marker id="aGreen" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L8 5 L0 9 z" fill="#66b39b"/></marker>
        </defs>
        <text x="12" y="18" font-size="11" font-weight="800" fill="#8ee0c5" class="br-mono">NACHHER · BRAIN CORE V2 + READ-HEADS (NATIV ASYNC, 6 DOMAIN-TOOLS, 0 VERIFIER)</text>

        <rect x="12" y="36" width="114" height="66" rx="10" fill="#161616" stroke="rgba(200,168,107,0.34)" stroke-width="1.4"/>
        <text x="69" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">Caller + Cache</text>
        <text x="69" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">Deadline ≤60 s</text>
        <text x="69" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#8ee0c5">Scoped Cache</text>

        <line x1="126" y1="69" x2="152" y2="69" stroke="#c8a86b" stroke-width="1.6" marker-end="url(#aGold)"/>

        <rect x="156" y="36" width="144" height="66" rx="10" fill="#1b1811" stroke="#c8a86b" stroke-width="1.5"/>
        <text x="228" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">Pre-Resolver</text>
        <text x="228" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">In-Memory Alias-Map</text>
        <text x="228" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#8ee0c5">&lt; 5 ms · spart Hop 1</text>

        <line x1="300" y1="69" x2="326" y2="69" stroke="#c8a86b" stroke-width="1.6" marker-end="url(#aGold)"/>

        <rect x="330" y="36" width="158" height="66" rx="10" fill="#1b1811" stroke="#efd49d" stroke-width="1.5"/>
        <text x="409" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">Async Engine v2</text>
        <text x="409" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">6 Domain-Tools · ≤10k Tok</text>
        <text x="409" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#efd49d">Byte-stabiler Prefix</text>

        <line x1="488" y1="69" x2="514" y2="69" stroke="#66b39b" stroke-width="1.6" marker-end="url(#aGreen)"/>

        <rect x="518" y="36" width="174" height="66" rx="10" fill="#111d19" stroke="#66b39b" stroke-width="1.5"/>
        <text x="605" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">Read-Heads + Graph</text>
        <text x="605" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">PG v112–v125 + Causal</text>
        <text x="605" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#8ee0c5">p95 1–62 ms · 0 Locks</text>

        <line x1="692" y1="69" x2="718" y2="69" stroke="#66b39b" stroke-width="1.6" marker-end="url(#aGreen)"/>

        <rect x="722" y="36" width="146" height="66" rx="10" fill="#111d19" stroke="#66b39b" stroke-width="1.5"/>
        <text x="795" y="59" text-anchor="middle" font-size="12" font-weight="800" fill="#f2eee6">submit_answer</text>
        <text x="795" y="75" text-anchor="middle" font-size="10" fill="#b5aea2">Typisiertes Schema</text>
        <text x="795" y="91" text-anchor="middle" font-size="9.5" font-weight="700" fill="#8ee0c5">Version-Check 0,14 ms</text>

        <rect x="12" y="120" width="276" height="46" rx="9" fill="#161616" stroke="rgba(200,168,107,0.22)" stroke-width="1.2"/>
        <text x="26" y="139" font-size="11" font-weight="800" fill="#f2eee6">Deterministische Security-Grenze</text>
        <text x="26" y="155" font-size="10" fill="#b5aea2">Channel-Leserechte &amp; Scopes 100 % im Server-Code</text>

        <rect x="302" y="120" width="276" height="46" rx="9" fill="#161616" stroke="rgba(200,168,107,0.22)" stroke-width="1.2"/>
        <text x="316" y="139" font-size="11" font-weight="800" fill="#f2eee6">2 Pools (Read + Async Trace)</text>
        <text x="316" y="155" font-size="10" fill="#b5aea2">Kein synchroner COMMIT/fsync auf dem Antwortpfad</text>

        <rect x="592" y="120" width="276" height="46" rx="9" fill="#161616" stroke="rgba(200,168,107,0.22)" stroke-width="1.2"/>
        <text x="606" y="139" font-size="11" font-weight="800" fill="#f2eee6">Commit-Time Generation-Swap</text>
        <text x="606" y="155" font-size="10" fill="#b5aea2">Ingest bezahlt Compute, Reader lesen O(1) ohne Locks</text>

        <rect x="12" y="184" width="856" height="40" rx="10" fill="#111d19" stroke="rgba(102,179,155,0.45)" stroke-width="1.2"/>
        <text x="28" y="209" font-size="11.5" font-weight="800" fill="#8ee0c5">Stand &amp; Cutover-Ziel:</text>
        <text x="174" y="209" font-size="11.5" fill="#f2eee6">DB-Fundament live (0× 57014, 26/27 Rerun) · Core v2 Ziel: ≥ 70 % korrekt · Median &lt; 6 s · Cache-Read ≥ 85 %</text>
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
          <div><span class="br-bench-name">${d.name}</span> <span class="br-bench-note">· ${d.sub}</span></div>
          <div class="br-mono" style="font-size:0.78rem;">
            <span style="color:var(--bone-faint);">${b.toLocaleString('de-DE')}</span> →
            <strong style="color:#8ee0c5;">${a.toLocaleString('de-DE')} ${unit}</strong>
            <span style="color:var(--gold-bright);font-weight:700;">(${factor}×)</span>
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
        <span class="br-pill ${i.pill} br-mono">${i.status}</span>
      </div>
      <div class="br-inc-rows">
        <div class="br-inc-row"><span class="br-inc-k br-mono">Symptom</span><span>${i.sym}</span></div>
        <div class="br-inc-row"><span class="br-inc-k br-mono">Ursache</span><span>${i.cau}</span></div>
        <div class="br-inc-row"><span class="br-inc-k br-mono" style="color:#8ee0c5;">Lösung</span><span>${i.fix}</span></div>
      </div>
    </article>`).join('')
}

function init() {
  const ragGrid = document.getElementById('rag-grid')
  if (ragGrid) {
    ragGrid.innerHTML = RAGS.map((r) => `
      <article class="br-rag-card">
        <div class="br-rag-head">
          <div class="br-rag-id">
            <div class="br-rag-ico"><svg width="18" height="18" viewBox="0 0 24 24">${r.icon}</svg></div>
            <div>
              <span class="br-rag-num br-mono">${r.num} / 08</span>
              <div class="br-rag-name">${r.title}</div>
            </div>
          </div>
          <span class="br-pill ${r.pill} br-mono">${r.status}</span>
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
          <div class="br-tl-box"><strong>Was wir gebaut haben</strong>${p.built}</div>
          <div class="br-tl-box br-tl-box--prob"><strong>Was knallte</strong>${p.prob}</div>
          <div class="br-tl-box br-tl-box--sol"><strong>Wie wir es gelöst haben</strong>${p.sol}</div>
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
