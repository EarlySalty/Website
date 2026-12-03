import heroData from '../../../scripts/data/heroes.json'

export interface HeroEntry {
  slug: string
  name: string
}

const newHeroes: HeroEntry[] = [
  { slug: 'baba', name: 'Baba' },
  { slug: 'deadman_danny', name: 'Deadman Danny' },
  { slug: 'nurse_harrow', name: 'Nurse Harrow' },
  { slug: 'rat_king', name: 'Rat King' },
  { slug: 'solomon', name: 'Solomon' },
  { slug: 'violet', name: 'Violet' },
]

export const HEROES: HeroEntry[] = [
  ...heroData.heroes.map(({ slug, name }) => ({ slug, name })),
  ...newHeroes,
].sort((a, b) => a.name.localeCompare(b.name, 'en'))
const localSlugs = new Set(newHeroes.map(({ slug }) => slug))
export const HERO_NAMES: string[] = HEROES.map((hero) => hero.name)

const slugByName = new Map(HEROES.map((hero) => [hero.name, hero.slug]))

export function heroImage(name: string): string | null {
  const slug = slugByName.get(name)
  return slug ? `${localSlugs.has(slug) ? import.meta.env.BASE_URL : '/'}heroes/${slug}.png` : null
}
