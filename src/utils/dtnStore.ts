/**
 * Client-side Delay-Tolerant Networking (DTN) Bundle Queue (IndexedDB).
 * Uses content-addressed SHA-256 IDs, TTL expiration, hop limits, priority ordering,
 * and automatic opportunistic sync with /api/dtn/sync.
 */

const DTN_DB_NAME = 'runixlabs_dtn_v1';
const DTN_STORE = 'bundles';

export interface ClientDtnBundle {
  id: string;
  payload: string;
  contentType: string;
  channel: string;
  priority: 'critical' | 'normal' | 'bulk';
  hops: number;
  maxHops: number;
  createdAt: number;
  expiresAt: number;
  synced: boolean;
}

function openDtnDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DTN_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DTN_STORE)) {
        const store = db.createObjectStore(DTN_STORE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open DTN database'));
  });
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function enqueueDtnBundle(input: {
  payload: string;
  channel?: string;
  priority?: 'critical' | 'normal' | 'bulk';
  ttlSeconds?: number;
  maxHops?: number;
  contentType?: string;
}): Promise<{ bundle: ClientDtnBundle; deduplicated: boolean }> {
  const createdAt = Date.now();
  const channel = (input.channel || 'general').slice(0, 64);
  const payload = input.payload.slice(0, 16_000);
  const id = await sha256Hex(`${channel}\0${createdAt}\0${payload}`);
  const ttlMs = Math.max(60, input.ttlSeconds ?? 3600) * 1000;

  const bundle: ClientDtnBundle = {
    id,
    payload,
    contentType: input.contentType || 'text/plain',
    channel,
    priority: input.priority || 'normal',
    hops: 0,
    maxHops: Math.max(1, Math.min(16, input.maxHops ?? 6)),
    createdAt,
    expiresAt: createdAt + ttlMs,
    synced: false,
  };

  try {
    const db = await openDtnDb();
    const deduplicated = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(DTN_STORE, 'readwrite');
      const store = tx.objectStore(DTN_STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        if (getReq.result) {
          resolve(true);
          return;
        }
        store.put(bundle);
        resolve(false);
      };
      getReq.onerror = () => reject(getReq.error);
    });
    db.close();
    return { bundle, deduplicated };
  } catch {
    return { bundle, deduplicated: false };
  }
}

export async function listLocalDtnBundles(): Promise<ClientDtnBundle[]> {
  try {
    const db = await openDtnDb();
    const rows = await new Promise<ClientDtnBundle[]>((resolve, reject) => {
      const tx = db.transaction(DTN_STORE, 'readonly');
      const req = tx.objectStore(DTN_STORE).getAll();
      req.onsuccess = () => resolve((req.result || []) as ClientDtnBundle[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    const now = Date.now();
    return rows
      .filter((r) => now < r.expiresAt && r.hops < r.maxHops)
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function pruneLocalDtnBundles(): Promise<number> {
  try {
    const db = await openDtnDb();
    const now = Date.now();
    const removed = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(DTN_STORE, 'readwrite');
      const store = tx.objectStore(DTN_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as ClientDtnBundle[];
        let count = 0;
        for (const r of rows) {
          if (now >= r.expiresAt || r.hops >= r.maxHops) {
            store.delete(r.id);
            count += 1;
          }
        }
        resolve(count);
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return removed;
  } catch {
    return 0;
  }
}

export async function syncLocalDtnBundles(): Promise<{
  sent: number;
  deduplicated: number;
  failed: number;
}> {
  const local = (await listLocalDtnBundles()).filter((b) => !b.synced);
  if (local.length === 0) return { sent: 0, deduplicated: 0, failed: 0 };

  let sent = 0;
  let deduplicated = 0;
  let failed = 0;

  try {
    const res = await fetch('/api/dtn/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bundles: local }),
    });
    if (!res.ok) return { sent: 0, deduplicated: 0, failed: local.length };
    const data = await res.json();
    sent = Number(data.accepted || 0);
    deduplicated = Number(data.deduplicated || 0);

    const db = await openDtnDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DTN_STORE, 'readwrite');
      const store = tx.objectStore(DTN_STORE);
      for (const b of local) {
        store.put({ ...b, synced: true });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    failed = local.length;
  }

  return { sent, deduplicated, failed };
}
