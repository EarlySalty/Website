import { useState } from 'react'
import { useParams, useSearchParams, useHref, Link } from 'react-router-dom'
import { heroes, tierLists } from '@/api/client'
import { isNotFound } from '@/api/refusal'
import { tierListPath } from '@/api/tierListPath'
import { useAppQuery } from '@/api/useAppQuery'
import { useFirstSettle } from '@/api/useFirstSettle'
import { failedWithoutData } from '@/api/queryView'
import { QueryNotice } from '@/components/QueryNotice'
import { ScrollBox } from '@/components/ScrollBox'

function ShareBlock({ path }: { path: string }) {
  const url = new URL(useHref(path), window.location.origin).toString()
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopy('copied')
    } catch {
      setCopy('failed')
    }
  }

  return (
    <div className="mt-8 bg-bg-card rounded-lg p-4">
      <h3 className="font-semibold mb-2">Share this Tier List</h3>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          type="text"
          readOnly
          aria-label="Share link"
          value={url}
          className="min-w-0 flex-1 bg-bg-secondary border border-white/10 rounded px-3 py-2 text-sm"
        />
        <button type="button" onClick={() => { void copyLink() }} className="min-w-28 bg-bg-secondary hover:bg-bg-primary px-4 py-2 rounded text-sm transition">
          {copy === 'copied' ? 'Copied' : 'Copy Link'}
        </button>
      </div>
      {copy === 'failed' && <p className="mt-2 text-sm text-slate-300" role="alert">Copying failed. Select the link and copy it manually.</p>}
    </div>
  )
}

export default function TierListEditPage() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const secret = searchParams.get('secret') ?? undefined

  const query = useAppQuery({
    queryKey: ['tierlist', id, secret],
    queryFn: () => tierLists.get(id!, secret),
  })

  const heroesQuery = useAppQuery({
    queryKey: ['heroes'],
    queryFn: heroes.list,
  })

  const tierList = query.data
  const heroNames = new Map((heroesQuery.data ?? []).map((hero) => [hero.id, hero.name]))
  const notice = <QueryNotice queries={[query, heroesQuery]} message="Die Tierliste konnte nicht geladen werden." />

  const ready = useFirstSettle(!query.isPending && !heroesQuery.isPending, id)

  if (!ready || query.isPending) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin w-8 h-8 border-2 border-accent-violet border-t-transparent rounded-full" />
      </div>
    )
  }

  if ((!tierList && !isNotFound(query.error)) || (tierList && failedWithoutData(heroesQuery))) return notice

  if (!tierList) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold mb-4">Tier List not found</h1>
        <Link to="/tierlists" className="text-accent-cyan hover:underline">← Back to Tier Lists</Link>
      </div>
    )
  }

  const tiers = ['S+', 'S', 'A', 'B', 'C', 'D', 'F']

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      {notice}
      <div className="flex items-center gap-4 mb-8">
        <Link to="/tierlists" className="text-gray-400 hover:text-white">← Back</Link>
        <h1 className="text-2xl font-bold flex-1">{tierList.name}</h1>
      </div>

      <ScrollBox className="flex gap-4 pb-4" hint="Scroll sideways to see all tiers" label="Tier board">
        {tiers.map(tier => (
          <div
            key={tier}
            className="flex-shrink-0 w-48 bg-bg-card rounded-lg p-3 lg:w-auto lg:min-w-0 lg:flex-1 lg:break-words"
          >
            <div className={`text-center font-bold py-2 rounded mb-3 ${
              tier === 'S+' ? 'bg-red-600/20 text-red-400' :
              tier === 'S' ? 'bg-orange-500/20 text-orange-500' :
              tier === 'A' ? 'bg-yellow-500/20 text-yellow-500' :
              tier === 'B' ? 'bg-emerald-600/20 text-emerald-500' :
              tier === 'C' ? 'bg-indigo-500/20 text-indigo-400' :
              tier === 'D' ? 'bg-purple-600/20 text-purple-400' :
              'bg-red-800/20 text-red-400'
            }`}>
              {tier}
            </div>
            <div className="space-y-2 min-h-[200px]">
              {(tierList.tiers[tier] || []).map((heroId) => (
                <div
                  key={heroId}
                  className="bg-bg-secondary p-2 rounded text-sm"
                >
                  {heroNames.get(heroId) ?? heroId}
                </div>
              ))}
            </div>
          </div>
        ))}
      </ScrollBox>

      {tierList.secretCode && <ShareBlock key={tierList.id} path={tierListPath(tierList)} />}
    </div>
  )
}