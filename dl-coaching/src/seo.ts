export const COACHING_URL = 'https://deutsche-deadlock-community.de/coaching/'
export const COACHING_TITLE = 'Deadlock Coaching auf Deutsch | Kostenlosen Coach finden'
export const COACHING_DESCRIPTION = 'Finde einen deutschsprachigen Deadlock Coach. Kostenloses Community-Coaching: Coaches ansehen, Lernziel nennen und einen Termin abstimmen.'

const INDEXED = 'index, follow, max-image-preview:large'
const PRIVATE = 'noindex, follow'

interface PageMetadata {
  title: string
  description: string
  canonical: string
  robots: string
}

function pageUrl(path: string): string {
  return `${COACHING_URL}${path.replace(/^\/+/, '')}`
}

export function coachingPageMetadata(pathname: string): PageMetadata {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/' || path === '/coaches') {
    return { title: COACHING_TITLE, description: COACHING_DESCRIPTION, canonical: COACHING_URL, robots: INDEXED }
  }
  if (/^\/coaches\/[^/]+$/.test(path)) {
    return {
      title: 'Deadlock Coach | Deutsche Deadlock Community',
      description: 'Profil, Helden und Rangbereich eines Deadlock Coaches aus der Deutschen Deadlock Community.',
      canonical: pageUrl(path),
      robots: INDEXED,
    }
  }
  if (path === '/so-laeufts') {
    return {
      title: 'So läuft ein Deadlock Coaching | Deutsche Deadlock Community',
      description: 'Von der Anfrage bis zum Abschluss: So läuft ein kostenloses Deadlock Coaching in der Deutschen Deadlock Community.',
      canonical: pageUrl(path),
      robots: INDEXED,
    }
  }
  return {
    title: 'Coaching-Bereich | Deutsche Deadlock Community',
    description: 'Coaching-Anfragen und Termine der Deutschen Deadlock Community.',
    canonical: pageUrl(path),
    robots: PRIVATE,
  }
}
