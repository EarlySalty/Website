import heroData from '../../../scripts/data/heroes.json'

export interface HeroEntry {
  slug: string
  name: string
  portrait?: string
}

export const HEROES: HeroEntry[] = [...heroData.heroes].sort((a, b) => a.name.localeCompare(b.name, 'en'))
export const HERO_NAMES: string[] = HEROES.map((hero) => hero.name)

const portraitByName = new Map(HEROES.map((hero) => [hero.name, hero.portrait ?? `/heroes/${hero.slug}.png`]))

export function heroImage(name: string): string | null {
  return portraitByName.get(name) ?? null
}
