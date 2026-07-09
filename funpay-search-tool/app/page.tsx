'use client'

import { useState } from 'react'
import { Bell, Crosshair, Radio } from 'lucide-react'
import { ConfigPanel } from '@/components/config-panel'
import { ResultsTable } from '@/components/results-table'
import { useSniper } from '@/hooks/use-sniper'
import { DEFAULT_CONFIG, type ScanConfig } from '@/lib/types'

export default function Page() {
  const [config, setConfig] = useState<ScanConfig>(DEFAULT_CONFIG)
  const {
    listings,
    newIds,
    isScanning,
    error,
    lastScannedAt,
    scanCount,
    matchedGames,
    notice,
    suggestions,
    isVerifying,
    verifiedInfo,
    verify,
    scan,
    reset,
  } = useSniper(config)

  const hasScanTarget =
    config.mode === 'global' ? config.query.trim().length > 0 : config.targetUrl.trim().length > 0
  const autoScanActive = config.intervalSeconds > 0 && hasScanTarget

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-6 px-4 py-8 md:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Crosshair className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">FunPay Custom Search &amp; Sniper</h1>
            <p className="text-xs text-muted-foreground">
              Clean listing tracker with filters and auto-scan alerts
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {autoScanActive && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">
              <Radio className="size-3.5 animate-pulse text-primary" aria-hidden="true" />
              Auto-scan every{' '}
              {config.intervalSeconds >= 60
                ? `${config.intervalSeconds / 60}m`
                : `${config.intervalSeconds}s`}
            </span>
          )}
          {newIds.size > 0 && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
            >
              <Bell className="size-3.5" aria-hidden="true" />
              {newIds.size} new
            </span>
          )}
        </div>
      </header>

      <ConfigPanel
        config={config}
        onChange={setConfig}
        onScan={scan}
        onReset={reset}
        isScanning={isScanning}
      />

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-md border border-border bg-secondary/50 px-4 py-3 text-sm text-foreground"
        >
          <p className="text-pretty">{notice}</p>
          {suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">Did you mean:</span>
              {suggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setConfig((c) => ({ ...c, mode: 'global', query: name }))}
                  className="rounded-full border border-border bg-background px-2.5 py-0.5 transition-colors hover:bg-secondary"
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <section aria-label="Scan results" className="flex flex-col gap-3">
        {matchedGames.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Matched games:</span>
            {matchedGames.map((game) => (
              <span
                key={game}
                className="rounded-full border border-border bg-secondary px-2.5 py-0.5 text-foreground"
              >
                {game}
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>
              {listings.length} matching listing{listings.length === 1 ? '' : 's'}
              {scanCount > 0 && ` · ${scanCount} scan${scanCount === 1 ? '' : 's'} completed`}
            </span>
            {isVerifying && (
              <span className="inline-flex items-center gap-1.5 text-primary">
                <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden="true" />
                Verifying offers…
              </span>
            )}
            {!isVerifying && verifiedInfo && (
              <span>
                · {verifiedInfo.checked} verified, {verifiedInfo.dead} dead removed
              </span>
            )}
          </span>
          <span className="inline-flex items-center gap-3">
            {!isVerifying && listings.length > 0 && (
              <button
                type="button"
                onClick={verify}
                className="rounded-md border border-border px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-secondary"
              >
                Re-verify
              </button>
            )}
            {lastScannedAt && <span>Last scan: {new Date(lastScannedAt).toLocaleTimeString()}</span>}
          </span>
        </div>

        <ResultsTable
          listings={listings}
          newIds={newIds}
          includeKeywords={config.includeKeywords}
        />
      </section>
    </main>
  )
}
