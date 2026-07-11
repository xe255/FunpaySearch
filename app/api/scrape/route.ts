import { NextResponse } from 'next/server'
import * as cheerio from 'cheerio'
import type { Listing } from '@/lib/types'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const FUNPAY_ORIGIN = 'https://funpay.com'
const MAX_GAMES = 4
const MAX_PAGES = 12
const INDEX_TTL_MS = 10 * 60 * 1000
// Deep scan: when the query matches no game name, we search listing titles
// across app/software categories (games with a "Subscription" section).
// FunPay 429s bursts hard, so keep concurrency low and pace requests.
const MAX_DEEP_PAGES = 40
const DEEP_CONCURRENCY = 2
const DEEP_STAGGER_MS = 350
const PAGE_CACHE_TTL_MS = 10 * 60 * 1000
const ROUTE_BUDGET_MS = 50_000
const UPSTREAM_TIMEOUT_MS = 8_000
const RETRY_BACKOFF_MS = 2_500
const MIN_RETRY_BUDGET_MS = RETRY_BACKOFF_MS + 1_000

function parsePrice(raw: string): number {
  // Strip everything except digits, dots, and commas, then normalize
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(/\s+/g, '')
  // Handle "1 234,56" or "1,234.56" style numbers
  let normalized = cleaned
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // Assume comma is thousands separator
    normalized = cleaned.replace(/,/g, '')
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.')
  }
  const value = Number.parseFloat(normalized)
  return Number.isFinite(value) ? value : 0
}

function buildHeaders(cookie?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9,ru;q=0.8',
    Referer: `${FUNPAY_ORIGIN}/`,
    'Upgrade-Insecure-Requests': '1',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'same-origin',
  }
  if (cookie && cookie.trim().length > 0) {
    headers.Cookie = cookie.trim()
  }
  return headers
}

function extractListings(html: string, pageUrl: string, source?: string): Listing[] {
  const $ = cheerio.load(html)
  const origin = new URL(pageUrl).origin
  const listings: Listing[] = []

  $('a.tc-item, .tc-item').each((_, el) => {
    const $el = $(el)

    const href = $el.attr('href') || ''
    const dataId = $el.attr('data-id') || ''
    // Fall back to extracting id from href, e.g. /lots/offer?id=12345 or trailing number
    const hrefIdMatch = href.match(/(?:[?&]id=|\/)(\d+)(?:[/?#]|$)/)
    const id = dataId || (hrefIdMatch ? hrefIdMatch[1] : href) || `idx-${listings.length}`

    // Title: standard categories use .tc-desc-text; currency ("chips") categories
    // describe the offer via server/side columns instead.
    let title = $el.find('.tc-desc-text, .tc-desc_text').first().text().trim()
    if (!title) {
      const server = $el.find('.tc-server').first().text().trim()
      const side = $el.find('.tc-side').first().text().trim()
      title = [server && `Server: ${server}`, side && `Side: ${side}`]
        .filter(Boolean)
        .join(' · ')
    }

    const priceRaw =
      $el.find('.tc-price div').first().text().trim() ||
      $el.find('.tc-price').first().text().trim()
    // Prefer the exact numeric value FunPay embeds in data-s when present
    const priceDataS = $el.find('.tc-price').attr('data-s')
    const price =
      priceDataS && Number.isFinite(Number.parseFloat(priceDataS)) && Number.parseFloat(priceDataS) > 0
        ? Number.parseFloat(priceDataS)
        : parsePrice(priceRaw)

    const seller =
      $el.find('.media-body .username').first().text().trim() ||
      $el.find('.tc-user .username').first().text().trim() ||
      $el.find('.media-user-name').first().text().trim()

    const amountRaw = $el.find('.tc-amount').first().text().trim()

    const absoluteUrl = href ? new URL(href, origin).toString() : pageUrl

    listings.push({
      id: String(id),
      title: title || '(no description)',
      price,
      priceRaw: priceRaw || '—',
      seller: seller || 'Unknown',
      amount: amountRaw || '—',
      url: absoluteUrl,
      source,
    })
  })

  return listings
}

async function fetchPage(url: string, cookie?: string, deadline = Number.POSITIVE_INFINITY): Promise<string> {
  const remainingMs = deadline - Date.now()
  if (remainingMs <= 0) {
    throw new Error('Scrape time budget exhausted')
  }

  const response = await fetch(url, {
    headers: buildHeaders(cookie),
    cache: 'no-store',
    redirect: 'follow',
    signal: AbortSignal.timeout(Math.max(1, Math.min(UPSTREAM_TIMEOUT_MS, remainingMs))),
  })
  if (!response.ok) {
    throw new Error(
      `Target site responded with ${response.status} ${response.statusText}.${
        response.status === 403
          ? ' You may be blocked — try adding your session cookie (PHPSESSID / golden_key) in Advanced Settings.'
          : ''
      }`,
    )
  }
  return response.text()
}

// ---------- Global game index (cached in-memory) ----------

interface GameCategory {
  name: string
  url: string
}

interface GameEntry {
  name: string
  categories: GameCategory[]
}

let gameIndexCache: { games: GameEntry[]; fetchedAt: number } | null = null

async function getGameIndex(cookie?: string, deadline = Number.POSITIVE_INFINITY): Promise<GameEntry[]> {
  if (gameIndexCache && Date.now() - gameIndexCache.fetchedAt < INDEX_TTL_MS) {
    return gameIndexCache.games
  }

  const html = await fetchPage(`${FUNPAY_ORIGIN}/en/`, cookie, deadline)
  const $ = cheerio.load(html)
  // FunPay lists the same game multiple times (region/platform variants),
  // so merge entries by name and dedupe categories by URL.
  const byName = new Map<string, Map<string, GameCategory>>()

  $('.promo-game-item').each((_, el) => {
    const $el = $(el)
    const name = $el.find('.game-title a').first().text().trim()
    if (!name) return

    let categories = byName.get(name)
    if (!categories) {
      categories = new Map()
      byName.set(name, categories)
    }

    $el.find('ul.list-inline li a').each((_, catEl) => {
      const $cat = $(catEl)
      const catName = $cat.text().trim()
      const catHref = $cat.attr('href')
      if (catName && catHref) {
        const url = new URL(catHref, FUNPAY_ORIGIN).toString()
        if (!categories.has(url)) {
          categories.set(url, { name: catName, url })
        }
      }
    })
  })

  const games: GameEntry[] = []
  for (const [name, categories] of byName) {
    if (categories.size > 0) {
      games.push({ name, categories: Array.from(categories.values()) })
    }
  }

  if (games.length > 0) {
    gameIndexCache = { games, fetchedAt: Date.now() }
  }
  return games
}

function levenshtein(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 99
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i)
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0]
    dp[0] = j
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i]
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return dp[a.length]
}

// "World of Warcraft" -> "wow", "Counter-Strike 2" -> "cs2", "Call of Duty" -> "cod"
function acronymOf(nameWords: string[]): string {
  return nameWords.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('')
}

function normalize(s: string): string {
  return s.replace(/[^a-z0-9]/g, '')
}

function scoreGame(name: string, q: string): number {
  if (name === q) return 100
  if (name.startsWith(q)) return 80
  if (name.includes(q)) return 60

  const nameWords = name.split(/[\s:,./-]+/).filter(Boolean)
  const queryWords = q.split(/\s+/).filter(Boolean)

  // Abbreviations: "wow" -> "World of Warcraft", "cs2" -> "Counter-Strike 2",
  // "lol" -> "League of Legends", "coc" -> "Clash of Clans"
  const compactQuery = normalize(q)
  if (compactQuery.length >= 2) {
    const acronym = acronymOf(nameWords)
    if (acronym === compactQuery) return 70
    if (compactQuery.length >= 3 && acronym.startsWith(compactQuery)) return 35
  }

  // Punctuation/spacing-insensitive match: "counterstrike" -> "Counter-Strike 2"
  if (compactQuery.length >= 4 && normalize(name).includes(compactQuery)) return 55

  // Every query word is a prefix of some word in the game name ("cl cl" -> "Clash of Clans")
  if (queryWords.every((qw) => nameWords.some((nw) => nw.startsWith(qw)))) return 50

  // All query words appear somewhere in the name
  if (queryWords.length > 1 && queryWords.every((w) => name.includes(w))) return 40

  // Typo tolerance: query is within edit distance 2 of the name or one of its words
  if (q.length >= 4) {
    if (levenshtein(name, q) <= 2) return 30
    if (nameWords.some((nw) => nw.length >= 4 && levenshtein(nw, q) <= 1)) return 25
  }

  return 0
}

function matchGames(games: GameEntry[], query: string): GameEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return []

  const scored = games
    .map((game) => ({ game, score: scoreGame(game.name.toLowerCase(), q) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.game.name.length - b.game.name.length)

  return scored.slice(0, MAX_GAMES).map((s) => s.game)
}

function suggestGames(games: GameEntry[], query: string): string[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const queryWords = q.split(/\s+/).filter(Boolean)

  return games
    .map((game) => {
      const name = game.name.toLowerCase()
      const nameWords = name.split(/[\s:,./-]+/).filter(Boolean)
      let score = 0
      // Loose similarity: shared prefixes, close words
      for (const qw of queryWords) {
        if (nameWords.some((nw) => nw.startsWith(qw.slice(0, 3)) && qw.length >= 3)) score += 2
        if (nameWords.some((nw) => levenshtein(nw, qw) <= 2 && qw.length >= 4)) score += 3
      }
      if (levenshtein(name, q) <= 3) score += 4
      // Near-miss abbreviation, e.g. "csgo2" vs "cs2"
      const compactQuery = normalize(q)
      if (compactQuery.length >= 2 && levenshtein(acronymOf(nameWords), compactQuery) <= 1) score += 3
      return { name: game.name, score }
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((s) => s.name)
}

// True when a listing title contains the query, ignoring case and punctuation
// (finds "V0.APP", "v0 app", "V0.app | Premium" for query "v0.app")
function titleMatches(title: string, q: string): boolean {
  const t = title.toLowerCase()
  if (t.includes(q)) return true
  const compactQuery = normalize(q)
  return compactQuery.length >= 2 && normalize(t).includes(compactQuery)
}

interface ScanPage {
  url: string
  source: string
}

// Cache scraped category pages so repeated deep scans don't re-hit FunPay
const pageCache = new Map<string, { listings: Listing[]; fetchedAt: number }>()

// Fetch category pages with limited concurrency + one retry per page.
// staggerMs paces requests to stay under FunPay's rate limit; useCache reuses
// recently scraped pages.
async function scrapePages(
  pages: ScanPage[],
  cookie: string | undefined,
  concurrency: number,
  options?: { staggerMs?: number; useCache?: boolean; deadline?: number },
): Promise<{ listings: Listing[]; failures: number; pagesScanned: number; deadlineReached: boolean }> {
  const staggerMs = options?.staggerMs ?? 0
  const useCache = options?.useCache ?? false
  const deadline = options?.deadline ?? Number.POSITIVE_INFINITY
  const results: Array<PromiseSettledResult<Listing[]> | undefined> = new Array(pages.length)
  let cursor = 0
  let deadlineReached = false

  await Promise.all(
    Array.from({ length: Math.min(concurrency, pages.length) }, async () => {
      while (cursor < pages.length) {
        if (Date.now() >= deadline) {
          deadlineReached = true
          break
        }

        const index = cursor++
        const page = pages[index]

        if (useCache) {
          const cached = pageCache.get(page.url)
          if (cached && Date.now() - cached.fetchedAt < PAGE_CACHE_TTL_MS) {
            results[index] = {
              status: 'fulfilled',
              value: cached.listings.map((l) => ({ ...l, source: page.source })),
            }
            continue
          }
        }

        try {
          let html: string
          try {
            html = await fetchPage(page.url, cookie, deadline)
          } catch (error) {
            const remainingMs = deadline - Date.now()
            if (remainingMs < MIN_RETRY_BUDGET_MS) throw error
            await new Promise((resolve) => setTimeout(resolve, RETRY_BACKOFF_MS))
            html = await fetchPage(page.url, cookie, deadline)
          }
          const listings = extractListings(html, page.url, page.source)
          if (useCache) {
            pageCache.set(page.url, { listings, fetchedAt: Date.now() })
          }
          results[index] = { status: 'fulfilled', value: listings }
        } catch (error) {
          results[index] = { status: 'rejected', reason: error }
        }

        const remainingMs = deadline - Date.now()
        if (staggerMs > 0 && remainingMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(staggerMs, remainingMs)))
        }
      }
    }),
  )

  const listings: Listing[] = []
  const seen = new Set<string>()
  let failures = 0
  let pagesScanned = 0
  for (const result of results) {
    if (!result) continue
    pagesScanned++
    if (result.status === 'fulfilled') {
      for (const item of result.value) {
        const key = `${item.source}:${item.id}`
        if (!seen.has(key)) {
          seen.add(key)
          listings.push(item)
        }
      }
    } else {
      failures++
    }
  }

  return {
    listings,
    failures,
    pagesScanned,
    deadlineReached: deadlineReached || pagesScanned < pages.length,
  }
}

// Build the page list for a deep listing-title scan. Apps/software on FunPay
// (ChatGPT, Claude, Cursor AI, ...) are the games with a "Subscription"
// category — cross-listed products like "v0.app" are sold inside them.
// Ordered: AI/dev-tool games first (most cross-listings), Accounts before
// Subscription before Other, capped at MAX_DEEP_PAGES.
function buildDeepScanPages(games: GameEntry[]): ScanPage[] {
  const CAT_PRIORITY = ['account', 'subscription', 'other']
  const AI_HINTS = [
    'ai', 'gpt', 'claude', 'gemini', 'grok', 'copilot', 'cursor', 'windsurf',
    'railway', 'figma', 'lovable', 'perplexity', 'kimi', 'suno', 'runway',
    'midjourney', 'higgsfield', 'elevenlabs', 'veo', 'nano banana', 'glm',
  ]

  const appGames = games.filter((g) =>
    g.categories.some((c) => c.name.toLowerCase().includes('subscription')),
  )

  const gameRank = (name: string) => {
    const n = name.toLowerCase()
    const words = n.split(/[\s:,./-]+/)
    return AI_HINTS.some((h) => n.includes(h) && (h.length > 3 || words.includes(h))) ? 0 : 1
  }
  const catRank = (name: string) => {
    const n = name.toLowerCase()
    const idx = CAT_PRIORITY.findIndex((p) => n.includes(p))
    return idx === -1 ? CAT_PRIORITY.length : idx
  }

  const ranked: { page: ScanPage; rank: number }[] = []
  for (const game of appGames) {
    const gRank = gameRank(game.name)
    for (const cat of game.categories) {
      ranked.push({
        page: { url: cat.url, source: `${game.name} · ${cat.name}` },
        // Category tier dominates, then AI/dev-tool games within each tier
        rank: catRank(cat.name) * 2 + gRank,
      })
    }
  }
  ranked.sort((a, b) => a.rank - b.rank)
  return ranked.slice(0, MAX_DEEP_PAGES).map((r) => r.page)
}

// ---------- Route handler ----------

export async function POST(request: Request) {
  const deadline = Date.now() + ROUTE_BUDGET_MS

  try {
    const body = await request.json()
    const { url, query, categoryFilter, cookie } = body as {
      url?: string
      query?: string
      categoryFilter?: string
      cookie?: string
    }

    // ----- Global search mode -----
    if (query && typeof query === 'string' && query.trim().length > 0) {
      const games = await getGameIndex(cookie, deadline)
      if (games.length === 0) {
        return NextResponse.json(
          { error: 'Could not load the FunPay game index. Try again or add a session cookie.' },
          { status: 502 },
        )
      }

      const matched = matchGames(games, query)
      if (matched.length === 0) {
        // Deep scan fallback: the query isn't a game name — search listing
        // titles across app/software categories instead.
        const q = query.trim().toLowerCase()
        const deepPages = buildDeepScanPages(games)
        const {
          listings: allListings,
          pagesScanned,
          deadlineReached,
        } = await scrapePages(deepPages, cookie, DEEP_CONCURRENCY, {
          staggerMs: DEEP_STAGGER_MS,
          useCache: true,
          deadline,
        })
        const hits = allListings.filter((l) => titleMatches(l.title, q))
        const partialSuffix = deadlineReached
          ? ` The scan reached its safe time limit after ${pagesScanned} of ${deepPages.length} categories; run it again to reuse cached pages and continue coverage.`
          : ''

        if (hits.length > 0) {
          const sources = Array.from(new Set(hits.map((l) => l.source).filter(Boolean))) as string[]
          return NextResponse.json({
            listings: hits,
            scannedAt: new Date().toISOString(),
            total: hits.length,
            matchedGames: sources,
            pagesScanned,
            partial: deadlineReached,
            notice: `"${query.trim()}" is not a game on FunPay — found ${hits.length} listing(s) mentioning it via a deep scan of ${pagesScanned} app/software categories.${partialSuffix}`,
          })
        }

        return NextResponse.json({
          listings: [],
          scannedAt: new Date().toISOString(),
          total: 0,
          matchedGames: [],
          pagesScanned,
          partial: deadlineReached,
          suggestions: suggestGames(games, query),
          notice: `No game matched "${query.trim()}" (${games.length} games in catalog), and a deep scan of ${pagesScanned} app/software categories found no listings mentioning it.${partialSuffix}`,
        })
      }

      // Collect category pages to scan (optionally filtered by category name)
      const catFilter = categoryFilter?.trim().toLowerCase() || ''
      const pages: ScanPage[] = []
      for (const game of matched) {
        for (const cat of game.categories) {
          if (catFilter && !cat.name.toLowerCase().includes(catFilter)) continue
          pages.push({ url: cat.url, source: `${game.name} · ${cat.name}` })
          if (pages.length >= MAX_PAGES) break
        }
        if (pages.length >= MAX_PAGES) break
      }

      // Fetch with limited concurrency + one retry to avoid FunPay rate limits
      const { listings, failures, pagesScanned, deadlineReached } = await scrapePages(
        pages,
        cookie,
        3,
        { deadline },
      )

      if (listings.length === 0 && failures === pages.length && pages.length > 0) {
        return NextResponse.json(
          { error: 'All category pages failed to load. FunPay may be rate-limiting — wait a moment or add a session cookie.' },
          { status: 502 },
        )
      }

      return NextResponse.json({
        listings,
        scannedAt: new Date().toISOString(),
        total: listings.length,
        matchedGames: matched.map((g) => g.name),
        pagesScanned,
        partial: deadlineReached,
        notice: deadlineReached
          ? `The scan reached its safe time limit after ${pagesScanned} of ${pages.length} categories. Run it again to retry the remaining categories.`
          : undefined,
      })
    }

    // ----- Single URL mode -----
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'Missing target URL or search query' }, { status: 400 })
    }

    let parsedUrl: URL
    try {
      parsedUrl = new URL(url)
    } catch {
      return NextResponse.json({ error: 'Invalid URL format' }, { status: 400 })
    }

    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return NextResponse.json({ error: 'Only http/https URLs are supported' }, { status: 400 })
    }

    const html = await fetchPage(url, cookie, deadline)
    const listings = extractListings(html, url)

    return NextResponse.json({
      listings,
      scannedAt: new Date().toISOString(),
      total: listings.length,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown scraping error'
    return NextResponse.json({ error: `Scrape failed: ${message}` }, { status: 500 })
  }
}
