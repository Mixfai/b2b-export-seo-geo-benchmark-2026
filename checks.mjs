/**
 * Deterministic SEO & GEO Readiness Checks (EXP-U2)
 *
 * Pure functions only — zero network I/O, zero subjective LLM judges.
 * Mirrors Firecrawl DevDex's deterministic engineering rigor for B2B export sites.
 */

const TRACKED_BOTS = [
  'Googlebot',
  'Bingbot',
  'OAI-SearchBot',
  'GPTBot',
  'PerplexityBot',
  'ClaudeBot',
];

/**
 * Parse robots.txt according to standard longest-path match per User-Agent group.
 * Returns per-bot access ('allowed' | 'blocked_root' | 'partial_disallow') and declared sitemaps.
 */
export function parseRobotsTxt(rawText) {
  const text = String(rawText || '');
  const sitemaps = [];
  const groups = [];
  let currentAgents = [];
  let currentRules = [];
  let seenRuleInBlock = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) {
      if (currentAgents.length) {
        groups.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
        seenRuleInBlock = false;
      }
      continue;
    }
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();

    if (key === 'sitemap' && val) {
      sitemaps.push(val);
    } else if (key === 'user-agent') {
      if (seenRuleInBlock && currentAgents.length) {
        groups.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
        seenRuleInBlock = false;
      }
      currentAgents.push(val.toLowerCase());
    } else if (key === 'disallow' || key === 'allow') {
      seenRuleInBlock = true;
      currentRules.push({ type: key, path: val });
    }
  }
  if (currentAgents.length) {
    groups.push({ agents: currentAgents, rules: currentRules });
  }

  function evaluateBot(botName) {
    const target = botName.toLowerCase();
    const specific = groups.filter((g) => g.agents.includes(target));
    const wildcard = groups.filter((g) => g.agents.includes('*'));
    const applicable = specific.length > 0 ? specific : wildcard;
    if (applicable.length === 0) return 'allowed';

    const rules = applicable.flatMap((g) => g.rules).filter((r) => r.path !== '');
    if (rules.length === 0) return 'allowed';

    // Evaluate root path "/" using RFC 9309 longest-match precedence (Allow wins tie)
    let bestRoot = null;
    for (const r of rules) {
      if (r.path === '/' || r.path === '/*') {
        const score = r.path.length;
        if (
          !bestRoot ||
          score > bestRoot.score ||
          (score === bestRoot.score && r.type === 'allow')
        ) {
          bestRoot = { type: r.type, score };
        }
      }
    }
    if (bestRoot && bestRoot.type === 'disallow') return 'blocked_root';
    if (rules.some((r) => r.type === 'disallow' && r.path.startsWith('/'))) {
      return 'partial_disallow';
    }
    return 'allowed';
  }

  const bots = {};
  for (const bot of TRACKED_BOTS) {
    bots[bot] = evaluateBot(bot);
  }
  return {
    bots,
    sitemaps: [...new Set(sitemaps)],
    has_rules: groups.length > 0,
  };
}

function decodeBasicEntities(s) {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function normalizeUrlForCanonical(u) {
  try {
    const parsed = new URL(u);
    parsed.hash = '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

function extractAttr(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim() : null;
}

function collectJsonLdTypes(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdTypes(item, out);
    return;
  }
  if (typeof node['@type'] === 'string') out.add(node['@type']);
  else if (Array.isArray(node['@type'])) {
    for (const t of node['@type']) if (typeof t === 'string') out.add(t);
  }
  if (Array.isArray(node['@graph'])) collectJsonLdTypes(node['@graph'], out);
  for (const [k, v] of Object.entries(node)) {
    if (k !== '@graph' && v && typeof v === 'object') collectJsonLdTypes(v, out);
  }
}

const GOOGLE_SUPPORTED_SCHEMA_TYPES = new Set([
  'Organization',
  'WebSite',
  'Product',
  'Offer',
  'Article',
  'NewsArticle',
  'BlogPosting',
  'BreadcrumbList',
  'LocalBusiness',
  'VideoObject',
]);

const DEPRECATED_GOOGLE_RICH_RESULT_TYPES = new Set(['FAQPage', 'HowTo']);

/**
 * Deterministically inspect raw HTML for core technical SEO & GEO readiness signals.
 */
export function analyzeHtml(html, finalUrl) {
  const raw = String(html || '');
  const base = new URL(finalUrl);

  // Title & meta description
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeBasicEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

  const metaTags = raw.match(/<meta\b[^>]*>/gi) || [];
  let metaDescription = '';
  let metaRobots = '';
  for (const tag of metaTags) {
    const name = (extractAttr(tag, 'name') || '').toLowerCase();
    const content = extractAttr(tag, 'content') || '';
    if (name === 'description' && !metaDescription) metaDescription = content;
    if ((name === 'robots' || name === 'googlebot') && content) {
      metaRobots = metaRobots ? `${metaRobots}, ${content}` : content;
    }
  }
  const hasNoindexMeta = /\bnoindex\b/i.test(metaRobots);

  // Link tags: canonical & hreflang
  const linkTags = raw.match(/<link\b[^>]*>/gi) || [];
  const canonicals = [];
  const hreflangs = [];
  for (const tag of linkTags) {
    const rel = (extractAttr(tag, 'rel') || '').toLowerCase();
    const href = extractAttr(tag, 'href');
    if (!href) continue;
    const relTokens = rel.split(/\s+/);
    if (relTokens.includes('canonical')) {
      try {
        canonicals.push(new URL(href, finalUrl).toString());
      } catch {
        canonicals.push(href);
      }
    }
    if (relTokens.includes('alternate')) {
      const hreflang = extractAttr(tag, 'hreflang');
      if (hreflang) {
        let resolved = href;
        try {
          resolved = new URL(href, finalUrl).toString();
        } catch {}
        hreflangs.push({ lang: hreflang.toLowerCase(), href: resolved });
      }
    }
  }

  let canonicalStatus = 'missing';
  const normFinal = normalizeUrlForCanonical(finalUrl);
  if (canonicals.length > 1) {
    canonicalStatus = 'multiple_conflict';
  } else if (canonicals.length === 1) {
    const normCan = normalizeUrlForCanonical(canonicals[0]);
    if (!normCan) canonicalStatus = 'invalid';
    else if (normCan === normFinal) canonicalStatus = 'self';
    else {
      try {
        const canHost = new URL(canonicals[0]).host.toLowerCase();
        canonicalStatus = canHost === base.host.toLowerCase() ? 'different_path' : 'different_host';
      } catch {
        canonicalStatus = 'invalid';
      }
    }
  }

  const hasHreflang = hreflangs.length > 0;
  const hasHreflangXDefault = hreflangs.some((h) => h.lang === 'x-default');
  const hasHreflangSelf = hreflangs.some((h) => normalizeUrlForCanonical(h.href) === normFinal);

  // JSON-LD structured data parsing
  const ldMatches = [
    ...raw.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
  ];
  let jsonLdValidBlocks = 0;
  let jsonLdInvalidBlocks = 0;
  const schemaTypes = new Set();
  for (const m of ldMatches) {
    const body = m[1].trim();
    if (!body) {
      jsonLdInvalidBlocks++;
      continue;
    }
    try {
      const parsed = JSON.parse(body);
      jsonLdValidBlocks++;
      collectJsonLdTypes(parsed, schemaTypes);
    } catch {
      jsonLdInvalidBlocks++;
    }
  }
  const foundTypes = [...schemaTypes].sort();
  const supportedSchemaTypes = foundTypes.filter((t) => GOOGLE_SUPPORTED_SCHEMA_TYPES.has(t));
  const deprecatedSchemaTypes = foundTypes.filter((t) => DEPRECATED_GOOGLE_RICH_RESULT_TYPES.has(t));

  // Headings & crawlable links
  const h1Count = (raw.match(/<h1\b[^>]*>/gi) || []).length;
  const h2Count = (raw.match(/<h2\b[^>]*>/gi) || []).length;

  const aTags = raw.match(/<a\b[^>]*>/gi) || [];
  let internalCrawlableLinks = 0;
  let jsOnlyLinks = 0;
  for (const tag of aTags) {
    const href = extractAttr(tag, 'href');
    if (!href || href === '#' || /^javascript:/i.test(href)) {
      jsOnlyLinks++;
      continue;
    }
    try {
      const resolved = new URL(href, finalUrl);
      if (resolved.host.toLowerCase() === base.host.toLowerCase()) {
        internalCrawlableLinks++;
      }
    } catch {
      // ignore malformed href
    }
  }

  // Raw HTML visible text (strip scripts, styles, noscript, svg, comments)
  const stripped = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const visibleText = decodeBasicEntities(stripped).replace(/\s+/g, ' ').trim();
  const rawWordCount = visibleText ? visibleText.split(/\s+/).length : 0;

  // Deterministic JS-shell / thin initial-HTML heuristic (H005)
  const hasSpaRootMarker = /id=["'](root|app|__next|__nuxt)["']/i.test(raw);
  const thinInitialHtml = rawWordCount < 120;
  const jsShellRisk = thinInitialHtml && hasSpaRootMarker;

  // HTML lang attribute
  const htmlTag = raw.match(/<html\b[^>]*>/i);
  const htmlLang = htmlTag ? extractAttr(htmlTag[0], 'lang') || '' : '';

  return {
    html_lang: htmlLang || null,
    title_present: title.length > 0,
    title_length: title.length,
    meta_description_present: metaDescription.length > 0,
    has_noindex_meta: hasNoindexMeta,
    canonical_status: canonicalStatus,
    hreflang_present: hasHreflang,
    hreflang_count: hreflangs.length,
    hreflang_has_x_default: hasHreflangXDefault,
    hreflang_has_self: hasHreflangSelf,
    h1_count: h1Count,
    h2_count: h2Count,
    raw_word_count: rawWordCount,
    thin_initial_html: thinInitialHtml,
    js_shell_risk: jsShellRisk,
    internal_crawlable_links: internalCrawlableLinks,
    js_only_links: jsOnlyLinks,
    jsonld_blocks_total: ldMatches.length,
    jsonld_blocks_valid: jsonLdValidBlocks,
    jsonld_blocks_invalid: jsonLdInvalidBlocks,
    schema_types: foundTypes,
    has_supported_schema: supportedSchemaTypes.length > 0,
    has_deprecated_faq_or_howto_schema: deprecatedSchemaTypes.length > 0,
  };
}
