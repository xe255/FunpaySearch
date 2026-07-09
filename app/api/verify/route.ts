import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// FunPay 429s aggressive bursts — keep concurrency low, pace requests,
// and retry rate-limited checks once with a backoff.
const FUNPAY_HOST = 'funpay.com'
const MAX_URLS = 60
const CONCURRENCY = 2
const STAGGER_MS = 350
const RETRY_BACKOFF_MS = 2500

// FunPay renders "Offer not found" (EN) / "Предложение не найдено" (RU)
// with HTTP 200 when an offer has been sold, deleted, or expired.
const DEAD_PATTERNS = /Offer not found|has expired, been deleted|Предложение не найдено/i

function buildHeaders(cookie?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9,ru;q=0.8',
    Referer: `https://${FUNPAY_HOST}/`,
  }
  if (cookie && cookie.trim().length > 0) {
    headers.Cookie = cookie.trim()
  }
  return headers
}

async function checkOffer(url: string, cookie?: string, retry = true): Promise<boolean | null> {
  try {
    const response = await fetch(url, {
      headers: buildHeaders(cookie),
      cache: 'no-store',
      redirect: 'follow',
    })
    if (response.status === 404 || response.status === 410) return false
    // Rate limited — back off and retry once before giving up
    if (response.status === 429 && retry) {
      await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS))
      return checkOffer(url, cookie, false)
    }
    // Blocked or still rate-limited — unknown, don't mark dead
    if (!response.ok) return null
    const html = await response.text()
    return !DEAD_PATTERNS.test(html)
  } catch {
    return null
  }
}

export async function POST(request: Request) {
  let body: { urls?: unknown; cookie?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }

  const cookie = typeof body.cookie === 'string' ? body.cookie : undefined
  const urls = Array.isArray(body.urls)
    ? body.urls.filter(
        (u): u is string =>
          typeof u === 'string' &&
          (() => {
            try {
              const parsed = new URL(u)
              return parsed.hostname === FUNPAY_HOST || parsed.hostname.endsWith(`.${FUNPAY_HOST}`)
            } catch {
              return false
            }
          })(),
      )
    : []

  if (urls.length === 0) {
    return NextResponse.json({ error: 'Provide a "urls" array of FunPay offer URLs.' }, { status: 400 })
  }

  const capped = Array.from(new Set(urls)).slice(0, MAX_URLS)
  // alive: true = confirmed alive, false = confirmed dead, null = unknown
  const results: { url: string; alive: boolean | null }[] = new Array(capped.length)
  let cursor = 0

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, capped.length) }, async () => {
      while (cursor < capped.length) {
        const index = cursor++
        const url = capped[index]
        results[index] = { url, alive: await checkOffer(url, cookie) }
        await new Promise((r) => setTimeout(r, STAGGER_MS))
      }
    }),
  )

  return NextResponse.json({
    results,
    checked: capped.length,
    // Checks that got a definitive answer (not rate-limited/blocked)
    confirmed: results.filter((r) => r.alive !== null).length,
    skipped: urls.length - capped.length,
    verifiedAt: new Date().toISOString(),
  })
}
