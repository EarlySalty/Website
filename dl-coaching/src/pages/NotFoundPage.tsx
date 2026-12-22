import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/ui'

export default function NotFoundPage() {
  return (
    <div className="content-grid py-16">
      <EmptyState title="Seite nicht gefunden" copy="Unter dieser Adresse gibt es keine Seite.">
        <Link to="/" className="btn-ghost">Zur Coaching-Startseite</Link>
      </EmptyState>
    </div>
  )
}
