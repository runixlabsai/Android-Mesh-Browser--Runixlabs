/**
 * Token-Bucket Rate Limiter Middleware
 * Protects proxy, signing, key rotation, and AI routes from burst abuse.
 */

import type { Request, Response, NextFunction } from 'express';
import { auditLog } from './auditLog.js';

interface Bucket {
  tokens: number;
  lastRefillMs: number;
}

export interface RateLimitOptions {
  scope: string;
  capacity: number;
  refillPerSec: number;
}

export function createTokenBucket(options: RateLimitOptions) {
  const buckets = new Map<string, Bucket>();

  const consume = (key: string): { allowed: boolean; remaining: number; retryAfterSec: number } => {
    const now = Date.now();
    const existing = buckets.get(key);
    const bucket: Bucket = existing || { tokens: options.capacity, lastRefillMs: now };

    const elapsedSec = Math.max(0, (now - bucket.lastRefillMs) / 1000);
    bucket.tokens = Math.min(options.capacity, bucket.tokens + elapsedSec * options.refillPerSec);
    bucket.lastRefillMs = now;

    if (buckets.size > 2000) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }

    if (bucket.tokens < 1) {
      buckets.set(key, bucket);
      const retryAfterSec = Math.max(1, Math.ceil((1 - bucket.tokens) / options.refillPerSec));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    bucket.tokens -= 1;
    buckets.set(key, bucket);
    return { allowed: true, remaining: Math.floor(bucket.tokens), retryAfterSec: 0 };
  };

  const middleware = (req: Request, res: Response, next: NextFunction) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const result = consume(ip);
    res.setHeader('X-RateLimit-Scope', options.scope);
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      auditLog.append('rate_limited', 'warn', `Rate limit tripped on ${options.scope}`, {
        scope: options.scope,
        clientIp: ip,
        retryAfterSec: result.retryAfterSec,
      });
      res.status(429).json({
        error: `Too many requests for ${options.scope}. Retry in ${result.retryAfterSec}s.`,
        retryAfterSec: result.retryAfterSec,
      });
      return;
    }
    next();
  };

  return { consume, middleware };
}
