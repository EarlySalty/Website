import { Link } from 'react-router-dom'
import type { ContentPage, ContentSection } from '@/content/soLaeufts'
import { PageIntro } from '@/components/ui'
import { useScrollToHash } from '@/lib/useScrollToHash'

function sectionWeight(section: ContentSection): number {
  const text = section.items.reduce((sum, item) => sum + item.length + 90, 0)
  return 160 + text + (section.links?.length ? 70 : 0)
}

function splitInTwo(sections: ContentSection[]): ContentSection[][] {
  const weights = sections.map(sectionWeight)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let best = sections.length
  let bestHeight = total
  let first = 0
  for (let index = 0; index < sections.length; index += 1) {
    first += weights[index]
    const height = Math.max(first, total - first)
    if (height < bestHeight) {
      bestHeight = height
      best = index + 1
    }
  }
  return [sections.slice(0, best), sections.slice(best)].filter((column) => column.length > 0)
}

function SectionCard({ section }: { section: ContentSection }) {
  return (
    <section id={section.id} aria-labelledby={`${section.id}-titel`} className="card content-card">
      <h2 id={`${section.id}-titel`}>{section.title}</h2>
      <ul>
        {section.items.map((item) => <li key={item}>{item}</li>)}
      </ul>
      {section.links && section.links.length > 0 && (
        <p className="content-card-links">
          {section.links.map((link) => <Link key={link.to + link.label} to={link.to} className="btn-ghost !text-xs">{link.label}</Link>)}
        </p>
      )}
    </section>
  )
}

export default function ContentPageView({ page }: { page: ContentPage }) {
  useScrollToHash(true)
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={page.title} purpose={page.intro} />
      <nav className="content-toc" aria-label={page.title}>
        {page.sections.map((section) => <Link key={section.id} to={{ hash: section.id }}>{section.title}</Link>)}
      </nav>
      <div className="content-cards">
        {splitInTwo(page.sections).map((column) => (
          <div key={column[0].id} className="content-column">
            {column.map((section) => <SectionCard key={section.id} section={section} />)}
          </div>
        ))}
      </div>
    </div>
  )
}
