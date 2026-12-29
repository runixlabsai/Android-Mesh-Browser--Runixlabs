/**
 * Tamper-Evident Hash-Chained Security Audit Log
 * Every entry commits to the previous entry's SHA-256 digest so any mutation
 * or deletion in the chain is immediately detectable via verifyAuditChain().
 */

import crypto from 'node:crypto';

export type AuditSeverity = 'info' | 'warn' | 'critical';

export interface AuditEntry {
  index: number;
  timestamp: string;
  category:
    | 'key_rotation'
    | 'replay_rejected'
    | 'signature_rejected'
    | 'signature_verified'
    | 'rate_limited'
    | 'failover'
    | 'relay_pool'
    | 'system';
  severity: AuditSeverity;
  summary: string;
  metadata: Record<string, string | number | boolean | null>;
  prevHash: string;
  hash: string;
}

const GENESIS_HASH = '0'.repeat(64);
const MAX_ENTRIES = 250;

function redactValue(key: string, val: unknown): string | number | boolean | null {
  const lower = key.toLowerCase();
  if (
    lower.includes('secret') ||
    lower.includes('priv') ||
    lower.includes('nsec') ||
    lower.includes('token') ||
    lower.includes('password') ||
    lower.includes('apikey') ||
    lower.includes('api_key') ||
    lower.includes('psk')
  ) {
    return '[REDACTED]';
  }
  if (typeof val === 'string') return val.slice(0, 180);
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (val === null || val === undefined) return null;
  return String(val).slice(0, 180);
}

export function computeAuditHash(
  entry: Omit<AuditEntry, 'hash'>
): string {
  const canonical = JSON.stringify([
    entry.index,
    entry.timestamp,
    entry.category,
    entry.severity,
    entry.summary,
    Object.keys(entry.metadata)
      .sort()
      .map((k) => [k, entry.metadata[k]]),
    entry.prevHash,
  ]);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export class SecurityAuditLog {
  private entries: AuditEntry[] = [];
  private nextIndex = 0;
  private genesisPrevHash = GENESIS_HASH;

  public append(
    category: AuditEntry['category'],
    severity: AuditSeverity,
    summary: string,
    rawMetadata: Record<string, unknown> = {}
  ): AuditEntry {
    const metadata: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(rawMetadata)) {
      metadata[k] = redactValue(k, v);
    }

    const prevHash =
      this.entries.length > 0
        ? this.entries[this.entries.length - 1].hash
        : this.genesisPrevHash;

    const unsigned: Omit<AuditEntry, 'hash'> = {
      index: this.nextIndex++,
      timestamp: new Date().toISOString(),
      category,
      severity,
      summary: summary.slice(0, 240),
      metadata,
      prevHash,
    };
    const entry: AuditEntry = {
      ...unsigned,
      hash: computeAuditHash(unsigned),
    };

    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      const dropped = this.entries.shift()!;
      this.genesisPrevHash = dropped.hash;
    }
    return entry;
  }

  public getEntries(limit = 60): AuditEntry[] {
    const clamped = Math.max(1, Math.min(MAX_ENTRIES, limit));
    return this.entries.slice(-clamped).reverse();
  }

  public verifyChain(): {
    valid: boolean;
    checkedCount: number;
    brokenAtIndex: number | null;
    headHash: string;
  } {
    let expectedPrev = this.genesisPrevHash;
    for (const entry of this.entries) {
      if (entry.prevHash !== expectedPrev) {
        return {
          valid: false,
          checkedCount: this.entries.length,
          brokenAtIndex: entry.index,
          headHash: this.entries[this.entries.length - 1]?.hash || GENESIS_HASH,
        };
      }
      const { hash, ...unsigned } = entry;
      const recomputed = computeAuditHash(unsigned);
      if (recomputed !== hash) {
        return {
          valid: false,
          checkedCount: this.entries.length,
          brokenAtIndex: entry.index,
          headHash: this.entries[this.entries.length - 1]?.hash || GENESIS_HASH,
        };
      }
      expectedPrev = hash;
    }
    return {
      valid: true,
      checkedCount: this.entries.length,
      brokenAtIndex: null,
      headHash: expectedPrev,
    };
  }

  public exportRedactedBundle(snapshot: Record<string, unknown>) {
    const chain = this.verifyChain();
    return {
      exportedAt: new Date().toISOString(),
      integrity: chain,
      auditEntries: this.getEntries(100),
      environment: {
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        uptimeSeconds: Math.floor(process.uptime()),
        meshPskConfigured: Boolean(process.env.MESH_PSK),
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      },
      snapshot,
    };
  }
}

export const auditLog = new SecurityAuditLog();
auditLog.append('system', 'info', 'Security audit chain initialized', {
  algorithm: 'SHA-256 hash chain',
});
