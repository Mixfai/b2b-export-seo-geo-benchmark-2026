# B2B Export Website SEO & GEO Readiness Benchmark — Aggregate Tables

- **Total sites attempted**: 130 (HTTP 200 HTML parsed: 102)
- **Median TTFB**: 649 ms | **Median raw HTML words**: 952

## Core Deterministic Readiness Metrics

| Check | Result (Numerator / Denominator) | Hypothesis |
| :--- | :--- | :--- |
| HTTP 200 HTML accessible | 78.5% (102/130) | H001 |
| Valid XML sitemap reachable | 66.2% (86/130) | H002 |
| `OAI-SearchBot` allowed at root (among sites with robots.txt) | 100% (97/97) | H025 |
| `GPTBot` blocked at root (among sites with robots.txt) | 1% (1/97) | H025 |
| Self-referencing canonical URL | 62.7% (64/102) | H004 |
| Missing / conflicting canonical URL | 33.3% (34/102) | H004 |
| Thin initial HTML (<120 raw words) | 8.8% (9/102) | H005 |
| JS-shell rendering risk (SPA mount + <120 words) | 2.9% (3/102) | H005 |
| Valid JSON-LD present | 47.1% (48/102) | H016 |
| Broken JSON-LD syntax errors | 0% (0/102) | H016 |
| Deprecated `FAQPage` / `HowTo` schema still deployed | 2.9% (3/102) | H028 |
| `hreflang` declared | 48% (49/102) | H018 |

## Breakdown by Export Vertical

| Vertical | Attempted | HTTP 200 | Self-Canonical | Thin HTML | Valid JSON-LD | Valid Sitemap |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Building Materials & Architectural Glass | 26 | 20 | 60% | 5% | 45% | 65.4% |
| EV / Solar / Energy Hardware | 26 | 21 | 47.6% | 14.3% | 23.8% | 73.1% |
| Electronic Components & PCB/EMS | 26 | 22 | 72.7% | 9.1% | 54.5% | 65.4% |
| Industrial Machinery & CNC | 26 | 19 | 68.4% | 5.3% | 52.6% | 57.7% |
| Packaging & Medical Consumables | 26 | 20 | 65% | 10% | 60% | 69.2% |
