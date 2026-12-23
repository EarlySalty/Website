import { coachingPlatform, type Leitung, type LeitungCoachRow } from '@/api/client'
import { RequireOwner } from '@/components/coaching/Guards'
import { EmptyState, PageIntro, PageSpinner, QueryNotice, SectionHead, TableScroll } from '@/components/ui'
import { fmtDate } from '@/lib/format'
import { hours, percent } from '@/lib/numbers'
import { useAppQuery } from '@/lib/useAppQuery'

const TITLE = 'Gesamtübersicht'
const PURPOSE = 'Hier siehst du als Leitung, wie das Coaching in den letzten 30 Tagen lief und wie jeder Coach dazu beiträgt.'

const COLUMNS: [keyof LeitungCoachRow, string][] = [
  ['suggestions', 'Vorschläge'],
  ['claimed', 'Übernommen'],
  ['no_time', 'Keine Zeit'],
  ['no_reaction', 'Ohne Reaktion'],
  ['assignments', 'Zuweisungen'],
  ['releases', 'Freigegeben'],
  ['completions', 'Abgeschlossen'],
  ['completions_with_takeaways', 'Mit Takeaways'],
]

function Heads({ heads }: { heads: Leitung['heads'] }) {
  const tiles: [string, string, string | null][] = [
    ['Offene Anfragen', String(heads.open_requests ?? 0), heads.oldest_open_at ? `Älteste seit ${fmtDate(heads.oldest_open_at)}` : null],
    ['Zeit bis zur Übernahme', hours(heads.median_claim_hours), 'Median'],
    ['Anteil Zuweisungen', percent(heads.assignment_share), null],
    ['Anteil mit Takeaways', percent(heads.takeaway_share), null],
  ]
  return (
    <div className="stat-tiles mb-10">
      {tiles.map(([label, value, note]) => (
        <div key={label} className="stat-tile">
          <p className="stat-tile-value">{value}</p>
          <p className="stat-tile-label">{label}</p>
          {note && <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{note}</p>}
        </div>
      ))}
    </div>
  )
}

function vacation(row: LeitungCoachRow): string {
  if (row.vacation_from && row.vacation_until) return `${fmtDate(row.vacation_from)} bis ${fmtDate(row.vacation_until)}`
  return 'Nein'
}

function CoachTable({ rows }: { rows: LeitungCoachRow[] }) {
  if (rows.length === 0) return <EmptyState title="Keine Coaches" copy="Sobald es aktive Coaches gibt, stehen ihre Zahlen hier." />
  return (
    <TableScroll label="Zahlen je Coach" className="data-table-fit">
      <table className="data-table">
        <caption className="sr-only">Zahlen je Coach in den letzten 30 Tagen</caption>
        <thead>
          <tr>
            <th scope="col">Coach</th>
            {COLUMNS.map(([key, label]) => <th key={key} scope="col" className="num">{label}</th>)}
            <th scope="col">Profil</th>
            <th scope="col">Urlaub</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.coach_id}>
              <th scope="row">{row.display_name || row.coach_id}</th>
              {COLUMNS.map(([key]) => <td key={key} className="num">{Number(row[key] ?? 0)}</td>)}
              <td>{row.profile_complete ? 'Vollständig' : 'Unvollständig'}</td>
              <td>{vacation(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}

function LeitungView() {
  const leitungQuery = useAppQuery({ queryKey: ['leitung'], queryFn: () => coachingPlatform.leitung() })
  const data = leitungQuery.data
  const notice = <QueryNotice queries={[leitungQuery]} message="Die Gesamtübersicht konnte nicht geladen werden." />
  if (leitungQuery.isPending) return <PageSpinner />
  if (!data) return <div className="content-grid py-16">{notice}</div>
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={TITLE} purpose={PURPOSE} />
      {notice}
      <Heads heads={data.heads} />
      <SectionHead label="Coaches der letzten 30 Tage" count={(data.coaches ?? []).length} />
      <CoachTable rows={data.coaches ?? []} />
    </div>
  )
}

export default function LeitungPage() {
  return <RequireOwner title={TITLE} purpose={PURPOSE}><LeitungView /></RequireOwner>
}
