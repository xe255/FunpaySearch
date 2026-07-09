'use client'

import { useState } from 'react'
import { ChevronDown, Globe, Link2, Loader2, Play, RotateCcw } from 'lucide-react'
import type { ScanConfig } from '@/lib/types'

const INTERVAL_OPTIONS = [
  { label: 'Manual only', value: 0 },
  { label: 'Every 30 seconds', value: 30 },
  { label: 'Every 1 minute', value: 60 },
  { label: 'Every 5 minutes', value: 300 },
]

interface ConfigPanelProps {
  config: ScanConfig
  onChange: (config: ScanConfig) => void
  onScan: () => void
  onReset: () => void
  isScanning: boolean
}

const inputClass =
  'w-full rounded-md border border-border bg-secondary px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring'

const labelClass = 'mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground'

export function ConfigPanel({ config, onChange, onScan, onReset, isScanning }: ConfigPanelProps) {
  const [showAdvanced, setShowAdvanced] = useState(false)

  const update = (patch: Partial<ScanConfig>) => onChange({ ...config, ...patch })

  return (
    <section aria-label="Scanner configuration" className="rounded-lg border border-border bg-card p-4 md:p-5">
      <div className="flex flex-col gap-4">
        <div role="tablist" aria-label="Search mode" className="flex w-fit gap-1 rounded-md border border-border bg-secondary p-1">
          <button
            type="button"
            role="tab"
            aria-selected={config.mode === 'global'}
            onClick={() => update({ mode: 'global' })}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm transition-colors ${
              config.mode === 'global'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Globe className="size-4" aria-hidden="true" />
            Global Search
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={config.mode === 'url'}
            onClick={() => update({ mode: 'url' })}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm transition-colors ${
              config.mode === 'url'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Link2 className="size-4" aria-hidden="true" />
            Target URL
          </button>
        </div>

        {config.mode === 'global' ? (
          <div className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <label htmlFor="search-query" className={labelClass}>
                Game / Search Term
              </label>
              <input
                id="search-query"
                type="text"
                placeholder="Fortnite, Valorant, Clash of Clans…"
                value={config.query}
                onChange={(e) => update({ query: e.target.value })}
                className={inputClass}
              />
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                Searches the entire FunPay catalog (800+ games) and scans every matching
                category page automatically.
              </p>
              <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={config.strictMatch}
                  onChange={(e) => update({ strictMatch: e.target.checked })}
                  className="mt-0.5 size-3.5 accent-primary"
                />
                <span className="leading-relaxed">
                  <span className="font-medium text-foreground">Strict match</span> — only show
                  listings whose description mentions the search term (hides spam/cross-posted
                  offers inside matched categories)
                </span>
              </label>
            </div>
            <div>
              <label htmlFor="category-filter" className={labelClass}>
                Category <span className="normal-case">(optional)</span>
              </label>
              <input
                id="category-filter"
                type="text"
                placeholder="Accounts, Top Up, Items…"
                value={config.categoryFilter}
                onChange={(e) => update({ categoryFilter: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="target-url" className={labelClass}>
              Target URL
            </label>
            <input
              id="target-url"
              type="url"
              placeholder="https://funpay.com/chips/2/"
              value={config.targetUrl}
              onChange={(e) => update({ targetUrl: e.target.value })}
              className={inputClass}
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <div>
            <label htmlFor="min-price" className={labelClass}>
              Min Price
            </label>
            <input
              id="min-price"
              type="number"
              min="0"
              step="any"
              placeholder="0"
              value={config.minPrice}
              onChange={(e) => update({ minPrice: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="max-price" className={labelClass}>
              Max Price
            </label>
            <input
              id="max-price"
              type="number"
              min="0"
              step="any"
              placeholder="No limit"
              value={config.maxPrice}
              onChange={(e) => update({ maxPrice: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="col-span-2">
            <label htmlFor="interval" className={labelClass}>
              Interval Scanner
            </label>
            <select
              id="interval"
              value={config.intervalSeconds}
              onChange={(e) => update({ intervalSeconds: Number(e.target.value) })}
              className={inputClass}
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="include-keywords" className={labelClass}>
              Include Keywords <span className="normal-case">(comma-separated)</span>
            </label>
            <input
              id="include-keywords"
              type="text"
              placeholder="instant, cheap, bonus"
              value={config.includeKeywords}
              onChange={(e) => update({ includeKeywords: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="exclude-keywords" className={labelClass}>
              Exclude Keywords <span className="normal-case">(comma-separated)</span>
            </label>
            <input
              id="exclude-keywords"
              type="text"
              placeholder="rent, trial"
              value={config.excludeKeywords}
              onChange={(e) => update({ excludeKeywords: e.target.value })}
              className={inputClass}
            />
          </div>
        </div>

        <div className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronDown
              className={`size-4 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
            Advanced Settings
          </button>

          {showAdvanced && (
            <div className="mt-3">
              <label htmlFor="cookie" className={labelClass}>
                Session Cookie String
              </label>
              <textarea
                id="cookie"
                rows={2}
                placeholder="golden_key=abc123...; PHPSESSID=xyz789..."
                value={config.cookie}
                onChange={(e) => update({ cookie: e.target.value })}
                className={`${inputClass} resize-y font-mono text-xs`}
              />
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                Paste your browser session cookies (PHPSESSID / golden_key) to avoid security walls.
                Cookies are only attached to the outgoing scrape request and never stored.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onScan}
            disabled={isScanning}
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {isScanning ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="size-4" aria-hidden="true" />
            )}
            {isScanning ? 'Scanning…' : 'Scan Now'}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-2 rounded-md border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>
    </section>
  )
}
