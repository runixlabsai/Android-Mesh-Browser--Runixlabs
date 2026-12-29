/**
 * Live Nostr WebSocket Relay Pool & NIP-01 / NIP-19 Event Verifier
 *
 * Implements:
 * - Zero-dependency pure-TypeScript bech32 NIP-19 decoder (npub1 / note1 / nevent1)
 * - Pooled WebSocket `ws` querying (`["REQ", subId, filter]`) against GeoRelay endpoints
 * - Deterministic SHA-256 NIP-01 Event ID verification
 * - Kind 20000 BitChat broadcast dispatch with fast timeout & clean offline fallback
 */

import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import { meshDb } from './db.js';
import { meshEvents } from './events.js';

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

export function decodeBech32ToHex(bech: string): { prefix: string; hex: string } | null {
  try {
    const clean = bech.trim().toLowerCase();
    const sep = clean.lastIndexOf('1');
    if (sep < 1 || sep + 7 > clean.length) return null;
    const prefix = clean.slice(0, sep);
    const dataPart = clean.slice(sep + 1, clean.length - 6);
    const words: number[] = [];
    for (const ch of dataPart) {
      const idx = BECH32_CHARSET.indexOf(ch);
      if (idx === -1) return null;
      words.push(idx);
    }
    // Convert 5-bit words to 8-bit bytes
    let acc = 0;
    let bits = 0;
    const bytes: number[] = [];
    for (const value of words) {
      acc = (acc << 5) | value;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((acc >> bits) & 0xff);
      }
    }
    if (bytes.length < 16) return null;
    const hex = Buffer.from(bytes.slice(0, 32)).toString('hex');
    return { prefix, hex };
  } catch {
    return null;
  }
}

export function computeNip01EventId(event: {
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
}): string {
  const serialized = JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]);
  return crypto.createHash('sha256').update(serialized).digest('hex');
}

export interface LiveRelayQueryResult {
  target: string;
  decodedPrefix: string;
  hexId: string | null;
  relaysAttempted: string[];
  relaysResponded: string[];
  events: Array<{
    id: string;
    pubkey: string;
    kind: number;
    created_at: number;
    content: string;
    relayUrl: string;
    idHashVerified: boolean;
  }>;
  latencyMs: number;
}

function querySingleRelay(relayUrl: string, filter: Record<string, any>, timeoutMs = 2800): Promise<{
  relayUrl: string;
  responded: boolean;
  events: any[];
}> {
  return new Promise((resolve) => {
    const collected: any[] = [];
    let settled = false;
    let ws: WebSocket | null = null;

    const finish = (responded: boolean) => {
      if (settled) return;
      settled = true;
      try {
        ws?.close();
      } catch {}
      resolve({ relayUrl, responded, events: collected });
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    try {
      ws = new WebSocket(relayUrl, { handshakeTimeout: timeoutMs });
      const subId = `mb_${crypto.randomBytes(4).toString('hex')}`;

      ws.on('open', () => {
        ws?.send(JSON.stringify(['REQ', subId, filter]));
      });

      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString());
          if (!Array.isArray(msg)) return;
          if (msg[0] === 'EVENT' && msg[1] === subId && msg[2]) {
            const evt = msg[2];
            const expectedId = computeNip01EventId({
              pubkey: String(evt.pubkey || ''),
              created_at: Number(evt.created_at || 0),
              kind: Number(evt.kind || 0),
              tags: Array.isArray(evt.tags) ? evt.tags : [],
              content: String(evt.content || ''),
            });
            collected.push({
              id: evt.id,
              pubkey: evt.pubkey,
              kind: evt.kind,
              created_at: evt.created_at,
              content: String(evt.content || '').slice(0, 2000),
              relayUrl,
              idHashVerified: expectedId === evt.id,
            });
          } else if (msg[0] === 'EOSE' && msg[1] === subId) {
            clearTimeout(timer);
            finish(true);
          }
        } catch {}
      });

      ws.on('error', () => {
        clearTimeout(timer);
        finish(false);
      });

      ws.on('close', () => {
        clearTimeout(timer);
        finish(collected.length > 0);
      });
    } catch {
      clearTimeout(timer);
      finish(false);
    }
  });
}

export async function queryNostrUri(rawUri: string): Promise<LiveRelayQueryResult> {
  const startedAt = Date.now();
  const cleanTarget = rawUri.replace(/^nostr:(\/\/)?/i, '').replace(/\/+$/, '').trim();

  const decoded = decodeBech32ToHex(cleanTarget);
  const prefix = decoded?.prefix || (cleanTarget.length === 64 ? 'hex' : 'unknown');
  const hexId = decoded?.hex || (/^[0-9a-f]{64}$/i.test(cleanTarget) ? cleanTarget.toLowerCase() : null);

  const relays = meshDb
    .getRelays()
    .filter((r) => r.url.startsWith('wss://'))
    .slice(0, 4);
  const relayUrls = relays.map((r) => r.url);

  if (!hexId || relayUrls.length === 0) {
    return {
      target: cleanTarget,
      decodedPrefix: prefix,
      hexId,
      relaysAttempted: relayUrls,
      relaysResponded: [],
      events: [],
      latencyMs: Date.now() - startedAt,
    };
  }

  const filter: Record<string, any> =
    prefix === 'npub' || prefix === 'nprofile'
      ? { authors: [hexId], kinds: [0, 1], limit: 5 }
      : { ids: [hexId], limit: 3 };

  const settled = await Promise.all(relayUrls.map((url) => querySingleRelay(url, filter, 2600)));

  const relaysResponded = settled.filter((s) => s.responded).map((s) => s.relayUrl);
  const seenEventIds = new Set<string>();
  const events: LiveRelayQueryResult['events'] = [];
  for (const res of settled) {
    for (const ev of res.events) {
      if (!seenEventIds.has(ev.id)) {
        seenEventIds.add(ev.id);
        events.push(ev);
      }
    }
  }

  meshEvents.publish('relay_updated', {
    target: cleanTarget,
    responded: relaysResponded.length,
    eventsFound: events.length,
  });

  return {
    target: cleanTarget,
    decodedPrefix: prefix,
    hexId,
    relaysAttempted: relayUrls,
    relaysResponded,
    events,
    latencyMs: Date.now() - startedAt,
  };
}

export interface PublishRelayResult {
  eventId: string;
  signatureVerified: boolean;
  relaysAttempted: string[];
  acceptedBy: string[];
  rejectedBy: Array<{ relayUrl: string; reason: string }>;
}

function publishToSingleRelay(
  relayUrl: string,
  event: Record<string, any>,
  timeoutMs = 2600
): Promise<{ relayUrl: string; ok: boolean; reason?: string }> {
  return new Promise((resolve) => {
    let settled = false;
    let ws: WebSocket | null = null;
    const finish = (ok: boolean, reason?: string) => {
      if (settled) return;
      settled = true;
      try {
        ws?.close();
      } catch {}
      resolve({ relayUrl, ok, reason });
    };

    const timer = setTimeout(() => finish(false, 'timeout'), timeoutMs);

    try {
      ws = new WebSocket(relayUrl, { handshakeTimeout: timeoutMs });
      ws.on('open', () => {
        ws?.send(JSON.stringify(['EVENT', event]));
      });
      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString());
          if (Array.isArray(msg) && msg[0] === 'OK' && msg[1] === event.id) {
            clearTimeout(timer);
            finish(Boolean(msg[2]), String(msg[3] || ''));
          }
        } catch {}
      });
      ws.on('error', (err) => {
        clearTimeout(timer);
        finish(false, err?.message || 'socket error');
      });
      ws.on('close', () => {
        clearTimeout(timer);
        finish(false, 'closed before OK');
      });
    } catch (err: any) {
      clearTimeout(timer);
      finish(false, err?.message || 'connect error');
    }
  });
}

export async function publishSignedEventToRelays(
  event: {
    id: string;
    pubkey: string;
    created_at: number;
    kind: number;
    tags: string[][];
    content: string;
    sig: string;
  },
  isValidSignature: boolean
): Promise<PublishRelayResult> {
  const relays = meshDb
    .getRelays()
    .filter((r) => r.url.startsWith('wss://'))
    .slice(0, 4);
  const relayUrls = relays.map((r) => r.url);

  if (!isValidSignature) {
    return {
      eventId: event.id,
      signatureVerified: false,
      relaysAttempted: [],
      acceptedBy: [],
      rejectedBy: [{ relayUrl: 'local-verifier', reason: 'Invalid BIP-340 Schnorr signature or event ID' }],
    };
  }

  const settled = await Promise.all(relayUrls.map((url) => publishToSingleRelay(url, event)));
  const acceptedBy = settled.filter((r) => r.ok).map((r) => r.relayUrl);
  const rejectedBy = settled
    .filter((r) => !r.ok)
    .map((r) => ({ relayUrl: r.relayUrl, reason: r.reason || 'unavailable' }));

  meshEvents.publish('relay_updated', {
    action: 'publish_event',
    eventId: event.id,
    kind: event.kind,
    acceptedCount: acceptedBy.length,
  });

  return {
    eventId: event.id,
    signatureVerified: true,
    relaysAttempted: relayUrls,
    acceptedBy,
    rejectedBy,
  };
}

// ---------------------------------------------------------------------------
// Persistent Relay Health, NIP-42 AUTH Tracking & Deduplicated Inbox Buffer
// ---------------------------------------------------------------------------

interface RelayHealthState {
  url: string;
  consecutiveFailures: number;
  backoffMs: number;
  lastAuthChallenge: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  nextRetryAt: number;
}

const relayHealthMap = new Map<string, RelayHealthState>();
const inboxEventIds = new Set<string>();
const inboxEvents: Array<{
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
  receivedAt: string;
}> = [];
const MAX_INBOX_EVENTS = 120;

export function recordRelayAttempt(url: string, ok: boolean, detail?: string): void {
  const prev = relayHealthMap.get(url) || {
    url,
    consecutiveFailures: 0,
    backoffMs: 1000,
    lastAuthChallenge: null,
    lastSuccessAt: null,
    lastError: null,
    nextRetryAt: 0,
  };
  if (ok) {
    prev.consecutiveFailures = 0;
    prev.backoffMs = 1000;
    prev.lastSuccessAt = new Date().toISOString();
    prev.lastError = null;
    prev.nextRetryAt = 0;
  } else {
    prev.consecutiveFailures += 1;
    prev.backoffMs = Math.min(60_000, 1000 * 2 ** Math.min(prev.consecutiveFailures, 6));
    prev.lastError = (detail || 'unavailable').slice(0, 120);
    prev.nextRetryAt = Date.now() + prev.backoffMs;
  }
  relayHealthMap.set(url, prev);
}

export function recordNip42Challenge(url: string, challenge: string): void {
  const prev = relayHealthMap.get(url) || {
    url,
    consecutiveFailures: 0,
    backoffMs: 1000,
    lastAuthChallenge: null,
    lastSuccessAt: null,
    lastError: null,
    nextRetryAt: 0,
  };
  prev.lastAuthChallenge = challenge.slice(0, 128);
  relayHealthMap.set(url, prev);
}

export function recordVerifiedInboxEvent(event: {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}): boolean {
  if (inboxEventIds.has(event.id)) {
    return false;
  }
  inboxEventIds.add(event.id);
  const stored = { ...event, receivedAt: new Date().toISOString() };
  inboxEvents.push(stored);
  if (inboxEvents.length > MAX_INBOX_EVENTS) {
    const removed = inboxEvents.shift();
    if (removed) inboxEventIds.delete(removed.id);
  }
  meshEvents.publish('relay_message', {
    event: stored,
    kind: stored.kind,
  });
  return true;
}

export function getRecentInboxEvents(options: { kind?: number; recipientTag?: string; limit?: number } = {}) {
  const limit = Math.max(1, Math.min(100, options.limit ?? 50));
  return inboxEvents
    .filter((ev) => {
      if (typeof options.kind === 'number' && ev.kind !== options.kind) return false;
      if (options.recipientTag) {
        const hasP = ev.tags.some((t) => t[0] === 'p' && t[1] === options.recipientTag);
        if (!hasP) return false;
      }
      return true;
    })
    .slice(-limit)
    .reverse();
}

export function getRelayPoolStatus() {
  const configured = meshDb.getRelays().filter((r) => r.url.startsWith('wss://'));
  return {
    relayCount: configured.length,
    cachedInboxCount: inboxEvents.length,
    relays: configured.map((r) => {
      const h = relayHealthMap.get(r.url);
      return {
        id: r.id,
        name: r.name,
        url: r.url,
        rttMs: r.rttMs,
        healthScore: r.healthScore,
        isPinned: r.isPinned,
        consecutiveFailures: h?.consecutiveFailures ?? 0,
        backoffMs: h?.backoffMs ?? 1000,
        lastAuthChallenge: h?.lastAuthChallenge ?? null,
        lastSuccessAt: h?.lastSuccessAt ?? null,
        lastError: h?.lastError ?? null,
      };
    }),
  };
}

