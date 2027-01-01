import { Link } from 'react-router-dom'
import { WorldPage } from '@/components/DdlShell'

export function DdlNotFoundPage() {
  return (
    <WorldPage back invitation="Video-Bibliothek" title="Seite nicht gefunden">
      <p className="app-state">Unter dieser Adresse gibt es keine Seite.</p>
    </WorldPage>
  )
}

export default function NotFoundPage() {
  return (
    <div className="content-grid py-20 text-center">
      <h1 className="text-3xl font-semibold text-white">Seite nicht gefunden</h1>
      <p className="mt-3 text-slate-300">Unter dieser Adresse gibt es keine Seite.</p>
      <Link to="/" className="mt-6 inline-block text-sm font-semibold text-sky-300 transition hover:text-sky-200">Zur Startseite</Link>
    </div>
  )
}
