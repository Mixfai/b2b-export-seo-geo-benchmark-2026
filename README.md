# B2B Export Website SEO & GEO Readiness Benchmark (2026)

Open, reproducible, 100% deterministic technical audit harness and anonymized 130-site dataset measuring search & AI-crawler readiness across 5 B2B export manufacturing verticals.

- **Full Report**: https://mixfai.com/research/b2b-export-seo-geo-benchmark-2026/
- **Methodology**: Zero LLM scoring, zero agency rankings, zero named-and-shamed companies. Every check is deterministic (`robots.txt` RFC 9309 parsing, canonical normalization, raw HTML word count, JS-shell detection, JSON-LD syntax & schema classification, `hreflang`, XML sitemap reachability).
- **Anonymization**: All 130 audited sites in `data/` use salted SHA-256 `domain_id` hashes with raw domains and URLs stripped. Transport/HTTP/WAF failures are preserved in explicit buckets (`fetch_status_class`) and never collapsed into zero.

## Headline Findings (`n=130` Attempted, `102` HTTP 200 HTML Parsed · 2026-12-09)

Audited from a single Asia vantage point across 5 stratified export manufacturing verticals (26 domains per vertical: `79` China-based export manufacturers vs. `51` global industrial peers):

| Deterministic Check | Overall (`n=130` / `102` OK) | `CN-export` (`64` OK) | `Global-ref` (`38` OK) | Gap (`CN − Global`) |
| :--- | :---: | :---: | :---: | :---: |
| HTTP 200 HTML accessible | 78.5% (102/130) | 81.0% | 74.5% | +6.5 pp |
| Valid XML sitemap reachable | 66.2% (86/130) | 68.4% | 62.7% | +5.7 pp |
| `OAI-SearchBot` allowed at root (of `robots.txt`) | 100.0% (97/97) | 100.0% | 100.0% | 0.0 pp |
| `GPTBot` blocked at root (of `robots.txt`) | 1.0% (1/97) | 0.0% | 2.6% | -2.6 pp |
| Self-referencing canonical URL | 62.7% (64/102) | **51.6%** | **81.6%** | **-30.0 pp** |
| Missing or conflicting canonical | 33.3% (34/102) | **46.9%** | **10.5%** | **+36.4 pp** |
| Thin initial HTML (<120 raw words) | 8.8% (9/102) | **14.1%** | **0.0%** | **+14.1 pp** |
| Valid JSON-LD present | 47.1% (48/102) | **39.1%** | **60.5%** | **-21.4 pp** |
| Deprecated `FAQPage`/`HowTo` schema | 2.9% (3/102) | 3.1% | 2.6% | +0.5 pp |
| `hreflang` declared | 48.0% (49/102) | **34.4%** | **71.1%** | **-36.7 pp** |

**Key takeaway:** AI crawler bans in `robots.txt` are not what holds B2B export sites back (`100%` of parseable `robots.txt` files allow `OAI-SearchBot`). The real bottlenecks are WAF/4xx access blocks (`16/130`) and technical hygiene gaps on Chinese export sites — missing/conflicting canonicals (`46.9%`), missing `hreflang` (`65.6%`), missing JSON-LD (`60.9%`), and thin initial HTML (`14.1%`).

## Quick Start (Requires Node.js 20+)

```bash
# 1. Run deterministic unit tests (robots parsing, HTML checks, non-leakage check)
node --test audit-runner.test.mjs

# 2. Reproduce aggregate summary & CSV directly from the anonymized 130-site dataset
node aggregate.mjs --input ./data/public-anonymized-dataset.json --out ./reproduced

# 3. Run a polite audit on your own target list (or the 10-site public example seed)
node audit-runner.mjs --targets targets-seed.json --out ./out-local --concurrency 3 --delay-ms 1200
node aggregate.mjs --input ./out-local/public-anonymized-dataset.json --out ./out-local
```

## Included Files
- `checks.mjs` — Deterministic HTML & RFC 9309 `robots.txt` analyzers.
- `audit-runner.mjs` — Politeness-throttled runner (`1.2s` default delay, max 3 concurrent, strict `0600` private log separation).
- `aggregate.mjs` — Computes exact numerators, denominators, vertical tables, and CSV exports.
- `audit-runner.test.mjs` — Automated unit tests verifying parsing and zero raw-domain leakage.
- `targets-seed.json` — 10-site public smoke-test example template.
- `data/public-anonymized-dataset.json` & `data/dataset.csv` — Full anonymized 130-site benchmark dataset (`2026-12-09`).
- `data/summary.json` & `data/report-tables.md` — Pre-computed aggregate tables.

## Limitations
- Single-vantage fetch from Asia (`2026-12-09`); TTFB reflects that vantage point rather than global CDN performance.
- Checks initial server-rendered HTML only (no headless browser execution), which intentionally mirrors lightweight AI retrieval bots and first-pass crawlers.
- Technical readiness is a prerequisite for indexing and AI retrieval — not proof of search rankings or revenue.

## License
MIT License — see `LICENSE`.
