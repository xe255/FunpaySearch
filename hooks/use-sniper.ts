'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Listing, ScanConfig } from '@/lib/types'

function parseKeywords(input: string): string[] {
  return input
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)
}

// True when a listing title mentions the query, ignoring case and punctuation
// ("HiggsField" matches "Higgsfield | Premium", "higgs field account", …)
function titleMentions(title: string, query: string): boolean {
  const t = title.toLowerCase()
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (t.includes(q)) return true
  const compact = q.replace(/[^a-z0-9]/g, '')
  return compact.length >= 2 && t.replace(/[^a-z0-9]/g, '').includes(compact)
}

export function applyFilters(listings: Listing[], config: ScanConfig): Listing[] {
  const min = config.minPrice ? Number.parseFloat(config.minPrice) : null
  const max = config.maxPrice ? Number.parseFloat(config.maxPrice) : null
  const include = parseKeywords(config.includeKeywords)
  const exclude = parseKeywords(config.excludeKeywords)

  return listings.filter((item) => {
    if (min !== null && item.price < min) return false
    if (max !== null && item.price > max) return false

    const haystack = `${item.title} ${item.seller}`.toLowerCase()
    if (exclude.some((k) => haystack.includes(k))) return false
    if (include.length > 0 && !include.some((k) => haystack.includes(k))) return false

    return true
  })
}

type ApiResponse = Record<string, unknown>

async function decodeApiResponse(response: Response): Promise<ApiResponse> {
  const text = await response.text()
  if (text.trim()) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ApiResponse
      }
    } catch {
      // Infrastructure errors may be plain text or HTML rather than JSON.
    }
  }

  const statusMessage =
    response.status === 504
      ? 'The scan exceeded the server time limit. Try again; cached pages will make the next scan faster.'
      : `Request failed with status ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`

  return { error: statusMessage }
}

function playAlertSound() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(880, ctx.currentTime)
    osc.frequency.setValueAtTime(1174, ctx.currentTime + 0.12)
    gain.gain.setValueAtTime(0.08, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.4)
    osc.onended = () => ctx.close()
  } catch {
    // Audio not available — ignore
  }
}

export function useSniper(config: ScanConfig) {
  const [listings, setListings] = useState<Listing[]>([])
  const [newIds, setNewIds] = useState<Set<string>>(new Set())
  const [isScanning, setIsScanning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastScannedAt, setLastScannedAt] = useState<string | null>(null)
  const [scanCount, setScanCount] = useState(0)
  const [matchedGames, setMatchedGames] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [isVerifying, setIsVerifying] = useState(false)
  const [verifiedInfo, setVerifiedInfo] = useState<{ checked: number; dead: number } | null>(null)

  const previousIdsRef = useRef<Set<string> | null>(null)
  const configRef = useRef(config)
  configRef.current = config

  // Check offer URLs against FunPay and mark sold/deleted listings as dead.
  // Only unique offer-page URLs are checked (max 120 per call, server-capped).
  const verifyListings = useCallback(async (items: Listing[]): Promise<void> => {
    const offerUrls = Array.from(
      new Set(items.filter((l) => !l.dead && l.url.includes('/offer')).map((l) => l.url)),
    ).slice(0, 60)
    if (offerUrls.length === 0) return

    setIsVerifying(true)
    try {
      const res = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: offerUrls, cookie: configRef.current.cookie }),
      })
      const data = await decodeApiResponse(res)
      if (!res.ok || !Array.isArray(data.results)) return
      const deadUrls = new Set(
        (data.results as { url: string; alive: boolean | null }[])
          .filter((result) => result.alive === false)
          .map((result) => result.url),
      )
      setListings((current) =>
        current.map((l) => (deadUrls.has(l.url) ? { ...l, dead: true } : l)),
      )
      const checked =
        typeof data.confirmed === 'number'
          ? data.confirmed
          : typeof data.checked === 'number'
            ? data.checked
            : offerUrls.length
      setVerifiedInfo({ checked, dead: deadUrls.size })
    } catch {
      // Verification is best-effort — never break the scan flow
    } finally {
      setIsVerifying(false)
    }
  }, [])

  const scan = useCallback(async () => {
    const cfg = configRef.current
    if (cfg.mode === 'url' && !cfg.targetUrl.trim()) {
      setError('Enter a target URL first.')
      return
    }
    if (cfg.mode === 'global' && !cfg.query.trim()) {
      setError('Enter a game or search term first.')
      return
    }

    setIsScanning(true)
    setError(null)

    try {
      const payload =
        cfg.mode === 'global'
          ? {
              query: cfg.query.trim(),
              categoryFilter: cfg.categoryFilter.trim(),
              cookie: cfg.cookie,
            }
          : { url: cfg.targetUrl.trim(), cookie: cfg.cookie }

      const res = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await decodeApiResponse(res)

      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : `Request failed with status ${res.status}`,
        )
      }
      if (!Array.isArray(data.listings)) {
        throw new Error('The server returned an invalid scrape response. Please try again.')
      }

      const responseListings = data.listings as Listing[]
      let filtered = applyFilters(responseListings, cfg)

      // Strict match: game categories on FunPay are full of spam/cross-posted
      // listings (generic guides, unrelated services) that never mention the
      // game. Keep only listings whose description mentions the search term.
      let strictHidden = 0
      if (cfg.mode === 'global' && cfg.strictMatch && cfg.query.trim()) {
        const before = filtered.length
        filtered = filtered.filter((l) => titleMentions(l.title, cfg.query))
        strictHidden = before - filtered.length
      }

      // Detect new items vs previous scan (only after the first scan)
      const currentIds = new Set(filtered.map((l) => (l.source ? `${l.source}:${l.id}` : l.id)))
      if (previousIdsRef.current !== null) {
        const fresh = new Set<string>()
        for (const id of currentIds) {
          if (!previousIdsRef.current.has(id)) fresh.add(id)
        }
        if (fresh.size > 0) {
          setNewIds(fresh)
          playAlertSound()
        } else {
          setNewIds(new Set())
        }
      }
      previousIdsRef.current = currentIds

      setListings(filtered)
      setLastScannedAt(typeof data.scannedAt === 'string' ? data.scannedAt : new Date().toISOString())
      setScanCount((c) => c + 1)
      setVerifiedInfo(null)

      // Auto-verify every scan — FunPay offers (accounts especially) sell out
      // fast, so confirm they're still purchasable before showing them
      if (filtered.length > 0) {
        void verifyListings(filtered)
      }
      setMatchedGames(
        Array.isArray(data.matchedGames)
          ? data.matchedGames.filter((game): game is string => typeof game === 'string')
          : [],
      )
      setSuggestions(
        Array.isArray(data.suggestions)
          ? data.suggestions.filter((suggestion): suggestion is string => typeof suggestion === 'string')
          : [],
      )

      // Explain empty results instead of showing a silent 0
      if (typeof data.notice === 'string') {
        setNotice(data.notice)
      } else if (filtered.length === 0 && responseListings.length > 0) {
        setNotice(
          strictHidden > 0
            ? `Found ${responseListings.length} listings in the matched categories, but none mention "${cfg.query.trim()}". Turn off Strict match to see all category listings.`
            : `Found ${responseListings.length} listings, but your price/keyword filters excluded all of them. Loosen the filters and scan again.`,
        )
      } else if (strictHidden > 0) {
        setNotice(
          `Strict match hid ${strictHidden} listing${strictHidden === 1 ? '' : 's'} that don't mention "${cfg.query.trim()}" (spam/cross-posted offers in the matched categories). Turn off Strict match to see them.`,
        )
      } else {
        setNotice(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed')
    } finally {
      setIsScanning(false)
    }
  }, [verifyListings])

  // Interval scanner
  const hasScanTarget =
    config.mode === 'global' ? config.query.trim().length > 0 : config.targetUrl.trim().length > 0

  useEffect(() => {
    if (config.intervalSeconds <= 0) return
    if (!hasScanTarget) return

    const timer = setInterval(() => {
      void scan()
    }, config.intervalSeconds * 1000)

    return () => clearInterval(timer)
  }, [config.intervalSeconds, hasScanTarget, scan])

  const reset = useCallback(() => {
    previousIdsRef.current = null
    setListings([])
    setNewIds(new Set())
    setError(null)
    setLastScannedAt(null)
    setScanCount(0)
    setMatchedGames([])
    setNotice(null)
    setSuggestions([])
    setVerifiedInfo(null)
  }, [])

  // Manual verification of the current results (first 40 unique offer URLs)
  const verify = useCallback(() => {
    void verifyListings(listings)
  }, [listings, verifyListings])

  return {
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
  }
}
