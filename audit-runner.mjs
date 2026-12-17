#!/usr/bin/env node
/**
 * EXP-U2: B2B Export Website SEO & GEO Readiness Benchmark Runner
 *
 * Politeness-enforced, 100% deterministic auditor.
 * - Respects robots.txt and rate limits (default 1.2s delay, max 3 concurrent).
 * - Preserves exact transport failures separately (never turns failures into 0).
 * - Produces strictly anonymized public outputs (salted SHA-256 domain_id; zero domains/PII).
 *
 * Usage:
 *   node audit-runner.mjs --targets targets-seed.json --out ./out-smoke --concurrency 3 --delay-ms 1200
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeHtml, parseRobotsTxt } from './checks.mjs';

const USER_AGENT =
  'MixfaiExportGeoBenchmark/1.0 (+https://www.mixfai.com/research/b2b-export-seo-geo-benchmark-2026/)';

export function anonymizeDomain(domain, salt) {
  return crypto
    .createHash('sha256')
    .update(`${salt}:${String(domain).toLowerCase().trim()}`)
    .digest('hex')
    .slice(0, 16);
}

export function stripPrivateFields(record) {
  const { domain, url, final_url, robots_url, sitemap_urls, ...publicRecord } = record;
  return publicRecord;
}

async function timedFetch(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const text = await res.text();
    const elapsedMs = Math.round(performance.now() - t0);
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: res.url,
      redirected: res.redirected,
      contentType: res.headers.get('content-type') || '',
      xRobotsTag: res.headers.get('x-robots-tag') || '',
      elapsedMs,
      text,
      errorClass: null,
      errorMessage: null,
    };
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - t0);
    const msg = String(err?.message || err);
    const isTimeout = err?.name === 'AbortError' || /timeout|aborted/i.test(msg);
    const isDns = /ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(msg);
    return {
      ok: false,
      status: null,
      finalUrl: url,
      redirected: false,
      contentType: '',
      xRobotsTag: '',
      elapsedMs,
      text: '',
      errorClass: isTimeout ? 'timeout' : isDns ? 'dns_error' : 'network_error',
      errorMessage: msg.slice(0, 200),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function auditSingleTarget(target, { timeoutMs = 12000, salt = 'exp-u2-v1' } = {}) {
  const baseUrl = target.url.startsWith('http') ? target.url : `https://${target.url}`;
  const origin = new URL(baseUrl).origin;
  const domain = new URL(baseUrl).host.toLowerCase();
  const robotsUrl = `${origin}/robots.txt`;
  const auditedAt = new Date().toISOString();

  // 1. Fetch & parse robots.txt first
  const robotsRes = await timedFetch(robotsUrl, timeoutMs);
  const robotsParsed =
    robotsRes.ok && robotsRes.status === 200 && !/text\/html/i.test(robotsRes.contentType)
      ? parseRobotsTxt(robotsRes.text)
      : null;

  // Respect explicit global wildcard disallow ("Disallow: /")
  const blockedForBenchmark = robotsParsed?.bots?.Googlebot === 'blocked_root';

  // 2. Fetch target page HTML (unless robots.txt explicitly disallows root)
  let pageRes = null;
  let htmlMetrics = null;
  let statusClass = 'unknown';

  if (blockedForBenchmark) {
    statusClass = 'robots_disallowed';
  } else {
    pageRes = await timedFetch(baseUrl, timeoutMs);
    if (pageRes.errorClass) {
      statusClass = pageRes.errorClass;
    } else if (pageRes.status >= 500) {
      statusClass = 'http_5xx';
    } else if (pageRes.status >= 400) {
      statusClass = 'http_4xx';
    } else if (pageRes.status >= 200 && pageRes.status < 300) {
      statusClass = 'ok';
      htmlMetrics = analyzeHtml(pageRes.text, pageRes.finalUrl);
    } else {
      statusClass = `http_${pageRes.status}`;
    }
  }

  // 3. Check sitemap reachability (declared in robots.txt or default /sitemap.xml)
  const candidateSitemap = robotsParsed?.sitemaps?.[0] || `${origin}/sitemap.xml`;
  let sitemapStatus = 'unknown';
  if (!blockedForBenchmark) {
    const smRes = await timedFetch(candidateSitemap, Math.min(timeoutMs, 8000));
    if (smRes.ok && /<urlset|<sitemapindex/i.test(smRes.text)) {
      sitemapStatus = 'valid_xml';
    } else if (smRes.status === 404) {
      sitemapStatus = 'not_found';
    } else if (smRes.errorClass) {
      sitemapStatus = smRes.errorClass;
    } else {
      sitemapStatus = 'non_xml_or_error';
    }
  }

  const xRobotsNoindex = /\bnoindex\b/i.test(pageRes?.xRobotsTag || '');
  const redirectHostChange =
    pageRes && pageRes.ok
      ? new URL(pageRes.finalUrl).host.toLowerCase() !== domain
      : null;

  return {
    domain_id: anonymizeDomain(domain, salt),
    domain,
    url: baseUrl,
    final_url: pageRes?.finalUrl || null,
    robots_url: robotsUrl,
    sitemap_urls: robotsParsed?.sitemaps || [],
    vertical: target.vertical,
    region: target.region || 'global',
    audited_at: auditedAt,
    fetch_status_class: statusClass,
    http_status: pageRes?.status ?? null,
    ttfb_ms: pageRes?.elapsedMs ?? null,
    redirected: pageRes?.redirected ?? null,
    redirect_host_change: redirectHostChange,
    x_robots_noindex: pageRes ? xRobotsNoindex : null,
    robots_txt_present: Boolean(robotsParsed),
    robots_bots: robotsParsed?.bots ?? null,
    robots_declared_sitemap: Boolean(robotsParsed && robotsParsed.sitemaps.length > 0),
    sitemap_status: sitemapStatus,
    html: htmlMetrics,
  };
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback = null) => {
    const i = args.indexOf(flag);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
  };
  const targetsPath = getArg('--targets');
  const outDir = getArg('--out', path.join(path.dirname(fileURLToPath(import.meta.url)), 'out'));
  const concurrency = Math.max(1, Math.min(5, Number(getArg('--concurrency', '3'))));
  const delayMs = Math.max(250, Number(getArg('--delay-ms', '1200')));
  const timeoutMs = Number(getArg('--timeout-ms', '12000'));
  const salt = process.env.BENCHMARK_ANONYMIZE_SALT || 'mixfai-exp-u2-2026-v1';

  if (!targetsPath) {
    console.error('Usage: node audit-runner.mjs --targets <targets.json> [--out <dir>]');
    process.exit(1);
  }

  const targetFile = JSON.parse(fs.readFileSync(targetsPath, 'utf8'));
  const targets = targetFile.targets || [];
  fs.mkdirSync(outDir, { recursive: true });

  const privateRecords = new Array(targets.length);
  let cursor = 0;

  async function worker() {
    while (cursor < targets.length) {
      const idx = cursor++;
      privateRecords[idx] = await auditSingleTarget(targets[idx], { timeoutMs, salt });
      if (cursor < targets.length) await sleep(delayMs);
    }
  }

  console.error(`Auditing ${targets.length} targets (concurrency=${concurrency}, delay=${delayMs}ms)...`);
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));

  const publicRecords = privateRecords.map(stripPrivateFields);
  const privatePath = path.join(outDir, 'private-audit-raw.json');
  const publicPath = path.join(outDir, 'public-anonymized-dataset.json');

  fs.writeFileSync(
    privatePath,
    JSON.stringify({ run_at: new Date().toISOString(), count: privateRecords.length, records: privateRecords }, null, 2) + '\n',
    { mode: 0o600 }
  );
  fs.writeFileSync(
    publicPath,
    JSON.stringify({ run_at: new Date().toISOString(), count: publicRecords.length, records: publicRecords }, null, 2) + '\n'
  );

  console.log(JSON.stringify({ audited: publicRecords.length, publicPath, privatePath }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
