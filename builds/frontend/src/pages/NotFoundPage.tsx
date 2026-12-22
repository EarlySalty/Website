import { Link } from 'react-router-dom'

export function DdlNotFoundPage() {
  return (
    <section className="ddl-status">
      <h1 className="ddl-h1">Seite nicht gefunden</h1>
      <p className="ddl-empty">Unter dieser Adresse gibt es keine Seite.</p>
      <Link to="/videos" className="ddl-link">Zur Video-Bibliothek</Link>
    </section>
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
