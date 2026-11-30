import { Link } from 'react-router-dom'
import type { ContentPage } from '@/content/soLaeufts'
import { PageIntro } from '@/components/ui'

export default function ContentPageView({ page }: { page: ContentPage }) {
  return (
    <div className="content-grid pb-16 pt-10 md:pt-14">
      <PageIntro title={page.title} purpose={page.intro} />
      <div className="content-prose">
        {page.sections.map((section) => (
          <section key={section.id} id={section.id} aria-labelledby={`${section.id}-titel`} className="card p-5 md:p-6">
            <h2 id={`${section.id}-titel`} className="font-display text-lg font-bold text-white">{section.title}</h2>
            <ul>
              {section.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
            {section.links && section.links.length > 0 && (
              <p className="flex flex-wrap gap-3">
                {section.links.map((link) => <Link key={link.to + link.label} to={link.to} className="btn-ghost !text-xs">{link.label}</Link>)}
              </p>
            )}
          </section>
        ))}
      </div>
    </div>
  )
}
