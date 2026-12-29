/**
 * SSRF-Hardened Streaming HTTP(S) Readability Proxy & SQLite Cache
 *
 * Security Invariants:
 * 1. Only http:// and https:// URLs permitted.
 * 2. Resolves DNS records via node:dns/promises and rejects loopback, RFC1918,
 *    CGNAT (100.64.0.0/10), link-local (169.254.0.0/16), and IPv6 ULA/link-local targets.
 * 3. Uses manual redirect handling (up to 3 hops) validating every redirect target against SSRF.
 * 4. Caps response body reads at 512KB with an 8s AbortController timeout.
 * 5. Converts HTML into ANSI-highlighted readability text and caches in SQLite WAL netstack_cache.
 */

import dns from 'node:dns/promises';
import net from 'node:net';
import { meshDb } from './db.js';
import { meshEvents } from './events.js';

const MAX_BODY_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) return true; // link-local
    if (lower.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

async function assertPublicTarget(urlStr: string): Promise<URL> {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Disallowed URL scheme "${parsed.protocol}". Only http: and https: are permitted.`);
  }

  const host = parsed.hostname;
  if (!host) {
    throw new Error('Missing URL hostname.');
  }
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`Blocked internal hostname "${host}" (SSRF protection).`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(`Blocked private/reserved IP address "${host}" (SSRF protection).`);
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`DNS resolution failed for ${host}.`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`DNS resolved "${host}" to private/reserved address ${rec.address} (SSRF protection).`);
    }
  }
  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

export function extractReadableText(rawBody: string, contentType: string, targetUrl: string): {
  title: string;
  sanitizedText: string;
} {
  if (contentType.includes('application/json')) {
    try {
      const formatted = JSON.stringify(JSON.parse(rawBody), null, 2);
      return {
        title: targetUrl,
        sanitizedText: `\x1b[1;36m=== JSON Payload (${targetUrl}) ===\x1b[0m\n${formatted.slice(0, 12000)}`,
      };
    } catch {
      return { title: targetUrl, sanitizedText: rawBody.slice(0, 12000) };
    }
  }

  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    return {
      title: targetUrl,
      sanitizedText: rawBody.slice(0, 12000),
    };
  }

  const titleMatch = rawBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : targetUrl;

  let cleaned = rawBody
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, '\n')
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\x1b[1;36m# $1\x1b[0m\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\x1b[1;34m## $1\x1b[0m\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\x1b[33m### $1\x1b[0m\n')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const cleanLabel = label.replace(/<[^>]+>/g, '').trim();
      return cleanLabel ? `${cleanLabel} (${href})` : href;
    })
    .replace(/<(li)[^>]*>/gi, '\n  • ')
    .replace(/<(p|div|br|tr|section|article|blockquote)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  cleaned = decodeHtmlEntities(cleaned)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const header = `\x1b[1;32m[LIVE READABILITY STREAM]\x1b[0m ${title}`;
  return {
    title,
    sanitizedText: `${header}\n\n${cleaned.slice(0, 12000)}`,
  };
}

function parseCacheTtlMs(cacheControl: string | null): number {
  if (!cacheControl) return 120_000;
  if (/no-store|private/i.test(cacheControl)) return 0;
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  if (maxAgeMatch) {
    const sec = Math.max(30, Math.min(600, Number(maxAgeMatch[1])));
    return sec * 1000;
  }
  return 120_000;
}

export async function fetchSanitizedUrl(
  rawUrl: string,
  options?: { bypassCache?: boolean }
): Promise<{
  status: number;
  statusText: string;
  url: string;
  title: string;
  contentType: string;
  latencyMs: number;
  rawBytes: number;
  cacheHit: boolean;
  headers: Record<string, string>;
  sanitizedText: string;
}> {
  const startedAt = Date.now();
  await assertPublicTarget(rawUrl);

  if (!options?.bypassCache) {
    const cached = meshDb.getCachedHttpResponse(rawUrl);
    if (cached) {
      meshEvents.publish('netstack_fetch', {
        url: rawUrl,
        status: cached.status,
        cacheHit: true,
        latencyMs: Date.now() - startedAt,
      });
      return {
        status: cached.status,
        statusText: 'OK (SQLite WAL Cache)',
        url: cached.url,
        title: cached.title,
        contentType: cached.contentType,
        latencyMs: Math.max(1, Date.now() - startedAt),
        rawBytes: cached.rawBytes,
        cacheHit: true,
        headers: cached.headers,
        sanitizedText: `\x1b[90m[CACHE HIT: TTL valid in SQLite netstack_cache]\x1b[0m\n${cached.sanitizedText}`,
      };
    }
  }

  let currentUrl = rawUrl;
  let response: Response | null = null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublicTarget(currentUrl);
      response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Android-Mesh-Browser--Runixlabs/2.0 (Android; SCION-Ready; Readability-TextStream)',
          Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) break;
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      break;
    }

    if (!response) {
      throw new Error('No HTTP response received.');
    }

    const contentType = response.headers.get('content-type') || 'text/plain; charset=utf-8';
    const headersObj: Record<string, string> = {};
    for (const key of ['content-type', 'cache-control', 'server', 'etag', 'last-modified']) {
      const val = response.headers.get(key);
      if (val) headersObj[key] = val;
    }

    // Stream body up to MAX_BODY_BYTES
    let totalBytes = 0;
    const chunks: Uint8Array[] = [];
    if (response.body) {
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        const remaining = MAX_BODY_BYTES - totalBytes;
        if (remaining <= 0) {
          await reader.cancel().catch(() => {});
          break;
        }
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        chunks.push(slice);
        totalBytes += slice.byteLength;
        if (totalBytes >= MAX_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    }

    const rawText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
    const { title, sanitizedText } = extractReadableText(rawText, contentType, currentUrl);
    const latencyMs = Date.now() - startedAt;

    const ttlMs = parseCacheTtlMs(response.headers.get('cache-control'));
    if (response.ok && ttlMs > 0) {
      meshDb.setCachedHttpResponse({
        url: rawUrl,
        status: response.status,
        contentType,
        title,
        headers: headersObj,
        sanitizedText,
        rawBytes: totalBytes,
        cachedAt: Date.now(),
        expiresAt: Date.now() + ttlMs,
      });
    }

    meshEvents.publish('netstack_fetch', {
      url: currentUrl,
      status: response.status,
      cacheHit: false,
      latencyMs,
      rawBytes: totalBytes,
    });

    return {
      status: response.status,
      statusText: response.statusText || 'OK',
      url: currentUrl,
      title,
      contentType,
      latencyMs,
      rawBytes: totalBytes,
      cacheHit: false,
      headers: headersObj,
      sanitizedText,
    };
  } finally {
    clearTimeout(timeout);
  }
}
