# FunPay Global Search & Sniper

A free, open-source tool to search **globally** across [FunPay.com](https://funpay.com) — something FunPay itself doesn't offer. Search any game, app, or product across all categories, filter by price and keywords, and get auto-scan alerts when new listings appear.

## Features

- **Global search** — type a game name (`Fortnite`, `wow`, `cs2`) or any product (`ChatGPT`, `v0.app`) and it finds matching categories automatically, including typo tolerance and abbreviations
- **Deep scan** — if your query isn't a game, it scans app/software categories and matches listing titles directly
- **Filters** — min/max price, include/exclude keywords, category filter, strict match to hide spam listings
- **Sniper mode** — auto-scan on an interval with a sound alert + badge when new listings appear
- **Offer verification** — automatically checks that offers are still purchasable and marks dead/sold listings
- **URL mode** — paste any FunPay category URL to track it directly
- **Optional session cookie** — add your `PHPSESSID` / `golden_key` in Advanced Settings if you get rate-limited or blocked

## Tech Stack

- [Next.js 16](https://nextjs.org) (App Router) + React 19
- [Tailwind CSS v4](https://tailwindcss.com)
- [Cheerio](https://cheerio.js.org) for server-side HTML parsing

No database, no API keys, no environment variables required.

## Getting Started (Local)

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Deploy for Free (24/7)

The easiest way to run this 24/7 for free is [Vercel](https://vercel.com)'s Hobby plan:

1. Push this repo to GitHub
2. Go to [vercel.com/new](https://vercel.com/new) and import the repo
3. Click **Deploy** — no configuration needed

Your site will be live at `your-project.vercel.app` around the clock, for free, forever (within Hobby plan limits). The scraping runs in serverless API routes, so there's no server to maintain.

> **Note:** auto-scan runs in your browser while the tab is open. The site itself is always online, but scheduled background scanning would require adding a cron job.

## Disclaimer

This tool scrapes publicly available listing pages from FunPay for personal use. It is not affiliated with or endorsed by FunPay. Use responsibly and respect FunPay's terms of service and rate limits.

## License

MIT
