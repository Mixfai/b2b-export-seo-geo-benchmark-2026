#!/usr/bin/env node
/**
 * EXP-U2: Deterministic Benchmark Aggregator & Report Table Generator
 *
 * Reads public-anonymized-dataset.json and produces:
 * - summary.json (exact numerators, denominators, rates, and failure counts — never hiding missingness)
 * - dataset.csv (clean downloadable public CSV)
 * - report-tables.md (Markdown tables ready for mixfai.com/research/b2b-export-seo-geo-benchmark-2026/)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function rate(num, den) {
  return {
    numerator: num,
    denominator: den,
    pct: den === 0 ? null : Number(((num / den) * 100).toFixed(1)),
  };
}

export function aggregateRecords(records) {
  const totalAttempted = records.length;
  const ok = records.filter((r) => r.fetch_status_class === 'ok' && r.html);
  const byStatus = {};
  for (const r of records) {
    byStatus[r.fetch_status_class] = (byStatus[r.fetch_status_class] || 0) + 1;
  }

  const withRobots = records.filter((r) => r.robots_txt_present && r.robots_bots);

  const metrics = {
    fetch_ok: rate(ok.length, totalAttempted),
    robots_txt_present: rate(withRobots.length, totalAttempted),
    oai_searchbot_allowed: rate(
      withRobots.filter((r) => r.robots_bots['OAI-SearchBot'] !== 'blocked_root').length,
      withRobots.length
    ),
    gptbot_blocked_root: rate(
      withRobots.filter((r) => r.robots_bots.GPTBot === 'blocked_root').length,
      withRobots.length
    ),
    perplexitybot_allowed: rate(
      withRobots.filter((r) => r.robots_bots.PerplexityBot !== 'blocked_root').length,
      withRobots.length
    ),
    valid_xml_sitemap: rate(
      records.filter((r) => r.sitemap_status === 'valid_xml').length,
      totalAttempted
    ),
    indexable_no_noindex: rate(
      ok.filter((r) => !r.html.has_noindex_meta && !r.x_robots_noindex).length,
      ok.length
    ),
    self_canonical: rate(
      ok.filter((r) => r.html.canonical_status === 'self').length,
      ok.length
    ),
    canonical_missing_or_conflict: rate(
      ok.filter((r) => ['missing', 'multiple_conflict', 'different_host', 'invalid'].includes(r.html.canonical_status)).length,
      ok.length
    ),
    thin_initial_html_under_120_words: rate(
      ok.filter((r) => r.html.thin_initial_html).length,
      ok.length
    ),
    js_shell_risk: rate(
      ok.filter((r) => r.html.js_shell_risk).length,
      ok.length
    ),
    hreflang_present: rate(
      ok.filter((r) => r.html.hreflang_present).length,
      ok.length
    ),
    hreflang_with_self_and_xdefault: rate(
      ok.filter((r) => r.html.hreflang_present && r.html.hreflang_has_self && r.html.hreflang_has_x_default).length,
      ok.filter((r) => r.html.hreflang_present).length
    ),
    valid_jsonld_present: rate(
      ok.filter((r) => r.html.jsonld_blocks_valid > 0).length,
      ok.length
    ),
    invalid_jsonld_parse_errors: rate(
      ok.filter((r) => r.html.jsonld_blocks_invalid > 0).length,
      ok.length
    ),
    supported_schema_present: rate(
      ok.filter((r) => r.html.has_supported_schema).length,
      ok.length
    ),
    deprecated_faq_or_howto_schema: rate(
      ok.filter((r) => r.html.has_deprecated_faq_or_howto_schema).length,
      ok.length
    ),
    median_ttfb_ms: (() => {
      const vals = ok.map((r) => r.ttfb_ms).filter((v) => typeof v === 'number').sort((a, b) => a - b);
      if (!vals.length) return null;
      const mid = Math.floor(vals.length / 2);
      return vals.length % 2 ? vals[mid] : Math.round((vals[mid - 1] + vals[mid]) / 2);
    })(),
    median_raw_word_count: (() => {
      const vals = ok.map((r) => r.html.raw_word_count).sort((a, b) => a - b);
      if (!vals.length) return null;
      const mid = Math.floor(vals.length / 2);
      return vals.length % 2 ? vals[mid] : Math.round((vals[mid - 1] + vals[mid]) / 2);
    })(),
  };

  const verticals = [...new Set(records.map((r) => r.vertical))].sort();
  const byVertical = {};
  for (const v of verticals) {
    const sub = records.filter((r) => r.vertical === v);
    const subOk = sub.filter((r) => r.fetch_status_class === 'ok' && r.html);
    byVertical[v] = {
      attempted: sub.length,
      ok: subOk.length,
      self_canonical_pct: rate(subOk.filter((r) => r.html.canonical_status === 'self').length, subOk.length).pct,
      thin_html_pct: rate(subOk.filter((r) => r.html.thin_initial_html).length, subOk.length).pct,
      valid_jsonld_pct: rate(subOk.filter((r) => r.html.jsonld_blocks_valid > 0).length, subOk.length).pct,
      valid_sitemap_pct: rate(sub.filter((r) => r.sitemap_status === 'valid_xml').length, sub.length).pct,
    };
  }

  return {
    total_attempted: totalAttempted,
    total_ok: ok.length,
    fetch_status_counts: byStatus,
    metrics,
    by_vertical: byVertical,
  };
}

export function toCsv(records) {
  const cols = [
    'domain_id',
    'vertical',
    'region',
    'audited_at',
    'fetch_status_class',
    'http_status',
    'ttfb_ms',
    'robots_txt_present',
    'oai_searchbot',
    'gptbot',
    'perplexitybot',
    'sitemap_status',
    'canonical_status',
    'raw_word_count',
    'thin_initial_html',
    'js_shell_risk',
    'hreflang_present',
    'jsonld_blocks_valid',
    'jsonld_blocks_invalid',
    'has_supported_schema',
    'has_deprecated_faq_or_howto_schema',
    'internal_crawlable_links',
    'js_only_links',
  ];
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.join(',')];
  for (const r of records) {
    const row = [
      r.domain_id,
      r.vertical,
      r.region,
      r.audited_at,
      r.fetch_status_class,
      r.http_status,
      r.ttfb_ms,
      r.robots_txt_present,
      r.robots_bots?.['OAI-SearchBot'] ?? '',
      r.robots_bots?.GPTBot ?? '',
      r.robots_bots?.PerplexityBot ?? '',
      r.sitemap_status,
      r.html?.canonical_status ?? '',
      r.html?.raw_word_count ?? '',
      r.html?.thin_initial_html ?? '',
      r.html?.js_shell_risk ?? '',
      r.html?.hreflang_present ?? '',
      r.html?.jsonld_blocks_valid ?? '',
      r.html?.jsonld_blocks_invalid ?? '',
      r.html?.has_supported_schema ?? '',
      r.html?.has_deprecated_faq_or_howto_schema ?? '',
      r.html?.internal_crawlable_links ?? '',
      r.html?.js_only_links ?? '',
    ];
    lines.push(row.map(esc).join(','));
  }
  return lines.join('\n') + '\n';
}

export function toMarkdownTables(summary) {
  const fmt = (m) => (m.pct === null ? `N/A (${m.numerator}/${m.denominator})` : `${m.pct}% (${m.numerator}/${m.denominator})`);
  const m = summary.metrics;
  const lines = [
    '# B2B Export Website SEO & GEO Readiness Benchmark — Aggregate Tables',
    '',
    `- **Total sites attempted**: ${summary.total_attempted} (HTTP 200 HTML parsed: ${summary.total_ok})`,
    `- **Median TTFB**: ${summary.metrics.median_ttfb_ms ?? 'N/A'} ms | **Median raw HTML words**: ${summary.metrics.median_raw_word_count ?? 'N/A'}`,
    '',
    '## Core Deterministic Readiness Metrics',
    '',
    '| Check | Result (Numerator / Denominator) | Hypothesis |',
    '| :--- | :--- | :--- |',
    `| HTTP 200 HTML accessible | ${fmt(m.fetch_ok)} | H001 |`,
    `| Valid XML sitemap reachable | ${fmt(m.valid_xml_sitemap)} | H002 |`,
    `| \`OAI-SearchBot\` allowed at root (among sites with robots.txt) | ${fmt(m.oai_searchbot_allowed)} | H025 |`,
    `| \`GPTBot\` blocked at root (among sites with robots.txt) | ${fmt(m.gptbot_blocked_root)} | H025 |`,
    `| Self-referencing canonical URL | ${fmt(m.self_canonical)} | H004 |`,
    `| Missing / conflicting canonical URL | ${fmt(m.canonical_missing_or_conflict)} | H004 |`,
    `| Thin initial HTML (<120 raw words) | ${fmt(m.thin_initial_html_under_120_words)} | H005 |`,
    `| JS-shell rendering risk (SPA mount + <120 words) | ${fmt(m.js_shell_risk)} | H005 |`,
    `| Valid JSON-LD present | ${fmt(m.valid_jsonld_present)} | H016 |`,
    `| Broken JSON-LD syntax errors | ${fmt(m.invalid_jsonld_parse_errors)} | H016 |`,
    `| Deprecated \`FAQPage\` / \`HowTo\` schema still deployed | ${fmt(m.deprecated_faq_or_howto_schema)} | H028 |`,
    `| \`hreflang\` declared | ${fmt(m.hreflang_present)} | H018 |`,
    '',
    '## Breakdown by Export Vertical',
    '',
    '| Vertical | Attempted | HTTP 200 | Self-Canonical | Thin HTML | Valid JSON-LD | Valid Sitemap |',
    '| :--- | :---: | :---: | :---: | :---: | :---: | :---: |',
  ];
  for (const [v, row] of Object.entries(summary.by_vertical)) {
    lines.push(
      `| ${v} | ${row.attempted} | ${row.ok} | ${row.self_canonical_pct ?? 'N/A'}% | ${row.thin_html_pct ?? 'N/A'}% | ${row.valid_jsonld_pct ?? 'N/A'}% | ${row.valid_sitemap_pct ?? 'N/A'}% |`
    );
  }
  return lines.join('\n') + '\n';
}

function main() {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf('--input');
  const outIdx = args.indexOf('--out');
  if (inputIdx < 0) {
    console.error('Usage: node aggregate.mjs --input <public-anonymized-dataset.json> [--out <dir>]');
    process.exit(1);
  }
  const inputPath = args[inputIdx + 1];
  const outDir = outIdx >= 0 ? args[outIdx + 1] : path.dirname(inputPath);
  const data = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const summary = aggregateRecords(data.records || []);

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'dataset.csv'), toCsv(data.records || []));
  fs.writeFileSync(path.join(outDir, 'report-tables.md'), toMarkdownTables(summary));
  console.log(JSON.stringify({ outDir, total_attempted: summary.total_attempted, total_ok: summary.total_ok }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
