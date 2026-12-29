/**
 * Pure-TypeScript Zero-Dependency Nostr Cryptography Module
 * Runs identically and synchronously in Browser & Node.js (including Termux ARM64).
 *
 * Implements:
 * - FIPS 180-4 SHA-256, HMAC-SHA256, HKDF-SHA256
 * - Bech32 (BIP-173) encoding/decoding with polymod checksum verification (npub/nsec/note)
 * - secp256k1 elliptic curve arithmetic (Jacobian coordinates)
 * - BIP-340 Schnorr signing & verification (x-only public keys, tagged hashes)
 * - NIP-01 Event ID computation, signing, and signature verification
 * - NIP-44 v2 ECDH + HKDF-SHA256 + RFC 8439 ChaCha20 + HMAC-SHA256 encrypted DMs
 * - Optional NIP-07 browser extension integration helpers (window.nostr)
 */

// ---------------------------------------------------------------------------
// Byte / Hex Helpers
// ---------------------------------------------------------------------------

const HEX_TABLE = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += HEX_TABLE[bytes[i]];
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  const g = globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } };
  if (g.crypto?.getRandomValues) {
    g.crypto.getRandomValues(out);
    return out;
  }
  throw new Error('Secure CSPRNG (crypto.getRandomValues) unavailable');
}

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ---------------------------------------------------------------------------
// SHA-256, HMAC-SHA256, HKDF-SHA256
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256(message: Uint8Array): Uint8Array {
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = message.length * 8;
  const paddedLen = Math.ceil((message.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let i = 0; i < paddedLen; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 = rotr32(w[j - 15], 7) ^ rotr32(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr32(w[j - 2], 17) ^ rotr32(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let j = 0; j < 64; j++) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[j] + w[j]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

export function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  const blockSize = 64;
  const k = key.length > blockSize ? sha256(key) : key;
  const ipad = new Uint8Array(blockSize).fill(0x36);
  const opad = new Uint8Array(blockSize).fill(0x5c);
  for (let i = 0; i < k.length; i++) {
    ipad[i] ^= k[i];
    opad[i] ^= k[i];
  }
  return sha256(concatBytes(opad, sha256(concatBytes(ipad, data))));
}

export function hkdfExtract(salt: Uint8Array, ikm: Uint8Array): Uint8Array {
  return hmacSha256(salt.length ? salt : new Uint8Array(32), ikm);
}

export function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  const blocks = Math.ceil(length / 32);
  const out = new Uint8Array(blocks * 32);
  let prev = new Uint8Array(0);
  for (let i = 1; i <= blocks; i++) {
    prev = hmacSha256(prk, concatBytes(prev, info, new Uint8Array([i])));
    out.set(prev, (i - 1) * 32);
  }
  return out.slice(0, length);
}

const taggedHashCache = new Map<string, Uint8Array>();

function taggedHash(tag: string, msg: Uint8Array): Uint8Array {
  let tagHash = taggedHashCache.get(tag);
  if (!tagHash) {
    tagHash = sha256(utf8ToBytes(tag));
    taggedHashCache.set(tag, tagHash);
  }
  return sha256(concatBytes(tagHash, tagHash, msg));
}

// ---------------------------------------------------------------------------
// RFC 8439 ChaCha20 Stream Cipher (for NIP-44 v2)
// ---------------------------------------------------------------------------

function rotl32(x: number, n: number): number {
  return (x << n) | (x >>> (32 - n));
}

function quarterRound(s: Uint32Array, a: number, b: number, c: number, d: number): void {
  s[a] = (s[a] + s[b]) >>> 0;
  s[d] = rotl32(s[d] ^ s[a], 16);
  s[c] = (s[c] + s[d]) >>> 0;
  s[b] = rotl32(s[b] ^ s[c], 12);
  s[a] = (s[a] + s[b]) >>> 0;
  s[d] = rotl32(s[d] ^ s[a], 8);
  s[c] = (s[c] + s[d]) >>> 0;
  s[b] = rotl32(s[b] ^ s[c], 7);
}

function chacha20Block(key: Uint8Array, counter: number, nonce: Uint8Array): Uint8Array {
  const kv = new DataView(key.buffer, key.byteOffset, 32);
  const nv = new DataView(nonce.buffer, nonce.byteOffset, 12);
  const state = new Uint32Array(16);
  state[0] = 0x61707865;
  state[1] = 0x3320646e;
  state[2] = 0x79622d32;
  state[3] = 0x6b206574;
  for (let i = 0; i < 8; i++) state[4 + i] = kv.getUint32(i * 4, true);
  state[12] = counter >>> 0;
  state[13] = nv.getUint32(0, true);
  state[14] = nv.getUint32(4, true);
  state[15] = nv.getUint32(8, true);

  const w = new Uint32Array(state);
  for (let i = 0; i < 10; i++) {
    quarterRound(w, 0, 4, 8, 12);
    quarterRound(w, 1, 5, 9, 13);
    quarterRound(w, 2, 6, 10, 14);
    quarterRound(w, 3, 7, 11, 15);
    quarterRound(w, 0, 5, 10, 15);
    quarterRound(w, 1, 6, 11, 12);
    quarterRound(w, 2, 7, 8, 13);
    quarterRound(w, 3, 4, 9, 14);
  }

  const out = new Uint8Array(64);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 16; i++) ov.setUint32(i * 4, (w[i] + state[i]) >>> 0, true);
  return out;
}

export function chacha20Xor(key: Uint8Array, nonce12: Uint8Array, input: Uint8Array): Uint8Array {
  const out = new Uint8Array(input.length);
  let counter = 0;
  for (let offset = 0; offset < input.length; offset += 64) {
    const block = chacha20Block(key, counter++, nonce12);
    const len = Math.min(64, input.length - offset);
    for (let i = 0; i < len; i++) out[offset + i] = input[offset + i] ^ block[i];
  }
  return out;
}

// ---------------------------------------------------------------------------
// secp256k1 & BIP-340 Schnorr
// ---------------------------------------------------------------------------

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const GX = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
const GY = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;

interface AffinePoint {
  x: bigint;
  y: bigint;
}

interface JacPoint {
  x: bigint;
  y: bigint;
  z: bigint;
}

const JAC_ZERO: JacPoint = { x: 0n, y: 1n, z: 0n };
const JAC_G: JacPoint = { x: GX, y: GY, z: 1n };

function mod(a: bigint, m: bigint = P): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modPow(base: bigint, exp: bigint, m: bigint = P): bigint {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    e >>= 1n;
    b = (b * b) % m;
  }
  return result;
}

function modInv(a: bigint, m: bigint = P): bigint {
  if (a === 0n) throw new Error('Division by zero in modular inverse');
  let t = 0n;
  let newT = 1n;
  let r = m;
  let newR = mod(a, m);
  while (newR !== 0n) {
    const q = r / newR;
    [t, newT] = [newT, t - q * newT];
    [r, newR] = [newR, r - q * newR];
  }
  return t < 0n ? t + m : t;
}

function jacDouble(p: JacPoint): JacPoint {
  if (p.z === 0n || p.y === 0n) return JAC_ZERO;
  const A = mod(p.y * p.y);
  const B = mod(4n * p.x * A);
  const C = mod(8n * A * A);
  const D = mod(3n * p.x * p.x);
  const x3 = mod(D * D - 2n * B);
  const y3 = mod(D * (B - x3) - C);
  const z3 = mod(2n * p.y * p.z);
  return { x: x3, y: y3, z: z3 };
}

function jacAdd(p1: JacPoint, p2: JacPoint): JacPoint {
  if (p1.z === 0n) return p2;
  if (p2.z === 0n) return p1;

  const z1z1 = mod(p1.z * p1.z);
  const z2z2 = mod(p2.z * p2.z);
  const u1 = mod(p1.x * z2z2);
  const u2 = mod(p2.x * z1z1);
  const s1 = mod(p1.y * p2.z * z2z2);
  const s2 = mod(p2.y * p1.z * z1z1);

  if (u1 === u2) {
    if (s1 !== s2) return JAC_ZERO;
    return jacDouble(p1);
  }

  const h = mod(u2 - u1);
  const i = mod(4n * h * h);
  const j = mod(h * i);
  const r = mod(2n * (s2 - s1));
  const v = mod(u1 * i);
  const x3 = mod(r * r - j - 2n * v);
  const y3 = mod(r * (v - x3) - 2n * s1 * j);
  const z3 = mod(((p1.z + p2.z) * (p1.z + p2.z) - z1z1 - z2z2) * h);
  return { x: x3, y: y3, z: z3 };
}

function jacMul(k: bigint, p: JacPoint = JAC_G): JacPoint {
  let scalar = mod(k, N);
  if (scalar === 0n || p.z === 0n) return JAC_ZERO;
  let result = JAC_ZERO;
  let addend = p;
  while (scalar > 0n) {
    if (scalar & 1n) result = jacAdd(result, addend);
    addend = jacDouble(addend);
    scalar >>= 1n;
  }
  return result;
}

function toAffine(p: JacPoint): AffinePoint | null {
  if (p.z === 0n) return null;
  const zInv = modInv(p.z, P);
  const zInv2 = mod(zInv * zInv);
  const zInv3 = mod(zInv2 * zInv);
  return { x: mod(p.x * zInv2), y: mod(p.y * zInv3) };
}

function liftX(x: bigint): AffinePoint | null {
  if (x >= P) return null;
  const c = mod(modPow(x, 3n, P) + 7n);
  const y = modPow(c, (P + 1n) / 4n, P);
  if (mod(y * y) !== c) return null;
  return { x, y: (y & 1n) === 0n ? y : P - y };
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let out = 0n;
  for (let i = 0; i < bytes.length; i++) out = (out << 8n) | BigInt(bytes[i]);
  return out;
}

function bigIntToBytes32(num: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let v = num;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function generatePrivateKeyHex(): string {
  while (true) {
    const raw = randomBytes(32);
    const d = bytesToBigInt(raw);
    if (d >= 1n && d < N) return bytesToHex(raw);
  }
}

export function getPublicKeyHex(privkeyHex: string): string {
  const d = bytesToBigInt(hexToBytes(privkeyHex));
  if (d < 1n || d >= N) throw new Error('Invalid secp256k1 private key');
  const pt = toAffine(jacMul(d, JAC_G));
  if (!pt) throw new Error('Point at infinity');
  return bytesToHex(bigIntToBytes32(pt.x));
}

export function signBip340(msgHashHex: string, privkeyHex: string, auxRand?: Uint8Array): string {
  const msgBytes = hexToBytes(msgHashHex);
  if (msgBytes.length !== 32) throw new Error('BIP-340 message hash must be 32 bytes');
  const d0 = bytesToBigInt(hexToBytes(privkeyHex));
  if (d0 < 1n || d0 >= N) throw new Error('Invalid private key');

  const Ppt = toAffine(jacMul(d0, JAC_G));
  if (!Ppt) throw new Error('Invalid public key');
  const d = (Ppt.y & 1n) === 0n ? d0 : N - d0;
  const pxBytes = bigIntToBytes32(Ppt.x);

  const aux = auxRand && auxRand.length === 32 ? auxRand : randomBytes(32);
  const tHash = taggedHash('BIP0340/aux', aux);
  const dBytes = bigIntToBytes32(d);
  const t = new Uint8Array(32);
  for (let i = 0; i < 32; i++) t[i] = dBytes[i] ^ tHash[i];

  const rand = taggedHash('BIP0340/nonce', concatBytes(t, pxBytes, msgBytes));
  const k0 = mod(bytesToBigInt(rand), N);
  if (k0 === 0n) throw new Error('Nonce generation failed');

  const Rpt = toAffine(jacMul(k0, JAC_G));
  if (!Rpt) throw new Error('Nonce point at infinity');
  const k = (Rpt.y & 1n) === 0n ? k0 : N - k0;
  const rxBytes = bigIntToBytes32(Rpt.x);

  const eHash = taggedHash('BIP0340/challenge', concatBytes(rxBytes, pxBytes, msgBytes));
  const e = mod(bytesToBigInt(eHash), N);
  const s = mod(k + e * d, N);

  return bytesToHex(concatBytes(rxBytes, bigIntToBytes32(s)));
}

export function verifyBip340(msgHashHex: string, pubkeyHex: string, sigHex: string): boolean {
  try {
    const msgBytes = hexToBytes(msgHashHex);
    const pxBytes = hexToBytes(pubkeyHex);
    const sigBytes = hexToBytes(sigHex);
    if (msgBytes.length !== 32 || pxBytes.length !== 32 || sigBytes.length !== 64) return false;

    const px = bytesToBigInt(pxBytes);
    const Ppt = liftX(px);
    if (!Ppt) return false;

    const rBytes = sigBytes.slice(0, 32);
    const r = bytesToBigInt(rBytes);
    const s = bytesToBigInt(sigBytes.slice(32, 64));
    if (r >= P || s >= N) return false;

    const eHash = taggedHash('BIP0340/challenge', concatBytes(rBytes, pxBytes, msgBytes));
    const e = mod(bytesToBigInt(eHash), N);

    const sG = jacMul(s, JAC_G);
    const negEP = jacMul(mod(N - e, N), { x: Ppt.x, y: Ppt.y, z: 1n });
    const Rpt = toAffine(jacAdd(sG, negEP));
    if (!Rpt) return false;
    if ((Rpt.y & 1n) !== 0n) return false;
    return Rpt.x === r;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Bech32 (BIP-173) Encoding & Decoding
// ---------------------------------------------------------------------------

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >> i) & 1) chk ^= BECH32_GEN[i];
    }
  }
  return chk >>> 0;
}

function bech32HrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

function convertBits(data: number[], fromBits: number, toBits: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const ret: number[] = [];
  const maxv = (1 << toBits) - 1;
  for (const value of data) {
    if (value < 0 || value >> fromBits !== 0) throw new Error('Invalid bit conversion value');
    acc = (acc << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      ret.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) ret.push((acc << (toBits - bits)) & maxv);
  } else if (bits >= fromBits || ((acc << (toBits - bits)) & maxv) !== 0) {
    throw new Error('Invalid padding in bech32 data');
  }
  return ret;
}

export function encodeBech32(hrp: string, dataBytes: Uint8Array): string {
  const words = convertBits(Array.from(dataBytes), 8, 5, true);
  const values = bech32HrpExpand(hrp).concat(words).concat([0, 0, 0, 0, 0, 0]);
  const polymod = bech32Polymod(values) ^ 1;
  const checksum: number[] = [];
  for (let p = 0; p < 6; p++) checksum.push((polymod >> (5 * (5 - p))) & 31);
  return `${hrp}1${words.concat(checksum).map((d) => BECH32_CHARSET[d]).join('')}`;
}

export function decodeBech32(bech: string): { prefix: string; hex: string } | null {
  try {
    const clean = bech.trim().toLowerCase();
    const sep = clean.lastIndexOf('1');
    if (sep < 1 || sep + 7 > clean.length) return null;
    const prefix = clean.slice(0, sep);
    const dataPart = clean.slice(sep + 1);
    const words: number[] = [];
    for (const ch of dataPart) {
      const idx = BECH32_CHARSET.indexOf(ch);
      if (idx === -1) return null;
      words.push(idx);
    }
    if (bech32Polymod(bech32HrpExpand(prefix).concat(words)) !== 1) return null;
    const payloadWords = words.slice(0, words.length - 6);
    const bytes = convertBits(payloadWords, 5, 8, false);
    if (bytes.length < 16) return null;
    return { prefix, hex: bytesToHex(new Uint8Array(bytes.slice(0, 32))) };
  } catch {
    return null;
  }
}

export function pubkeyHexToNpub(pubkeyHex: string): string {
  return encodeBech32('npub', hexToBytes(pubkeyHex));
}

export function privkeyHexToNsec(privkeyHex: string): string {
  return encodeBech32('nsec', hexToBytes(privkeyHex));
}

export function parseNostrPubkeyHex(input: string): string | null {
  const clean = input.trim();
  if (/^[0-9a-f]{64}$/i.test(clean)) return clean.toLowerCase();
  const decoded = decodeBech32(clean);
  if (decoded && decoded.prefix === 'npub' && decoded.hex.length === 64) return decoded.hex;
  return null;
}

export function parseNostrPrivkeyHex(input: string): string | null {
  const clean = input.trim();
  if (/^[0-9a-f]{64}$/i.test(clean)) return clean.toLowerCase();
  const decoded = decodeBech32(clean);
  if (decoded && decoded.prefix === 'nsec' && decoded.hex.length === 64) return decoded.hex;
  return null;
}

// ---------------------------------------------------------------------------
// NIP-01 Event ID & BIP-340 Signing / Verification
// ---------------------------------------------------------------------------

export interface SignedNostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export function computeNip01EventIdHex(event: {
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
}): string {
  const serialized = JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]);
  return bytesToHex(sha256(utf8ToBytes(serialized)));
}

export function createSignedNostrEvent(
  template: { kind: number; tags: string[][]; content: string; created_at?: number },
  privkeyHex: string
): SignedNostrEvent {
  const pubkey = getPublicKeyHex(privkeyHex);
  const created_at = template.created_at ?? Math.floor(Date.now() / 1000);
  const id = computeNip01EventIdHex({
    pubkey,
    created_at,
    kind: template.kind,
    tags: template.tags,
    content: template.content,
  });
  const sig = signBip340(id, privkeyHex);
  return {
    id,
    pubkey,
    created_at,
    kind: template.kind,
    tags: template.tags,
    content: template.content,
    sig,
  };
}

export function verifySignedNostrEvent(event: SignedNostrEvent): boolean {
  const expectedId = computeNip01EventIdHex(event);
  if (expectedId !== event.id) return false;
  return verifyBip340(event.id, event.pubkey, event.sig);
}

// ---------------------------------------------------------------------------
// NIP-44 v2 Encrypted Direct Messages (ECDH + HKDF-SHA256 + ChaCha20 + HMAC)
// ---------------------------------------------------------------------------

function calcNip44PaddedLength(unpaddedLen: number): number {
  if (unpaddedLen < 1 || unpaddedLen > 65535) {
    throw new Error('NIP-44 plaintext length must be between 1 and 65535 bytes');
  }
  if (unpaddedLen <= 32) return 32;
  const nextPow = 1 << (Math.floor(Math.log2(unpaddedLen - 1)) + 1);
  const chunk = nextPow <= 256 ? 32 : nextPow / 8;
  return chunk * (Math.floor((unpaddedLen - 1) / chunk) + 1);
}

function nip44Pad(plaintext: string): Uint8Array {
  const unpadded = utf8ToBytes(plaintext);
  const paddedLen = calcNip44PaddedLength(unpadded.length);
  const out = new Uint8Array(2 + paddedLen);
  out[0] = (unpadded.length >> 8) & 0xff;
  out[1] = unpadded.length & 0xff;
  out.set(unpadded, 2);
  return out;
}

function nip44Unpad(padded: Uint8Array): string {
  if (padded.length < 34) throw new Error('Invalid NIP-44 padded payload');
  const len = (padded[0] << 8) | padded[1];
  if (len === 0 || 2 + len > padded.length) throw new Error('Invalid NIP-44 length prefix');
  const expectedTotal = 2 + calcNip44PaddedLength(len);
  if (padded.length !== expectedTotal) throw new Error('Invalid NIP-44 padding length');
  return bytesToUtf8(padded.slice(2, 2 + len));
}

export function deriveNip44ConversationKey(privkeyHex: string, recipientPubkeyHex: string): Uint8Array {
  const d = bytesToBigInt(hexToBytes(privkeyHex));
  const rx = bytesToBigInt(hexToBytes(recipientPubkeyHex));
  const Rpt = liftX(rx);
  if (!Rpt) throw new Error('Invalid recipient secp256k1 x-only public key');
  const shared = toAffine(jacMul(d, { x: Rpt.x, y: Rpt.y, z: 1n }));
  if (!shared) throw new Error('ECDH shared secret at infinity');
  const sharedX = bigIntToBytes32(shared.x);
  return hkdfExtract(utf8ToBytes('nip44-v2'), sharedX);
}

function getNip44MessageKeys(conversationKey: Uint8Array, nonce32: Uint8Array): {
  chachaKey: Uint8Array;
  chachaNonce: Uint8Array;
  hmacKey: Uint8Array;
} {
  if (conversationKey.length !== 32 || nonce32.length !== 32) {
    throw new Error('Invalid NIP-44 conversation key or nonce length');
  }
  const keys = hkdfExpand(conversationKey, nonce32, 76);
  return {
    chachaKey: keys.slice(0, 32),
    chachaNonce: keys.slice(32, 44),
    hmacKey: keys.slice(44, 76),
  };
}

export function encryptNip44(plaintext: string, conversationKey: Uint8Array, fixedNonce32?: Uint8Array): string {
  const nonce = fixedNonce32 && fixedNonce32.length === 32 ? fixedNonce32 : randomBytes(32);
  const { chachaKey, chachaNonce, hmacKey } = getNip44MessageKeys(conversationKey, nonce);
  const padded = nip44Pad(plaintext);
  const ciphertext = chacha20Xor(chachaKey, chachaNonce, padded);
  const mac = hmacSha256(hmacKey, concatBytes(nonce, ciphertext));
  return bytesToBase64(concatBytes(new Uint8Array([0x02]), nonce, ciphertext, mac));
}

export function decryptNip44(payloadB64: string, conversationKey: Uint8Array): string {
  if (!payloadB64 || payloadB64.startsWith('#')) throw new Error('Unsupported NIP-44 payload format');
  const raw = base64ToBytes(payloadB64.trim());
  if (raw.length < 99 || raw[0] !== 0x02) throw new Error('Invalid NIP-44 v2 envelope');
  const nonce = raw.slice(1, 33);
  const ciphertext = raw.slice(33, raw.length - 32);
  const mac = raw.slice(raw.length - 32);
  const { chachaKey, chachaNonce, hmacKey } = getNip44MessageKeys(conversationKey, nonce);
  const expectedMac = hmacSha256(hmacKey, concatBytes(nonce, ciphertext));
  if (!constantTimeEqual(mac, expectedMac)) {
    throw new Error('NIP-44 authentication tag mismatch');
  }
  const padded = chacha20Xor(chachaKey, chachaNonce, ciphertext);
  return nip44Unpad(padded);
}

// ---------------------------------------------------------------------------
// NIP-07 Browser Extension Helpers (window.nostr)
// ---------------------------------------------------------------------------

interface Nip07Provider {
  getPublicKey: () => Promise<string>;
  signEvent: (event: {
    kind: number;
    created_at: number;
    tags: string[][];
    content: string;
  }) => Promise<SignedNostrEvent>;
  nip44?: {
    encrypt: (pubkey: string, plaintext: string) => Promise<string>;
    decrypt: (pubkey: string, ciphertext: string) => Promise<string>;
  };
}

function getNip07(): Nip07Provider | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { nostr?: Nip07Provider };
  return w.nostr && typeof w.nostr.getPublicKey === 'function' ? w.nostr : null;
}

export function hasNip07Extension(): boolean {
  return getNip07() !== null;
}

export async function connectNip07Identity(): Promise<{ pubkeyHex: string; npub: string } | null> {
  const provider = getNip07();
  if (!provider) return null;
  const pubkeyHex = (await provider.getPublicKey()).trim().toLowerCase();
  return { pubkeyHex, npub: pubkeyHexToNpub(pubkeyHex) };
}

export async function signEventWithNip07(template: {
  kind: number;
  tags: string[][];
  content: string;
}): Promise<SignedNostrEvent | null> {
  const provider = getNip07();
  if (!provider) return null;
  return provider.signEvent({
    ...template,
    created_at: Math.floor(Date.now() / 1000),
  });
}

export function generateRealEphemeralKeypair(): {
  privkeyHex: string;
  pubkeyHex: string;
  npub: string;
  nsec: string;
} {
  const privkeyHex = generatePrivateKeyHex();
  const pubkeyHex = getPublicKeyHex(privkeyHex);
  return {
    privkeyHex,
    pubkeyHex,
    npub: pubkeyHexToNpub(pubkeyHex),
    nsec: privkeyHexToNsec(privkeyHex),
  };
}

// ---------------------------------------------------------------------------
// NIP-17 / NIP-59 Gift-Wrapped Private Direct Messages
// Layer 1: Unsigned Kind 14 Rumor (actual message)
// Layer 2: Signed Kind 13 Seal (encrypted to recipient, jittered timestamp)
// Layer 3: Signed Kind 1059 Gift Wrap (fresh throwaway keypair, jittered ts)
// ---------------------------------------------------------------------------

export interface RumorEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: 14;
  tags: string[][];
  content: string;
}

export interface UnwrappedNip17Dm {
  rumor: RumorEvent;
  senderPubkey: string;
  wrapPubkey: string;
  sealEventId: string;
  verified: boolean;
}

function jitteredTimestamp(nowSec = Math.floor(Date.now() / 1000)): number {
  const twoDaysSec = 2 * 24 * 60 * 60;
  const rand = randomBytes(4);
  const offset =
    (((rand[0] << 24) | (rand[1] << 16) | (rand[2] << 8) | rand[3]) >>> 0) %
    twoDaysSec;
  return Math.max(0, nowSec - offset);
}

export function createGiftWrappedDm(
  senderPrivkeyHex: string,
  recipientPubkeyHex: string,
  plaintext: string,
  extraTags: string[][] = []
): { giftWrap: SignedNostrEvent; rumor: RumorEvent; ephemeralPubkey: string } {
  const senderPubkey = getPublicKeyHex(senderPrivkeyHex);
  const created_at = Math.floor(Date.now() / 1000);
  const tags: string[][] = [['p', recipientPubkeyHex], ...extraTags];

  const rumorId = computeNip01EventIdHex({
    pubkey: senderPubkey,
    created_at,
    kind: 14,
    tags,
    content: plaintext,
  });
  const rumor: RumorEvent = {
    id: rumorId,
    pubkey: senderPubkey,
    created_at,
    kind: 14,
    tags,
    content: plaintext,
  };

  // Layer 2: Kind 13 Seal encrypted sender -> recipient
  const sealConvKey = deriveNip44ConversationKey(senderPrivkeyHex, recipientPubkeyHex);
  const sealContent = encryptNip44(JSON.stringify(rumor), sealConvKey);
  const sealEvent = createSignedNostrEvent(
    {
      kind: 13,
      tags: [],
      content: sealContent,
      created_at: jitteredTimestamp(created_at),
    },
    senderPrivkeyHex
  );

  // Layer 3: Kind 1059 Gift Wrap signed by disposable keypair
  const ephemeral = generateRealEphemeralKeypair();
  const wrapConvKey = deriveNip44ConversationKey(ephemeral.privkeyHex, recipientPubkeyHex);
  const wrapContent = encryptNip44(JSON.stringify(sealEvent), wrapConvKey);
  const giftWrap = createSignedNostrEvent(
    {
      kind: 1059,
      tags: [['p', recipientPubkeyHex]],
      content: wrapContent,
      created_at: jitteredTimestamp(created_at),
    },
    ephemeral.privkeyHex
  );

  return { giftWrap, rumor, ephemeralPubkey: ephemeral.pubkeyHex };
}

export function unwrapGiftWrappedDm(
  giftWrap: SignedNostrEvent,
  recipientPrivkeyHex: string
): UnwrappedNip17Dm {
  if (!giftWrap || giftWrap.kind !== 1059) {
    throw new Error('Expected NIP-59 Kind 1059 gift wrap event');
  }
  if (!verifySignedNostrEvent(giftWrap)) {
    throw new Error('Outer Kind 1059 gift wrap signature verification failed');
  }

  const wrapConvKey = deriveNip44ConversationKey(recipientPrivkeyHex, giftWrap.pubkey);
  const sealJson = decryptNip44(giftWrap.content, wrapConvKey);
  const seal = JSON.parse(sealJson) as SignedNostrEvent;

  if (!seal || seal.kind !== 13 || !verifySignedNostrEvent(seal)) {
    throw new Error('Inner Kind 13 seal signature verification failed');
  }

  const sealConvKey = deriveNip44ConversationKey(recipientPrivkeyHex, seal.pubkey);
  const rumorJson = decryptNip44(seal.content, sealConvKey);
  const rumor = JSON.parse(rumorJson) as RumorEvent;

  if (!rumor || rumor.kind !== 14) {
    throw new Error('Inner rumor is not a valid Kind 14 message');
  }
  if (rumor.pubkey !== seal.pubkey) {
    throw new Error('Sender spoofing detected: rumor pubkey does not match seal pubkey');
  }

  return {
    rumor,
    senderPubkey: seal.pubkey,
    wrapPubkey: giftWrap.pubkey,
    sealEventId: seal.id,
    verified: true,
  };
}

