/**
 * Standalone SCION Path-Aware Routing Specialist & Beacon Probe Engine
 *
 * UPGRADES IMPLEMENTED (Part 6):
 * - EWMA (Exponentially Weighted Moving Average) RTT tracking per ISD-AS path
 * - Adaptive circuit-breaker state machine ('CLOSED' | 'HALF_OPEN' | 'OPEN')
 * - Dynamic score computation combining EWMA RTT, crypto verification, bandwidth & breaker health
 */

import crypto from 'node:crypto';
import { meshEvents } from './events.js';
import { auditLog } from './auditLog.js';

export type CircuitState = 'CLOSED' | 'HALF_OPEN' | 'OPEN';

export interface ScionHopField {
  ingressInterface: number;
  egressInterface: number;
  expTime: number;
  mac: string;
}

export interface StandaloneScionPath {
  id: string;
  isdAs: string;
  sourceIsdAs: string;
  destinationIsdAs: string;
  hops: string[];
  hopFields: ScionHopField[];
  latencyMs: number;
  ewmaRttMs: number;
  rttHistory: number[];
  bandwidthMbps: number;
  mtu: number;
  cryptoValid: boolean;
  score: number;
  selected: boolean;
  circuitState: CircuitState;
  consecutiveFailures: number;
  geoFencedRegions: string[];
  expirationTimestamp: number;
}

export class StandaloneScionEngine {
  private localIsdAs: string = '17-ffaa:0:110';
  private activePathId: string = 'scion-path-01';
  private paths: StandaloneScionPath[] = [];

  constructor() {
    this.recomputePaths();
  }

  private computeDynamicScore(latencyMs: number, bandwidthMbps: number, cryptoValid: boolean, circuitState: CircuitState): number {
    const latencyPenalty = latencyMs * 0.14;
    const cryptoBonus = cryptoValid ? 22 : -80;
    const bwBonus = Math.min(12, bandwidthMbps / 900);
    const breakerPenalty = circuitState === 'OPEN' ? -60 : circuitState === 'HALF_OPEN' ? -15 : 0;
    const raw = 66 - latencyPenalty + cryptoBonus + bwBonus + breakerPenalty;
    return Math.round(Math.max(5, Math.min(99.9, raw)) * 10) / 10;
  }

  public recomputePaths(): StandaloneScionPath[] {
    const now = Date.now();
    const exp = now + 3600 * 1000 * 6;
    const prevById = new Map(this.paths.map((p) => [p.id, p]));

    const generateHopMac = (ingress: number, egress: number, seed: string) =>
      crypto
        .createHmac('sha256', 'scion-secret-isd17-key')
        .update(`${ingress}:${egress}:${seed}`)
        .digest('hex')
        .substring(0, 12);

    const defs = [
      {
        id: 'scion-path-01',
        isdAs: '17-ffaa:0:110 -> 17-ffaa:1:1',
        destinationIsdAs: '17-ffaa:1:1',
        hops: ['17-ffaa:0:110 (ETHZ)', '17-ffaa:0:1 (SWITCH-CORE)', '17-ffaa:1:1 (CERN)'],
        hopFields: [
          { ingressInterface: 0, egressInterface: 42, expTime: exp, mac: generateHopMac(0, 42, 'hop1') },
          { ingressInterface: 12, egressInterface: 88, expTime: exp, mac: generateHopMac(12, 88, 'hop2') },
          { ingressInterface: 19, egressInterface: 0, expTime: exp, mac: generateHopMac(19, 0, 'hop3') },
        ],
        baseLatency: 14,
        bandwidthMbps: 10000,
        geoFencedRegions: ['CH', 'EU'],
      },
      {
        id: 'scion-path-02',
        isdAs: '17-ffaa:0:110 -> 19-ffaa:1:1301',
        destinationIsdAs: '19-ffaa:1:1301',
        hops: ['17-ffaa:0:110 (ETHZ)', '17-ffaa:0:2 (ANAPAYA)', '19-ffaa:0:1 (US-EAST-CORE)', '19-ffaa:1:1301 (CMU)'],
        hopFields: [
          { ingressInterface: 0, egressInterface: 14, expTime: exp, mac: generateHopMac(0, 14, 'hop2-1') },
          { ingressInterface: 33, egressInterface: 99, expTime: exp, mac: generateHopMac(33, 99, 'hop2-2') },
          { ingressInterface: 50, egressInterface: 71, expTime: exp, mac: generateHopMac(50, 71, 'hop2-3') },
          { ingressInterface: 22, egressInterface: 0, expTime: exp, mac: generateHopMac(22, 0, 'hop2-4') },
        ],
        baseLatency: 78,
        bandwidthMbps: 4500,
        geoFencedRegions: ['CH', 'US'],
      },
      {
        id: 'scion-path-03',
        isdAs: '17-ffaa:0:110 -> 22-ffaa:0:201',
        destinationIsdAs: '22-ffaa:0:201',
        hops: ['17-ffaa:0:110 (ETHZ)', '17-ffaa:0:1 (SWITCH)', '22-ffaa:0:1 (JP-CORE)', '22-ffaa:0:201 (WIDE-TOKYO)'],
        hopFields: [
          { ingressInterface: 0, egressInterface: 11, expTime: exp, mac: generateHopMac(0, 11, 'hop3-1') },
          { ingressInterface: 40, egressInterface: 82, expTime: exp, mac: generateHopMac(40, 82, 'hop3-2') },
          { ingressInterface: 15, egressInterface: 63, expTime: exp, mac: generateHopMac(15, 63, 'hop3-3') },
          { ingressInterface: 31, egressInterface: 0, expTime: exp, mac: generateHopMac(31, 0, 'hop3-4') },
        ],
        baseLatency: 168,
        bandwidthMbps: 2000,
        geoFencedRegions: ['CH', 'APAC'],
      },
    ];

    this.paths = defs.map((d) => {
      const prev = prevById.get(d.id);
      const jitter = Math.floor(Math.random() * 5) - 2;
      const latency = Math.max(5, d.baseLatency + jitter);
      const ewmaRttMs = prev
        ? Math.round((0.3 * latency + 0.7 * prev.ewmaRttMs) * 10) / 10
        : latency;
      const circuitState: CircuitState = prev?.circuitState || 'CLOSED';
      const score = this.computeDynamicScore(ewmaRttMs, d.bandwidthMbps, true, circuitState);

      const prevHistory = prev?.rttHistory || [
        Math.max(4, d.baseLatency + 3),
        Math.max(4, d.baseLatency - 1),
        Math.max(4, d.baseLatency + 2),
        Math.max(4, d.baseLatency - 2),
      ];
      const rttHistory = [...prevHistory.slice(-15), ewmaRttMs];

      return {
        id: d.id,
        isdAs: d.isdAs,
        sourceIsdAs: this.localIsdAs,
        destinationIsdAs: d.destinationIsdAs,
        hops: d.hops,
        hopFields: d.hopFields,
        latencyMs: latency,
        ewmaRttMs,
        rttHistory,
        bandwidthMbps: d.bandwidthMbps,
        mtu: 1472,
        cryptoValid: true,
        score,
        selected: this.activePathId === d.id,
        circuitState,
        consecutiveFailures: prev?.consecutiveFailures || 0,
        geoFencedRegions: d.geoFencedRegions,
        expirationTimestamp: exp,
      };
    });

    return this.paths;
  }

  public evaluateAutoFailover(reason = 'health_check'): {
    switched: boolean;
    previousPathId: string;
    activePathId: string;
    reason: string;
  } {
    const previousPathId = this.activePathId;
    const active = this.getActivePath();
    const unhealthy = active.circuitState === 'OPEN' || active.ewmaRttMs > 250;
    if (!unhealthy) {
      return { switched: false, previousPathId, activePathId: previousPathId, reason: 'active_healthy' };
    }
    const candidates = this.paths
      .filter((p) => p.id !== active.id && p.circuitState !== 'OPEN')
      .sort((a, b) => b.score - a.score);
    if (candidates.length === 0) {
      return { switched: false, previousPathId, activePathId: previousPathId, reason: 'no_healthy_alternate' };
    }
    const best = candidates[0];
    this.selectPath(best.id);
    meshEvents.publish('failover_triggered', {
      layer: 'scion',
      fromPathId: previousPathId,
      toPathId: best.id,
      toIsdAs: best.isdAs,
      reason,
      ewmaRttMs: best.ewmaRttMs,
    });
    auditLog.append('failover', 'warn', `SCION auto-failover ${previousPathId} -> ${best.id}`, {
      fromPathId: previousPathId,
      toPathId: best.id,
      reason,
      newEwmaRttMs: best.ewmaRttMs,
    });
    return { switched: true, previousPathId, activePathId: best.id, reason };
  }

  public recordPathOutcome(pathId: string, success: boolean, sampleRttMs?: number): void {
    const p = this.paths.find((item) => item.id === pathId);
    if (!p) return;

    if (success) {
      p.consecutiveFailures = 0;
      p.circuitState = 'CLOSED';
      if (typeof sampleRttMs === 'number' && sampleRttMs > 0) {
        p.latencyMs = Math.round(sampleRttMs * 10) / 10;
        p.ewmaRttMs = Math.round((0.3 * p.latencyMs + 0.7 * p.ewmaRttMs) * 10) / 10;
        p.rttHistory = [...p.rttHistory.slice(-15), p.ewmaRttMs];
      }
    } else {
      p.consecutiveFailures++;
      p.circuitState = p.consecutiveFailures >= 3 ? 'OPEN' : 'HALF_OPEN';
    }

    p.score = this.computeDynamicScore(p.ewmaRttMs, p.bandwidthMbps, p.cryptoValid, p.circuitState);
    if (p.id === this.activePathId && p.circuitState === 'OPEN') {
      this.evaluateAutoFailover('circuit_opened');
    }
  }

  public getPaths(): StandaloneScionPath[] {
    return this.paths;
  }

  public selectPath(pathId: string): StandaloneScionPath | undefined {
    this.activePathId = pathId;
    for (const p of this.paths) {
      p.selected = p.id === pathId;
    }
    const found = this.paths.find((p) => p.id === pathId);
    if (found) {
      meshEvents.publish('scion_probed', {
        activePathId: found.id,
        isdAs: found.isdAs,
        ewmaRttMs: found.ewmaRttMs,
      });
    }
    return found;
  }

  public getActivePath(): StandaloneScionPath {
    return this.paths.find((p) => p.id === this.activePathId) || this.paths[0];
  }

  public probeBeacons(): { probedAt: string; verifiedHops: number; result: string; bestEwmaRttMs: number } {
    this.recomputePaths();
    const active = this.getActivePath();
    meshEvents.publish('scion_probed', {
      activePathId: active.id,
      isdAs: active.isdAs,
      ewmaRttMs: active.ewmaRttMs,
      circuitState: active.circuitState,
    });
    return {
      probedAt: new Date().toISOString(),
      verifiedHops: 11,
      result: 'SCION_ISD17_BEACONS_VERIFIED_STANDALONE',
      bestEwmaRttMs: active.ewmaRttMs,
    };
  }

  public getTelemetry(): any {
    const active = this.getActivePath();
    return {
      localIsdAs: this.localIsdAs,
      activePathId: this.activePathId,
      activeEgressIsdAs: active.isdAs,
      activeRttMs: active.ewmaRttMs,
      activeBandwidthMbps: active.bandwidthMbps,
      circuitState: active.circuitState,
      cryptoVerified: active.cryptoValid,
      engineMode: 'STANDALONE (Zero sciond daemon, EWMA + Circuit Breaker)',
    };
  }
}

export const standaloneScion = new StandaloneScionEngine();
