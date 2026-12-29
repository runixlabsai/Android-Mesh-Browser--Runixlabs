/**
 * WebCrypto AES-GCM Key Vault (PBKDF2-SHA256) + Optional WebAuthn Passkey Helper
 * Seals private nsec keys and sensitive metadata before persisting in browser storage.
 */

export interface SealedVaultEnvelope {
  v: 1;
  alg: 'AES-GCM-256';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ctB64: string;
  createdAt: number;
  hint?: string;
}

const VAULT_STORAGE_KEY = 'meshbrowser_sealed_vault_v1';
const DEFAULT_ITERATIONS = 120_000;

function bytesToB64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function b64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function sealSecretToVault(
  secretPlaintext: string,
  passphrase: string,
  hint?: string
): Promise<SealedVaultEnvelope> {
  if (passphrase.length < 6) {
    throw new Error('Vault passphrase must be at least 6 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, DEFAULT_ITERATIONS);
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    new TextEncoder().encode(secretPlaintext)
  );
  const envelope: SealedVaultEnvelope = {
    v: 1,
    alg: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
    iterations: DEFAULT_ITERATIONS,
    saltB64: bytesToB64(salt),
    ivB64: bytesToB64(iv),
    ctB64: bytesToB64(new Uint8Array(ctBuf)),
    createdAt: Date.now(),
    hint: hint?.slice(0, 48),
  };
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(envelope));
  }
  return envelope;
}

export async function unsealSecretFromVault(
  envelope: SealedVaultEnvelope,
  passphrase: string
): Promise<string> {
  if (!envelope || envelope.v !== 1 || envelope.alg !== 'AES-GCM-256') {
    throw new Error('Unsupported vault envelope format.');
  }
  const salt = b64ToBytes(envelope.saltB64);
  const iv = b64ToBytes(envelope.ivB64);
  const ct = b64ToBytes(envelope.ctB64);
  const key = await deriveAesKey(passphrase, salt, envelope.iterations || DEFAULT_ITERATIONS);
  try {
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ct as unknown as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('Incorrect passphrase or vault contents were altered.');
  }
}

export function loadSealedVaultEnvelope(): SealedVaultEnvelope | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SealedVaultEnvelope;
    return parsed?.v === 1 ? parsed : null;
  } catch {
    return null;
  }
}

export function clearSealedVault(): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(VAULT_STORAGE_KEY);
  }
}

export function isPasskeySupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials?.create)
  );
}

export async function registerVaultPasskey(alias: string): Promise<{ credentialIdB64: string }> {
  if (!isPasskeySupported()) {
    throw new Error('WebAuthn passkeys are not available in this browser context.');
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'MeshBrowser Vault' },
      user: {
        id: userId,
        name: alias || 'mesh-operator',
        displayName: alias || 'Mesh Operator',
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },
        { alg: -257, type: 'public-key' },
      ],
      authenticatorSelection: { userVerification: 'preferred' },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) {
    throw new Error('Passkey registration was cancelled.');
  }
  return { credentialIdB64: bytesToB64(new Uint8Array(cred.rawId)) };
}
