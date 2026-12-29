/**
 * Adaptive Multi-Network Resilience, Happy Eyeballs Multipath Racing,
 * Hysteresis Ladder State Machine, Captive-Portal Probing, and DTN Bundle Store.
 */

import crypto from 'node:crypto';
import { meshEvents } from './events.js';

export type ConnectionKind =
  | 'wifi'
  | 'cellular'
  | 'ethernet'
  | 'bluetooth'
  | 'vpn'
  | 'none'
  | 'unknown';

export type EffectiveLinkType = '4g' | '3g' | '2g' | 'slow-2g' | 'unknown';

export type PowerGovernorMode = 'normal' | 'balanced' | 'eco' | 'critical';

export type LadderTransportId =
  | 'scion_multipath'
  | 'cloudflare_quic'
  | 'direct_https_doh'
  | 'ws_tls_443'
  | 'nostr_kind_20000'
  | 'local_mesh_udp_webrtc'
  | 'dtn_outbox_queue';

export interface NetworkStateReport {
  online: boolean;
  connectionType: ConnectionKind;
  effectiveType: EffectiveLinkType;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean;
  metered: boolean;
  captivePortalDetected: boolean;
  batteryPercent: number | null;
  charging: boolean | null;
  source: 'browser' | 'termux_bridge' | 'server_default';
  updatedAt: string;
}

export interface TransportHealthEntry {
  id: LadderTransportId;
  label: string;
  basePriority: number;
  status: 'healthy' | 'degraded' | 'blocked' | 'standby';
  ewmaRttMs: number;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  cooldownUntil: number;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export interface PowerGovernorState {
  mode: PowerGovernorMode;
  probeIntervalMs: number;
  multipathFanout: number;
  allowBackgroundProbes: boolean;
  reason: string;
}

export interface DtnBundle {
  id: string; // Content-addressed SHA-256 hex digest
  payload: string;
  contentType: string;
  channel: string;
  priority: 'critical' | 'normal' | 'bulk';
  hops: number;
  maxHops: number;
  createdAt: number;
  expiresAt: number;
  delivered: boolean;
}

export interface RaceCandidate<T> {
  label: string;
  run: (signal: AbortSignal) => Promise<T>;
}

export interface RaceOutcome<T> {
  winnerLabel: string;
  value: T;
  elapsedMs: number;
  abortedCandidates: string[];
  failedCandidates: Array<{ label: string; error: string }>;
}

const FAILURE_THRESHOLD = 2;
const RECOVERY_THRESHOLD = 2;
const COOLDOWN_MS = 20_000;
const EWMA_ALPHA = 0.35;
const MAX_DTN_BUNDLES = 200;

export function computePowerGovernor(state: {
  batteryPercent: number | null;
  charging: boolean | null;
  saveData: boolean;
  online: boolean;
}): PowerGovernorState {
  if (!state.online) {
    return {
      mode: 'eco',
      probeIntervalMs: 60_000,
      multipathFanout: 1,
      allowBackgroundProbes: false,
      reason: 'Offline — background internet probes paused to preserve battery.',
    };
  }
  if (state.batteryPercent !== null && !state.charging) {
    if (state.batteryPercent <= 10) {
      return {
        mode: 'critical',
        probeIntervalMs: 180_000,
        multipathFanout: 1,
        allowBackgroundProbes: false,
        reason: `Battery critical (${state.batteryPercent}%) — foreground-only mode.`,
      };
    }
    if (state.batteryPercent <= 20) {
      return {
        mode: 'eco',
        probeIntervalMs: 120_000,
        multipathFanout: 2,
        allowBackgroundProbes: true,
        reason: `Low battery (${state.batteryPercent}%) — throttling background probes.`,
      };
    }
  }
  if (state.saveData) {
    return {
      mode: 'balanced',
      probeIntervalMs: 60_000,
      multipathFanout: 2,
      allowBackgroundProbes: true,
      reason: 'Data Saver active — reduced probe cadence and fanout.',
    };
  }
  return {
    mode: 'normal',
    probeIntervalMs: 20_000,
    multipathFanout: 3,
    allowBackgroundProbes: true,
    reason: 'Healthy power and link budget — full multipath racing enabled.',
  };
}

/**
 * Happy Eyeballs multipath racer: starts candidate tasks concurrently,
 * resolves with the first verified success, and immediately aborts losers.
 */
export async function raceMultipath<T>(
  candidates: Array<RaceCandidate<T>>,
  options: { timeoutMs?: number; maxFanout?: number } = {}
): Promise<RaceOutcome<T>> {
  if (candidates.length === 0) {
    throw new Error('raceMultipath requires at least one candidate');
  }
  const fanout = Math.max(1, options.maxFanout ?? candidates.length);
  const active = candidates.slice(0, fanout);
  const timeoutMs = options.timeoutMs ?? 5000;
  const startedAt = Date.now();
  const controllers = active.map(() => new AbortController());
  const failedCandidates: Array<{ label: string; error: string }> = [];

  const timeoutHandle = setTimeout(() => {
    controllers.forEach((c) => c.abort());
  }, timeoutMs);

  try {
    const result = await new Promise<{ winnerIdx: number; value: T }>((resolve, reject) => {
      let remaining = active.length;
      let settled = false;

      active.forEach((candidate, idx) => {
        Promise.resolve()
          .then(() => candidate.run(controllers[idx].signal))
          .then((value) => {
            if (settled) return;
            settled = true;
            resolve({ winnerIdx: idx, value });
          })
          .catch((err) => {
            if (settled) return;
            failedCandidates.push({
              label: candidate.label,
              error: err instanceof Error ? err.message : String(err),
            });
            remaining -= 1;
            if (remaining === 0) {
              reject(new Error(`All ${active.length} multipath candidates failed`));
            }
          });
      });
    });

    const abortedCandidates: string[] = [];
    active.forEach((candidate, idx) => {
      if (idx !== result.winnerIdx) {
        controllers[idx].abort();
        abortedCandidates.push(candidate.label);
      }
    });

    return {
      winnerLabel: active[result.winnerIdx].label,
      value: result.value,
      elapsedMs: Date.now() - startedAt,
      abortedCandidates,
      failedCandidates,
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

export function computeBundleId(payload: string, channel: string, createdAt: number): string {
  return crypto
    .createHash('sha256')
    .update(`${channel}\0${createdAt}\0${payload}`)
    .digest('hex');
}

export class NetworkResilienceEngine {
  private networkState: NetworkStateReport = {
    online: true,
    connectionType: 'unknown',
    effectiveType: '4g',
    downlinkMbps: null,
    rttMs: 28,
    saveData: false,
    metered: false,
    captivePortalDetected: false,
    batteryPercent: null,
    charging: null,
    source: 'server_default',
    updatedAt: new Date().toISOString(),
  };

  private transports: Map<LadderTransportId, TransportHealthEntry>;
  private dtnBundles: Map<string, DtnBundle> = new Map();
  private lastTransitionAt = new Date().toISOString();

  constructor() {
    const initial: TransportHealthEntry[] = [
      { id: 'scion_multipath', label: 'SCION Multipath', basePriority: 1, status: 'healthy', ewmaRttMs: 18, consecutiveFailures: 0, consecutiveSuccesses: 1, cooldownUntil: 0, lastCheckedAt: null, lastError: null },
      { id: 'cloudflare_quic', label: 'Cloudflare QUIC Tunnel', basePriority: 2, status: 'healthy', ewmaRttMs: 22, consecutiveFailures: 0, consecutiveSuccesses: 1, cooldownUntil: 0, lastCheckedAt: null, lastError: null },
      { id: 'direct_https_doh', label: 'Direct HTTPS + DoH', basePriority: 3, status: 'healthy', ewmaRttMs: 36, consecutiveFailures: 0, consecutiveSuccesses: 1, cooldownUntil: 0, lastCheckedAt: null, lastError: null },
      { id: 'ws_tls_443', label: 'WebSocket over TLS (443)', basePriority: 4, status: 'standby', ewmaRttMs: 48, consecutiveFailures: 0, consecutiveSuccesses: 0, cooldownUntil: 0, lastCheckedAt: null, lastError: null },
      { id: 'nostr_kind_20000', label: 'Nostr Kind 20000 Relay', basePriority: 5, status: 'healthy', ewmaRttMs: 68, consecutiveFailures: 0, consecutiveSuccesses: 1, cooldownUntil: 0, lastCheckedAt: null, lastError: null },
      { id: 'local_mesh_udp_webrtc', label: 'Local Mesh UDP / WebRTC', basePriority: 6, status: 'standby', ewmaRttMs: 9, consecutiveFailures: 0, consecutiveSuccesses: 0, cooldownUntil: 0, lastCheckedAt: null, lastError: null },
      { id: 'dtn_outbox_queue', label: 'DTN Store-and-Forward', basePriority: 7, status: 'healthy', ewmaRttMs: 0, consecutiveFailures: 0, consecutiveSuccesses: 1, cooldownUntil: 0, lastCheckedAt: null, lastError: null },
    ];
    this.transports = new Map(initial.map((t) => [t.id, t]));
  }

  public updateNetworkState(patch: Partial<NetworkStateReport>): NetworkStateReport {
    const prevOnline = this.networkState.online;
    const prevType = this.networkState.connectionType;
    this.networkState = {
      ...this.networkState,
      ...patch,
      updatedAt: new Date().toISOString(),
    };

    if (prevOnline !== this.networkState.online || prevType !== this.networkState.connectionType) {
      this.lastTransitionAt = this.networkState.updatedAt;
      meshEvents.publish('network_transition', {
        online: this.networkState.online,
        connectionType: this.networkState.connectionType,
        effectiveType: this.networkState.effectiveType,
        saveData: this.networkState.saveData,
      });
    }
    return this.networkState;
  }

  public recordOutcome(
    id: LadderTransportId,
    success: boolean,
    rttMs?: number,
    errorMsg?: string,
    nowMs = Date.now()
  ): TransportHealthEntry | undefined {
    const entry = this.transports.get(id);
    if (!entry) return undefined;

    entry.lastCheckedAt = new Date(nowMs).toISOString();

    if (typeof rttMs === 'number' && Number.isFinite(rttMs) && rttMs >= 0) {
      entry.ewmaRttMs =
        entry.ewmaRttMs > 0
          ? Math.round(EWMA_ALPHA * rttMs + (1 - EWMA_ALPHA) * entry.ewmaRttMs)
          : Math.round(rttMs);
    }

    if (success) {
      entry.consecutiveFailures = 0;
      entry.consecutiveSuccesses += 1;
      entry.lastError = null;
      // Hysteresis: require RECOVERY_THRESHOLD consecutive successes and expired cooldown
      if (
        (entry.status === 'degraded' || entry.status === 'blocked') &&
        entry.consecutiveSuccesses >= RECOVERY_THRESHOLD &&
        nowMs >= entry.cooldownUntil
      ) {
        entry.status = 'healthy';
        this.lastTransitionAt = entry.lastCheckedAt;
      } else if (entry.status === 'standby') {
        entry.status = 'healthy';
      }
    } else {
      entry.consecutiveSuccesses = 0;
      entry.consecutiveFailures += 1;
      entry.lastError = errorMsg || 'probe_failed';
      // Hysteresis: require FAILURE_THRESHOLD consecutive failures before demoting
      if (entry.consecutiveFailures >= FAILURE_THRESHOLD) {
        entry.status = entry.consecutiveFailures >= FAILURE_THRESHOLD + 2 ? 'blocked' : 'degraded';
        entry.cooldownUntil = nowMs + COOLDOWN_MS;
        this.lastTransitionAt = entry.lastCheckedAt;
      }
    }

    return { ...entry };
  }

  public getRankedLadder(nowMs = Date.now()): TransportHealthEntry[] {
    const entries = Array.from(this.transports.values()).map((t) => ({ ...t }));
    const { online, captivePortalDetected, saveData, effectiveType } = this.networkState;
    const isSlow = saveData || effectiveType === '2g' || effectiveType === 'slow-2g';

    const scoreEntry = (t: TransportHealthEntry): number => {
      if (t.id === 'dtn_outbox_queue') {
        return online ? -1000 : 1000;
      }
      if (!online) {
        return t.id === 'local_mesh_udp_webrtc' ? 900 : -500;
      }

      let score = 100 - t.basePriority * 8;
      if (t.status === 'healthy') score += 40;
      if (t.status === 'standby') score += 10;
      if (t.status === 'degraded') score -= 35;
      if (t.status === 'blocked') score -= 90;
      if (nowMs < t.cooldownUntil) score -= 25;

      // Captive portal / censorship evasion favors TLS 443 WebSocket & DoH
      if (captivePortalDetected) {
        if (t.id === 'ws_tls_443') score += 95;
        if (t.id === 'direct_https_doh') score += 40;
        if (t.id === 'scion_multipath' || t.id === 'cloudflare_quic') score -= 45;
      }

      // On constrained / Save-Data mobile links, prefer low-overhead relays & TLS 443
      if (isSlow) {
        if (t.id === 'nostr_kind_20000' || t.id === 'ws_tls_443') score += 20;
        if (t.id === 'scion_multipath') score -= 10;
      }

      // Mild RTT tie-breaker
      score -= Math.min(30, t.ewmaRttMs / 10);
      return score;
    };

    return entries.sort((a, b) => scoreEntry(b) - scoreEntry(a));
  }

  public getSnapshot() {
    const governor = computePowerGovernor({
      batteryPercent: this.networkState.batteryPercent,
      charging: this.networkState.charging,
      saveData: this.networkState.saveData,
      online: this.networkState.online,
    });
    const ladder = this.getRankedLadder();
    const dtnStats = this.getDtnStats();

    return {
      networkState: this.networkState,
      governor,
      ladder,
      recommendedTransport: ladder[0]?.id || 'dtn_outbox_queue',
      lastTransitionAt: this.lastTransitionAt,
      dtn: dtnStats,
    };
  }

  public async runLiveProbe(): Promise<{
    probedAt: string;
    captivePortalSuspected: boolean;
    raceResult: RaceOutcome<{ endpoint: string; status: number }> | null;
    snapshot: ReturnType<NetworkResilienceEngine['getSnapshot']>;
  }> {
    const probedAt = new Date().toISOString();
    let captivePortalSuspected = false;
    let raceResult: RaceOutcome<{ endpoint: string; status: number }> | null = null;

    const endpoints = [
      { id: 'direct_https_doh' as LadderTransportId, label: 'cloudflare-dns-doh', url: 'https://cloudflare-dns.com/dns-query?name=example.com&type=A', headers: { Accept: 'application/dns-json' } },
      { id: 'ws_tls_443' as LadderTransportId, label: 'google-generate-204', url: 'https://connectivitycheck.gstatic.com/generate_204', headers: {} },
      { id: 'nostr_kind_20000' as LadderTransportId, label: 'nostr-relay-http', url: 'https://relay.damus.io/', headers: { Accept: 'text/plain' } },
    ];

    const governor = computePowerGovernor({
      batteryPercent: this.networkState.batteryPercent,
      charging: this.networkState.charging,
      saveData: this.networkState.saveData,
      online: this.networkState.online,
    });

    try {
      raceResult = await raceMultipath(
        endpoints.map((ep) => ({
          label: ep.label,
          run: async (signal: AbortSignal) => {
            const t0 = Date.now();
            const res = await fetch(ep.url, { method: 'GET', headers: ep.headers, signal, redirect: 'manual' });
            const rtt = Date.now() - t0;
            // Captive portals typically hijack 204 checks with 301/302/200 HTML
            if (ep.label === 'google-generate-204' && res.status >= 300 && res.status < 400) {
              captivePortalSuspected = true;
            }
            const ok = res.status >= 200 && res.status < 500;
            this.recordOutcome(ep.id, ok, rtt, ok ? undefined : `HTTP ${res.status}`);
            if (!ok) throw new Error(`HTTP ${res.status}`);
            return { endpoint: ep.label, status: res.status };
          },
        })),
        { timeoutMs: 3500, maxFanout: governor.multipathFanout }
      );
      this.recordOutcome('cloudflare_quic', true, raceResult.elapsedMs);
      this.networkState.captivePortalDetected = captivePortalSuspected;
      this.networkState.rttMs = raceResult.elapsedMs;
      this.networkState.updatedAt = probedAt;
    } catch {
      this.recordOutcome('direct_https_doh', false, undefined, 'all_probes_failed');
      this.recordOutcome('ws_tls_443', false, undefined, 'all_probes_failed');
    }

    meshEvents.publish('network_probed', {
      probedAt,
      winner: raceResult?.winnerLabel || null,
      elapsedMs: raceResult?.elapsedMs ?? null,
      captivePortalSuspected,
    });

    return {
      probedAt,
      captivePortalSuspected,
      raceResult,
      snapshot: this.getSnapshot(),
    };
  }

  // DTN Store-and-Forward Bundle Store
  public addDtnBundle(input: {
    id?: string;
    payload: string;
    contentType?: string;
    channel?: string;
    priority?: 'critical' | 'normal' | 'bulk';
    ttlSeconds?: number;
    hops?: number;
    maxHops?: number;
    createdAt?: number;
  }): { bundle: DtnBundle; deduplicated: boolean } {
    this.pruneExpiredBundles();
    const createdAt = input.createdAt ?? Date.now();
    const channel = String(input.channel || 'general').slice(0, 64);
    const payload = String(input.payload || '').slice(0, 16_000);
    const id = input.id && /^[a-f0-9]{64}$/i.test(input.id)
      ? input.id.toLowerCase()
      : computeBundleId(payload, channel, createdAt);

    const existing = this.dtnBundles.get(id);
    if (existing) {
      return { bundle: existing, deduplicated: true };
    }

    const hops = Math.max(0, Math.floor(input.hops ?? 0));
    const maxHops = Math.max(1, Math.min(16, Math.floor(input.maxHops ?? 6)));
    if (hops >= maxHops) {
      throw new Error('DTN bundle exceeded maximum hop count');
    }

    const ttlMs = Math.max(60, Math.min(7 * 86_400, Number(input.ttlSeconds) || 3600)) * 1000;
    const bundle: DtnBundle = {
      id,
      payload,
      contentType: String(input.contentType || 'text/plain').slice(0, 64),
      channel,
      priority: input.priority === 'critical' || input.priority === 'bulk' ? input.priority : 'normal',
      hops,
      maxHops,
      createdAt,
      expiresAt: createdAt + ttlMs,
      delivered: false,
    };

    // Enforce bounded capacity (drop oldest bulk bundle first)
    if (this.dtnBundles.size >= MAX_DTN_BUNDLES) {
      const sorted = Array.from(this.dtnBundles.values()).sort((a, b) => a.createdAt - b.createdAt);
      const drop = sorted.find((b) => b.priority === 'bulk') || sorted[0];
      if (drop) this.dtnBundles.delete(drop.id);
    }

    this.dtnBundles.set(id, bundle);
    return { bundle, deduplicated: false };
  }

  public pruneExpiredBundles(nowMs = Date.now()): number {
    let removed = 0;
    for (const [id, bundle] of this.dtnBundles.entries()) {
      if (nowMs >= bundle.expiresAt || bundle.hops >= bundle.maxHops) {
        this.dtnBundles.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  public listDtnBundles(limit = 50): DtnBundle[] {
    this.pruneExpiredBundles();
    const priorityRank = { critical: 0, normal: 1, bulk: 2 };
    return Array.from(this.dtnBundles.values())
      .sort((a, b) => {
        const pDiff = priorityRank[a.priority] - priorityRank[b.priority];
        if (pDiff !== 0) return pDiff;
        return b.createdAt - a.createdAt;
      })
      .slice(0, Math.max(1, Math.min(200, limit)));
  }

  public getDtnStats() {
    this.pruneExpiredBundles();
    const items = Array.from(this.dtnBundles.values());
    return {
      totalBundles: items.length,
      pendingBundles: items.filter((b) => !b.delivered).length,
      criticalBundles: items.filter((b) => b.priority === 'critical').length,
      maxCapacity: MAX_DTN_BUNDLES,
    };
  }
}

export const networkResilience = new NetworkResilienceEngine();
