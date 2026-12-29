# Android-Mesh-Browser--Runixlabs

> **GitHub "About" (One-Line Summary):**  
> Android-first terminal browser & multi-transport edge command center uniting web readability, Nostr relays, BitChat mesh messaging, SCION path-aware routing, Cloudflare Tunnels, and Termux ops.

---

## GitHub Repository Long Explanation

**Android-Mesh-Browser--Runixlabs** is an Android-first, terminal-driven browser and resilient networking command center built for operators who need uninterrupted connectivity, cryptographic integrity, and full-stack edge control across heterogeneous networks.

Rather than assuming a single always-on broadband link, every navigation, query, and message passes through a deterministic **multi-agent coordinator** that scores candidate transports—standard HTTP(S) readability proxying (with SSRF hardening and Psiphon SOCKS5 support), **SCION** path-aware ISD-AS multipath routing, **Nostr** NIP-01/19/44 relay pools with BIP-340 Schnorr verification, **BitChat** dual-transport mesh messaging (local UDP broadcast with ChaCha20-Poly1305 AEAD + replay protection, WebRTC DataChannels, and Kind 20000 relay fallback), **GeoRelays** with coarse privacy binning, and **Cloudflare Tunnels (`cloudflared`)** QUIC/HTTP2 Zero Trust ingress.

Designed specifically for **Android phones, foldables, tablets, and Samsung DeX** environments, the app ships as an installable Progressive Web App (PWA) with dynamic viewport handling (`100dvh`), virtual-keyboard resizing (`interactive-widget=resizes-content`), thumb-reachable mobile navigation, offline IndexedDB caching with Background Sync replay, and bare-metal **Termux** deployment artifacts (runit supervision, `Termux:Boot` hooks, wake-lock lifecycle management, and embedded SQLite WAL + FTS5 + 256 MB mmap).

Cloud-synced user preferences, AI conversation threads, saved routes, coordinator audit snapshots, and Cloudflare tunnel profiles persist cleanly in **Firebase Firestore** under strict, owner-isolated security rules.

---

## Architecture Overview

| Layer | Responsibility | Key Files |
| --- | --- | --- |
| **Coordinator & Terminal** | Deterministic multi-agent routing bids, unified URI bar (`https:`, `nostr:`, `bitchat:`, `internal:`), ANSI terminal UI, autocomplete & history | `src/components/TerminalView.tsx`, `src/components/CoordinatorInspector.tsx`, `src/services/coordinator.ts`, `src/services/browser.ts` |
| **Android PWA Shell** | Mobile bottom navigation bar, safe-area insets, `100dvh` viewport, `interactive-widget=resizes-content`, offline IndexedDB queue, Service Worker v2 | `index.html`, `src/index.css`, `src/components/HeaderNav.tsx`, `public/manifest.webmanifest`, `public/sw.js`, `src/utils/offlineStore.ts` |
| **Multi-Transport Networking** | SSRF-hardened readability proxy, SCION EWMA RTT & circuit breakers, GeoRelays pool, pooled Nostr WebSockets, WebRTC signaling relay, ChaCha20-Poly1305 UDP mesh (`37428`) | `server/netstackProxy.ts`, `server/scionEngine.ts`, `server/nostrPool.ts`, `server/udpMesh.ts`, `src/hooks/useWebRTCMesh.ts` |
| **Edge & Tunnel Ingress** | Cloudflare Tunnel (`cloudflared`) YAML/Termux script generation, PoP latency probing, Zero Trust Access policy templates | `server/cloudflareTunnel.ts`, `src/components/NetworkTopologyView.tsx` |
| **Termux / ARM64 Persistence** | Embedded SQLite (`WAL` + `FTS5` + `256 MB mmap`) for offline messages, outbox queue, relay pins, and HTTP cache; idempotent runit & `Termux:Boot` scripts | `server/db.ts`, `server/termuxArtifacts.ts`, `termux/` |
| **Cloud Sync & Auth** | Google Sign-In via Firebase Auth, owner-scoped Firestore collections (`users`, `private`, `aiSessions`, `messages`, `savedRoutes`, `auditSnapshots`, `tunnelConfigs`) | `src/lib/firebase.ts`, `src/contexts/AuthContext.tsx`, `src/services/firestoreRepository.ts`, `firestore.rules`, `firebase-blueprint.json` |
| **AI Copilot & Voice** | Gemini multi-turn SSE streaming chat with live diagnostic tool-calling, Google Search grounding, and Live Voice WebSocket bridge (`/ws/live`) | `server/gemini.ts`, `src/components/AiAssistantView.tsx` |
| **Security & Diagnostics** | Tamper-evident SHA-256 hash-chained audit log, redacted diagnostic bundle export, rate-limiting token buckets, ephemeral secp256k1 keys in RAM | `server/auditLog.ts`, `server/rateLimit.ts`, `src/utils/nostrCrypto.ts`, `src/utils/keyVault.ts` |

---

## Android Optimizations

- **Dynamic viewport & keyboard resilience**: Uses `100dvh` and `interactive-widget=resizes-content` so Chrome on Android smoothly resizes the workspace above the soft keyboard instead of obscuring the command prompt.
- **No unwanted zoom or autocorrect**: Command and address bar inputs use `text-base sm:text-sm`, `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, and `enterKeyHint="send"` / `"go"`.
- **Touch ergonomics**: Coarse-pointer devices suppress automatic keyboard pop-up on launch, expose an always-visible **Run** button, and provide a thumb-reachable **6-tab Mobile Bottom Navigation Bar** with `safe-area-inset-bottom` padding.
- **Installable PWA with shortcuts**: Includes Android maskable icons and launcher shortcuts for **Command**, **Network**, and **Edge** views.
- **Offline-first operation**: Service Worker v2 caches the app shell and read-only telemetry endpoints, while IndexedDB queues offline actions for automatic replay on reconnect via Background Sync.

---

## Multi-Network & Connection-Type Resilience Roadmap

To elevate **Android-Mesh-Browser--Runixlabs** further across real-world Android radios (5G/LTE, Wi-Fi, captive portals, Wi-Fi Direct, Bluetooth LE, LoRa/serial bridges, and satellite/high-RTT links):

1. **Native Android Network-State Bridge**: Pair the PWA with a lightweight Kotlin/Termux companion (`ConnectivityManager.NetworkCallback` + `NetworkCapabilities`) to react instantly to Wi-Fi ↔ Cellular ↔ VPN ↔ Metered transitions and bind sockets to specific interfaces.
2. **Adaptive Transport Ladder & Probing**: Extend the coordinator with real RTT/loss/bandwidth hysteresis using `navigator.connection` (where supported) plus server-side QUIC/HTTP2/WebSocket/SSE probes, automatically degrading from **Direct/SCION → Cloudflare QUIC → Nostr Kind 20000 → Local UDP/WebRTC → Store-and-Forward Outbox**.
3. **Delay-Tolerant Networking (DTN)**: Upgrade the outbox into a content-addressed, signed bundle store (Merkle/ID-deduped) with exponential TTL, hop limits, and opportunistic peer exchange over BLE/Wi-Fi Direct when internet egress disappears.
4. **Captive Portal & Censorship Evasion**: Add automated DNS-over-HTTPS / ECH checks, pluggable transport adapters (Psiphon/Tor/obfs4), and automatic fallback to WebSocket-over-TLS (`443`) or CDN fronting when UDP/QUIC is blocked.
5. **Multipath / Connection Migration**: Run parallel speculative reads (Happy Eyeballs) across top-ranked Nostr relays and SCION/Cloudflare paths, canceling losing requests once verified content arrives.
6. **Hardware Keystore & Battery Governor**: Move long-lived identity secrets into Android StrongBox/Keystore (via native wrapper) and throttle background probes dynamically when `batteryPercent < 20%` or thermal throttling activates.
7. **Automated Verification**: Expand Vitest/Playwright E2E tests covering offline/reconnect queues, Firestore rules emulator tests, replay-attack rejection, and Android viewport snapshots.

---

## Data Persistence & Firestore Schema

Cloud-synced user state is stored in **Firebase Firestore** (project `peppy-hour-mxctm`, database `ai-studio-androidmeshbrows-f0ea97a1-8063-486a-8b8e-a17307bd3978`). All paths are strictly owner-scoped and validated by `firestore.rules` and `firebase-blueprint.json`:

- `/users/{userId}` — Non-PII preferences (`geoPrivacyMode`, `localMeshOptIn`, `psiphonActive`, `cloudflareActive`, `preferredModel`)
- `/users/{userId}/private/info` — PII-isolated email metadata
- `/users/{userId}/aiSessions/{sessionId}` — Multi-turn Gemini chat threads
- `/users/{userId}/aiSessions/{sessionId}/messages/{messageId}` — Individual messages (immutable)
- `/users/{userId}/savedRoutes/{routeId}` — Bookmarked URIs and preferred transport
- `/users/{userId}/auditSnapshots/{auditId}` — Coordinator routing audit snapshots
- `/users/{userId}/tunnelConfigs/{tunnelId}` — Saved Cloudflare Tunnel edge profiles

Local offline edge state (messages, outbox queue, relay pins, HTTP cache, FTS5 index) persists in embedded **SQLite** on the Node.js/Termux server (`server/db.ts`) and browser **IndexedDB** (`src/utils/offlineStore.ts`).

---

## Local Development

```bash
npm install
npm run dev
```

The full-stack Express + Vite server listens on `http://0.0.0.0:3000`.

### Environment Variables (`.env`)

```env
GEMINI_API_KEY=   # Server-side Gemini API key for Copilot & Live Voice
MESH_PSK=         # Optional pre-shared key for local UDP ChaCha20-Poly1305 frames
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start development server (`tsx server.ts`) on port `3000` |
| `npm run build` | Build frontend (`vite build`) and bundle server (`dist/server.cjs`) |
| `npm run start` | Run production bundle (`node dist/server.cjs`) |
| `npm run lint` | Type-check the TypeScript codebase (`tsc --noEmit`) |

### Bare-Metal Termux Setup (Android ARM64)

```bash
bash termux/setup-termux.sh
sv up meshbrowser
```

---

## Security Notes

- **Zero-Trust Firestore Rules**: Every collection defaults to deny and enforces `request.auth != null`, `email_verified == true` for writes, owner UID binding, strict key allowlists (`hasAll`/`hasOnly`), field size limits, and server timestamp integrity (`request.time`). Review and harden `firestore.rules` before broad public deployment.
- **No Exposed Secrets**: API keys stay strictly server-side behind `/api/*` and `/ws/live` proxy routes.
- **Redacted Diagnostics**: `/api/audit/bundle` exports `android-mesh-browser-runixlabs-diagnostics-redacted.json` with sensitive keys stripped and a SHA-256 tamper-evident chain.
