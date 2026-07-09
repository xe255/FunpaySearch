'use client'

import { useMemo, useState } from 'react'
import { ArrowUpDown, ExternalLink, Eye, EyeOff, Package } from 'lucide-react'
import type { Listing } from '@/lib/types'

interface ResultsTableProps {
  listings: Listing[]
  newIds: Set<string>
  includeKeywords: string
}

type SortKey = 'price' | 'seller' | null
type SortDir = 'asc' | 'desc'

function HighlightedText({ text, keywords }: { text: string; keywords: string[] }) {
  if (keywords.length === 0) return <>{text}</>

  const pattern = keywords
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  const regex = new RegExp(`(${pattern})`, 'gi')
  const parts = text.split(regex)

  return (
    <>
      {parts.map((part, i) =>
        regex.test(part) ? (
          <mark key={i} className="rounded-sm bg-primary/25 px-0.5 text-foreground">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  )
}

export function ResultsTable({ listings, newIds, includeKeywords }: ResultsTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>(null)
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  const keywords = useMemo(
    () =>
      includeKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
    [includeKeywords],
  )

  const hasSource = useMemo(() => listings.some((l) => l.source), [listings])

  const [visibleCount, setVisibleCount] = useState(200)
  const [showDead, setShowDead] = useState(false)

  const deadCount = useMemo(() => listings.filter((l) => l.dead).length, [listings])

  const sorted = useMemo(() => {
    const alive = showDead ? listings : listings.filter((l) => !l.dead)
    if (!sortKey) return alive
    const copy = [...alive]
    copy.sort((a, b) => {
      const result =
        sortKey === 'price' ? a.price - b.price : a.seller.localeCompare(b.seller)
      return sortDir === 'asc' ? result : -result
    })
    return copy
  }, [listings, sortKey, sortDir, showDead])

  const visible = useMemo(() => sorted.slice(0, visibleCount), [sorted, visibleCount])

  const toggleSort = (key: Exclude<SortKey, null>) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  if (listings.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-16 text-center">
        <Package className="size-8 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm text-muted-foreground text-pretty">
          No listings yet. Enter a game name (global search) or a target URL and hit Scan Now —
          results matching your filters will appear here.
        </p>
      </div>
    )
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      {deadCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/40 px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            {deadCount} expired/deleted listing{deadCount === 1 ? '' : 's'}{' '}
            {showDead ? 'shown below' : 'hidden automatically'}
          </span>
          <button
            type="button"
            onClick={() => setShowDead((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-secondary"
          >
            {showDead ? (
              <EyeOff className="size-3.5" aria-hidden="true" />
            ) : (
              <Eye className="size-3.5" aria-hidden="true" />
            )}
            {showDead ? 'Hide dead listings' : 'Show dead listings'}
          </button>
        </div>
      )}
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-border bg-secondary/50 text-left">
            <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">
              <button
                type="button"
                onClick={() => toggleSort('seller')}
                className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
              >
                Seller
                <ArrowUpDown className="size-3.5" aria-hidden="true" />
              </button>
            </th>
            {hasSource && (
              <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">
                Source
              </th>
            )}
            <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">
              Description
            </th>
            <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">
              <button
                type="button"
                onClick={() => toggleSort('price')}
                className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
              >
                Price
                <ArrowUpDown className="size-3.5" aria-hidden="true" />
              </button>
            </th>
            <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">
              Stock
            </th>
            <th scope="col" className="px-4 py-3 text-right font-medium text-muted-foreground">
              Action
            </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((item) => {
            const isNew = newIds.has(item.source ? `${item.source}:${item.id}` : item.id)
            return (
              <tr
                key={item.source ? `${item.source}:${item.id}` : item.id}
                className={`border-b border-border last:border-b-0 transition-colors ${
                  item.dead
                    ? 'opacity-50'
                    : isNew
                      ? 'bg-primary/10'
                      : 'hover:bg-secondary/40'
                }`}
              >
                <td className="px-4 py-3 font-medium whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    {item.seller}
                    {isNew && (
                      <span className="animate-pulse rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-foreground">
                        New
                      </span>
                    )}
                  </span>
                </td>
                {hasSource && (
                  <td className="max-w-[180px] px-4 py-3 text-xs text-muted-foreground">
                    <span className="line-clamp-2 leading-relaxed">{item.source || '—'}</span>
                  </td>
                )}
                <td className="max-w-md px-4 py-3 text-muted-foreground">
                  <span className="line-clamp-2 leading-relaxed">
                    <HighlightedText text={item.title} keywords={keywords} />
                  </span>
                </td>
                <td className="px-4 py-3 font-mono whitespace-nowrap tabular-nums">
                  {item.priceRaw}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{item.amount}</td>
                <td className="px-4 py-3 text-right">
                  {item.dead ? (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground line-through">
                      Sold out
                    </span>
                  ) : (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                    >
                      Open
                      <ExternalLink className="size-3" aria-hidden="true" />
                      <span className="sr-only">listing by {item.seller} in a new tab</span>
                    </a>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {sorted.length > visibleCount && (
        <div className="flex items-center justify-center gap-3 border-t border-border bg-secondary/30 px-4 py-3 text-xs text-muted-foreground">
          <span>
            Showing {visibleCount} of {sorted.length} listings
          </span>
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + 200)}
            className="rounded-md border border-border px-3 py-1.5 font-medium text-foreground transition-colors hover:bg-secondary"
          >
            Show 200 more
          </button>
        </div>
      )}
    </div>
  )
}
