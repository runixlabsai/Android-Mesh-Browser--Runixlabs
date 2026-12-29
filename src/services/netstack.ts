import { STATIC_WEB_DOCS } from '../data/seedData';
import { ScionPath, TransportType } from '../types/meshbrowser';

export interface HttpResponse {
  status: number;
  statusText: string;
  url: string;
  contentType: string;
  latencyMs: number;
  cacheHit?: boolean;
  headers: Record<string, string>;
  body: string;
  sanitizedText: string;
  transportUsed: TransportType;
  scionPath?: ScionPath;
}

export class NetstackService {
  private connectionPool: Map<string, number> = new Map();

  /**
   * Fetches an HTTP or HTTPS resource via SSRF-hardened backend proxy (/api/netstack/fetch)
   * with SQLite WAL caching, falling back gracefully to seeded architecture docs if offline.
   */
  public async fetchUrl(
    url: string,
    usePsiphon: boolean,
    scionPath?: ScionPath,
    useCloudflare = false
  ): Promise<HttpResponse> {
    const normalized = url.trim();
    const hostname = this.extractHostname(normalized);
    const pooledCount = (this.connectionPool.get(hostname) || 0) + 1;
    this.connectionPool.set(hostname, pooledCount);

    const transport: TransportType = usePsiphon
      ? 'psiphon_tunnel'
      : useCloudflare
        ? 'cloudflare_tunnel'
        : scionPath?.selected
          ? 'scion_multipath'
          : 'direct_ip';

    // Check pre-seeded core SCION documentation first if matching static doc URL
    if (STATIC_WEB_DOCS[normalized]) {
      const doc = STATIC_WEB_DOCS[normalized];
      return {
        status: 200,
        statusText: 'OK',
        url: normalized,
        contentType: doc.contentType,
        latencyMs: scionPath ? scionPath.latencyMs : 14,
        cacheHit: true,
        headers: {
          server: 'meshbrowser-netstack/2.0',
          'content-type': doc.contentType,
          'x-scion-isd-as': scionPath?.isdAs || 'none',
          'x-psiphon-egress': usePsiphon ? 'enabled' : 'bypassed',
          'x-cloudflare-egress': useCloudflare ? 'quic-anycast' : 'standby',
          'x-content-security-policy': "default-src 'none'; text-stream-only",
        },
        body: doc.textContent,
        sanitizedText: `\x1b[1;32m[SEEDED ARCHITECTURE STREAM]\x1b[0m ${normalized}\n\n${this.sanitizeToTerminalText(doc.textContent)}`,
        transportUsed: transport,
        scionPath,
      };
    }

    // Attempt live SSRF-hardened server proxy fetch
    try {
      const res = await fetch('/api/netstack/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized }),
      });

      const data = await res.json();
      if (res.ok && data.sanitizedText) {
        return {
          status: data.status || 200,
          statusText: data.statusText || 'OK',
          url: data.url || normalized,
          contentType: data.contentType || 'text/html',
          latencyMs: data.latencyMs || 25,
          cacheHit: Boolean(data.cacheHit),
          headers: data.headers || {},
          body: data.sanitizedText,
          sanitizedText: `\x1b[90mHTTP/${data.status} | RTT: ${data.latencyMs}ms | Bytes: ${data.rawBytes || 0} | Cache: ${data.cacheHit ? 'HIT' : 'MISS'}\x1b[0m\n${data.sanitizedText}`,
          transportUsed: transport,
          scionPath,
        };
      }

      if (!res.ok && data.error) {
        return {
          status: res.status,
          statusText: 'Blocked / Upstream Error',
          url: normalized,
          contentType: 'text/plain',
          latencyMs: 5,
          headers: {},
          body: data.error,
          sanitizedText: `\x1b[1;31m[NETSTACK SECURITY / FETCH GUARD]\x1b[0m\nTarget: ${normalized}\nReason: ${data.error}`,
          transportUsed: transport,
          scionPath,
        };
      }
    } catch {
      // Offline / container sandbox unreachable fallback
    }

    const baseLatency = usePsiphon ? 72 : useCloudflare ? 11 : scionPath ? scionPath.latencyMs : 34;
    const generatedContent = `\x1b[1;33m[NETSTACK OFFLINE FALLBACK STREAM]\x1b[0m
Target URL: ${normalized}
Egress Transport: ${transport.toUpperCase()}
SCION Path: ${scionPath ? `${scionPath.isdAs} (Hops: ${scionPath.hops.length})` : 'Direct Internet'}
Note: Live upstream fetch timed out or external egress is restricted in the current sandbox; displaying sanitized session diagnostics for ${hostname}.`;

    return {
      status: 200,
      statusText: 'OK (Fallback)',
      url: normalized,
      contentType: 'text/plain',
      latencyMs: baseLatency,
      headers: {
        server: 'meshbrowser-netstack/2.0',
        'content-type': 'text/plain; charset=UTF-8',
      },
      body: generatedContent,
      sanitizedText: generatedContent,
      transportUsed: transport,
      scionPath,
    };
  }

  public sanitizeToTerminalText(raw: string): string {
    return raw
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();
  }

  private extractHostname(url: string): string {
    try {
      const match = url.match(/^(?:https?:\/\/)?([^\/:]+)/i);
      return match ? match[1] : 'unknown-host';
    } catch {
      return 'unknown-host';
    }
  }
}

export const netstackService = new NetstackService();
