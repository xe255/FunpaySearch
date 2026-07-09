export interface Listing {
  id: string
  title: string
  price: number
  priceRaw: string
  seller: string
  amount: string
  url: string
  source?: string // "Game · Category" when found via global search
  dead?: boolean // true when verification found the offer expired/deleted
}

export type SearchMode = 'url' | 'global'

export interface ScanConfig {
  mode: SearchMode
  targetUrl: string
  query: string
  categoryFilter: string
  minPrice: string
  maxPrice: string
  includeKeywords: string
  excludeKeywords: string
  intervalSeconds: number // 0 = manual only
  cookie: string
  // Global mode: only show listings whose description mentions the search term.
  // Filters out spam/cross-posted listings inside a matched game's categories.
  strictMatch: boolean
}

export const DEFAULT_CONFIG: ScanConfig = {
  mode: 'global',
  targetUrl: '',
  query: '',
  categoryFilter: '',
  minPrice: '',
  maxPrice: '',
  includeKeywords: '',
  excludeKeywords: '',
  intervalSeconds: 0,
  cookie: '',
  strictMatch: true,
}
