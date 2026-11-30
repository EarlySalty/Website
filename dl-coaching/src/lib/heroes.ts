import heroData from '../../../scripts/data/heroes.json'

export interface HeroEntry {
  slug: string
  name: string
}

export const HEROES: HeroEntry[] = heroData.heroes.map(({ slug, name }) => ({ slug, name }))
export const HERO_NAMES: string[] = HEROES.map((hero) => hero.name)

const slugByName = new Map(HEROES.map((hero) => [hero.name, hero.slug]))

export function heroImage(name: string): string | null {
  const slug = slugByName.get(name)
  return slug ? `/heroes/${slug}.png` : null
}
