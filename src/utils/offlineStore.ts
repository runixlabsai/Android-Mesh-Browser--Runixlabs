/**
 * IndexedDB Offline Command History, URI Cache, Encrypted DM Drafts & Background Sync Queue
 * Automatically replays queued outbound actions once connectivity returns, with idempotency dedup.
 */

const DB_NAME = 'meshbrowser_offline_v1';
const DB_VERSION = 2;

export interface OfflineCommandRecord {
  id: string;
  command: string;
  createdAt: number;
  synced: boolean;
}

export interface OfflineCacheEntry {
  uri: string;
  title: string;
  content: string;
  savedAt: number;
}

export interface EncryptedDmRecord {
  id: string;
  peerPubkey: string;
  ciphertext: string;
  direction: 'outbound' | 'inbound';
  createdAt: number;
}

export interface OfflineSyncAction {
  idempotencyKey: string;
  endpoint: '/api/nostr/publish' | '/api/bitchat/send' | '/api/netstack/fetch';
  method: 'POST';
  payload: Record<string, unknown>;
  label: string;
  createdAt: number;
  attempts: number;
  status: 'pending' | 'sent' | 'failed';
  lastError?: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('commands')) {
        const store = db.createObjectStore('commands', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('cache')) {
        db.createObjectStore('cache', { keyPath: 'uri' });
      }
      if (!db.objectStoreNames.contains('dm_drafts')) {
        const store = db.createObjectStore('dm_drafts', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('sync_queue')) {
        const store = db.createObjectStore('sync_queue', { keyPath: 'idempotencyKey' });
        store.createIndex('createdAt', 'createdAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function recordOfflineCommand(command: string, synced = true): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('commands', 'readwrite');
      tx.objectStore('commands').put({
        id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        command,
        createdAt: Date.now(),
        synced,
      } satisfies OfflineCommandRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export async function getRecentOfflineCommands(limit = 50): Promise<OfflineCommandRecord[]> {
  try {
    const db = await openOfflineDb();
    const items = await new Promise<OfflineCommandRecord[]>((resolve, reject) => {
      const tx = db.transaction('commands', 'readonly');
      const req = tx.objectStore('commands').getAll();
      req.onsuccess = () => resolve((req.result || []) as OfflineCommandRecord[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  } catch {
    return [];
  }
}

export async function putOfflineCacheEntry(entry: OfflineCacheEntry): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('cache', 'readwrite');
      tx.objectStore('cache').put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export async function getOfflineCacheStats(): Promise<{
  commandCount: number;
  cacheCount: number;
  dmCount: number;
  pendingSyncCount: number;
}> {
  try {
    const db = await openOfflineDb();
    const countStore = (name: string) =>
      new Promise<number>((resolve) => {
        if (!db.objectStoreNames.contains(name)) {
          resolve(0);
          return;
        }
        const tx = db.transaction(name, 'readonly');
        const req = tx.objectStore(name).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      });
    const pendingSyncCount = await new Promise<number>((resolve) => {
      if (!db.objectStoreNames.contains('sync_queue')) {
        resolve(0);
        return;
      }
      const tx = db.transaction('sync_queue', 'readonly');
      const req = tx.objectStore('sync_queue').getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as OfflineSyncAction[];
        resolve(rows.filter((r) => r.status === 'pending').length);
      };
      req.onerror = () => resolve(0);
    });
    const [commandCount, cacheCount, dmCount] = await Promise.all([
      countStore('commands'),
      countStore('cache'),
      countStore('dm_drafts'),
    ]);
    db.close();
    return { commandCount, cacheCount, dmCount, pendingSyncCount };
  } catch {
    return { commandCount: 0, cacheCount: 0, dmCount: 0, pendingSyncCount: 0 };
  }
}

export async function saveEncryptedDmRecord(record: EncryptedDmRecord): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('dm_drafts', 'readwrite');
      tx.objectStore('dm_drafts').put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export async function listEncryptedDmRecords(limit = 25): Promise<EncryptedDmRecord[]> {
  try {
    const db = await openOfflineDb();
    const items = await new Promise<EncryptedDmRecord[]>((resolve, reject) => {
      const tx = db.transaction('dm_drafts', 'readonly');
      const req = tx.objectStore('dm_drafts').getAll();
      req.onsuccess = () => resolve((req.result || []) as EncryptedDmRecord[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  } catch {
    return [];
  }
}

export async function enqueueOfflineAction(
  action: Omit<OfflineSyncAction, 'createdAt' | 'attempts' | 'status'>
): Promise<boolean> {
  try {
    const db = await openOfflineDb();
    const added = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction('sync_queue', 'readwrite');
      const store = tx.objectStore('sync_queue');
      const getReq = store.get(action.idempotencyKey);
      getReq.onsuccess = () => {
        if (getReq.result) {
          resolve(false);
          return;
        }
        store.put({
          ...action,
          createdAt: Date.now(),
          attempts: 0,
          status: 'pending',
        } satisfies OfflineSyncAction);
        resolve(true);
      };
      getReq.onerror = () => reject(getReq.error);
    });
    db.close();

    // Request Background Sync when supported
    if (added && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        const syncManager = (reg as ServiceWorkerRegistration & {
          sync?: { register: (tag: string) => Promise<void> };
        }).sync;
        if (syncManager) await syncManager.register('meshbrowser-sync-queue');
      } catch {}
    }
    return added;
  } catch {
    return false;
  }
}

export async function listPendingOfflineActions(): Promise<OfflineSyncAction[]> {
  try {
    const db = await openOfflineDb();
    const items = await new Promise<OfflineSyncAction[]>((resolve, reject) => {
      const tx = db.transaction('sync_queue', 'readonly');
      const req = tx.objectStore('sync_queue').getAll();
      req.onsuccess = () => resolve((req.result || []) as OfflineSyncAction[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items
      .filter((item) => item.status === 'pending')
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

async function updateOfflineAction(item: OfflineSyncAction): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('sync_queue', 'readwrite');
      tx.objectStore('sync_queue').put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}

export async function flushOfflineSyncQueue(): Promise<{
  attempted: number;
  succeeded: number;
  failed: number;
}> {
  const pending = await listPendingOfflineActions();
  let succeeded = 0;
  let failed = 0;

  for (const item of pending) {
    try {
      const res = await fetch(item.endpoint, {
        method: item.method,
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': item.idempotencyKey,
        },
        body: JSON.stringify(item.payload),
      });
      if (res.ok) {
        succeeded += 1;
        await updateOfflineAction({ ...item, attempts: item.attempts + 1, status: 'sent' });
      } else {
        failed += 1;
        await updateOfflineAction({
          ...item,
          attempts: item.attempts + 1,
          status: item.attempts + 1 >= 3 ? 'failed' : 'pending',
          lastError: `HTTP ${res.status}`,
        });
      }
    } catch (err: any) {
      failed += 1;
      await updateOfflineAction({
        ...item,
        attempts: item.attempts + 1,
        status: 'pending',
        lastError: err?.message || 'network_offline',
      });
    }
  }

  return { attempted: pending.length, succeeded, failed };
}
