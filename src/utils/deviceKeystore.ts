/**
 * Hardware-Friendly Non-Extractable Device Keystore (Web Crypto ECDSA P-256 + IndexedDB).
 * On Android Chrome/WebView and StrongBox-capable platforms, private CryptoKey handles
 * remain non-extractable so raw key material can never be read by JavaScript.
 */

const KEYSTORE_DB = 'runixlabs_keystore_v1';
const KEYSTORE_STORE = 'keys';
const DEVICE_KEY_ID = 'primary_device_ecdsa_p256';

export interface DeviceKeyInfo {
  keyId: string;
  algorithm: string;
  extractable: boolean;
  fingerprint: string;
  createdAt: number;
}

interface StoredKeyEntry {
  id: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  fingerprint: string;
  createdAt: number;
}

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(KEYSTORE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEYSTORE_STORE)) {
        db.createObjectStore(KEYSTORE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open keystore'));
  });
}

async function computeFingerprint(publicKey: CryptoKey): Promise<string> {
  const spki = await crypto.subtle.exportKey('spki', publicKey);
  const hash = await crypto.subtle.digest('SHA-256', spki);
  return Array.from(new Uint8Array(hash))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(':');
}

export async function getDeviceKeyInfo(): Promise<DeviceKeyInfo | null> {
  try {
    const db = await openKeystoreDb();
    const entry = await new Promise<StoredKeyEntry | undefined>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE, 'readonly');
      const req = tx.objectStore(KEYSTORE_STORE).get(DEVICE_KEY_ID);
      req.onsuccess = () => resolve(req.result as StoredKeyEntry | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!entry) return null;
    return {
      keyId: entry.id,
      algorithm: 'ECDSA P-256 / SHA-256',
      extractable: entry.privateKey.extractable,
      fingerprint: entry.fingerprint,
      createdAt: entry.createdAt,
    };
  } catch {
    return null;
  }
}

export async function getOrCreateDeviceKey(): Promise<DeviceKeyInfo> {
  const existing = await getDeviceKeyInfo();
  if (existing) return existing;

  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false, // Non-extractable private key handle
    ['sign', 'verify']
  );
  const fingerprint = await computeFingerprint(pair.publicKey);
  const entry: StoredKeyEntry = {
    id: DEVICE_KEY_ID,
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    fingerprint,
    createdAt: Date.now(),
  };

  const db = await openKeystoreDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KEYSTORE_STORE, 'readwrite');
    tx.objectStore(KEYSTORE_STORE).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();

  return {
    keyId: entry.id,
    algorithm: 'ECDSA P-256 / SHA-256',
    extractable: entry.privateKey.extractable,
    fingerprint: entry.fingerprint,
    createdAt: entry.createdAt,
  };
}

export async function signWithDeviceKey(message: string): Promise<{
  signatureHex: string;
  verified: boolean;
  fingerprint: string;
}> {
  await getOrCreateDeviceKey();
  const db = await openKeystoreDb();
  const entry = await new Promise<StoredKeyEntry | undefined>((resolve, reject) => {
    const tx = db.transaction(KEYSTORE_STORE, 'readonly');
    const req = tx.objectStore(KEYSTORE_STORE).get(DEVICE_KEY_ID);
    req.onsuccess = () => resolve(req.result as StoredKeyEntry | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  if (!entry) throw new Error('Device key not initialized');

  const data = new TextEncoder().encode(message);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, entry.privateKey, data);
  const verified = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    entry.publicKey,
    sig,
    data
  );
  const signatureHex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { signatureHex, verified, fingerprint: entry.fingerprint };
}
