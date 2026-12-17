import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeHtml, parseRobotsTxt } from './checks.mjs';
import { anonymizeDomain, stripPrivateFields } from './audit-runner.mjs';
import { aggregateRecords, toCsv, toMarkdownTables } from './aggregate.mjs';

test('parseRobotsTxt separates OAI-SearchBot allow from GPTBot disallow', () => {
  const txt = `
User-agent: *
Allow: /

User-agent: GPTBot
Disallow: /

User-agent: OAI-SearchBot
Allow: /

Sitemap: https://example-exporter.com/sitemap.xml
`;
  const res = parseRobotsTxt(txt);
  assert.equal(res.bots.Googlebot, 'allowed');
  assert.equal(res.bots['OAI-SearchBot'], 'allowed');
  assert.equal(res.bots.GPTBot, 'blocked_root');
  assert.deepEqual(res.sitemaps, ['https://example-exporter.com/sitemap.xml']);
});

test('analyzeHtml detects self canonical, valid/invalid JSON-LD, deprecated FAQPage, hreflang, and JS-shell risk', () => {
  const richHtml = `<!doctype html><html lang="en"><head>
    <title>Precision CNC Exporter</title>
    <meta name="description" content="ISO 9001 CNC components">
    <link rel="canonical" href="https://example.com/en/">
    <link rel="alternate" hreflang="en" href="https://example.com/en/">
    <link rel="alternate" hreflang="x-default" href="https://example.com/en/">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme CNC"}</script>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage"}</script>
    <script type="application/ld+json">{broken json</script>
  </head><body>
    <h1>CNC Parts</h1><h2>Tolerances</h2>
    <p>${'precision aluminium machining export '.repeat(40)}</p>
    <a href="/products/">Products</a>
    <a href="javascript:void(0)">Bad link</a>
  </body></html>`;

  const r = analyzeHtml(richHtml, 'https://example.com/en/');
  assert.equal(r.canonical_status, 'self');
  assert.equal(r.hreflang_present, true);
  assert.equal(r.hreflang_has_self, true);
  assert.equal(r.hreflang_has_x_default, true);
  assert.equal(r.jsonld_blocks_valid, 2);
  assert.equal(r.jsonld_blocks_invalid, 1);
  assert.equal(r.has_supported_schema, true);
  assert.equal(r.has_deprecated_faq_or_howto_schema, true);
  assert.equal(r.thin_initial_html, false);
  assert.equal(r.js_shell_risk, false);
  assert.equal(r.internal_crawlable_links, 1);
  assert.equal(r.js_only_links, 1);

  const spaShell = `<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>`;
  const r2 = analyzeHtml(spaShell, 'https://spa-exporter.com/');
  assert.equal(r2.thin_initial_html, true);
  assert.equal(r2.js_shell_risk, true);
  assert.equal(r2.canonical_status, 'missing');
});

test('stripPrivateFields guarantees zero raw domain or URL leakage in public exports', () => {
  const raw = {
    domain_id: anonymizeDomain('secret-factory.com', 'salt-1'),
    domain: 'secret-factory.com',
    url: 'https://secret-factory.com/',
    final_url: 'https://www.secret-factory.com/',
    robots_url: 'https://secret-factory.com/robots.txt',
    sitemap_urls: ['https://secret-factory.com/sitemap.xml'],
    vertical: 'Industrial Machinery & CNC',
    region: 'CN-export',
    audited_at: '2026-12-09T00:00:00Z',
    fetch_status_class: 'ok',
    http_status: 200,
    ttfb_ms: 420,
    robots_txt_present: true,
    robots_bots: { 'OAI-SearchBot': 'allowed', GPTBot: 'blocked_root', PerplexityBot: 'allowed' },
    sitemap_status: 'valid_xml',
    html: {
      has_noindex_meta: false,
      canonical_status: 'self',
      raw_word_count: 350,
      thin_initial_html: false,
      js_shell_risk: false,
      hreflang_present: false,
      hreflang_has_self: false,
      hreflang_has_x_default: false,
      jsonld_blocks_valid: 1,
      jsonld_blocks_invalid: 0,
      has_supported_schema: true,
      has_deprecated_faq_or_howto_schema: false,
      internal_crawlable_links: 12,
      js_only_links: 0,
    },
  };
  const pub = stripPrivateFields(raw);
  assert.ok(!JSON.stringify(pub).includes('secret-factory.com'));

  const summary = aggregateRecords([pub]);
  assert.equal(summary.total_attempted, 1);
  assert.equal(summary.metrics.self_canonical.pct, 100);
  const csv = toCsv([pub]);
  assert.ok(!csv.includes('secret-factory.com'));
  const md = toMarkdownTables(summary);
  assert.ok(md.includes('Industrial Machinery & CNC'));
});
