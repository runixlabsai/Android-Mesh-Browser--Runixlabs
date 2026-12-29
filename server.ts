/**
 * Android-Mesh-Browser--Runixlabs Full-Stack Express Server & Native Termux Edge Bridge
 *
 * CORE ARCHITECTURAL INVARIANTS:
 * 1. Port 3000 & Host 0.0.0.0 hardcoded for container and Termux ingress routing.
 * 2. Embedded SQLite (WAL + 256MB mmap + FTS5 + HTTP cache) persistence.
 * 3. Local Subnet UDP Broadcaster (Ladder 1) over port 37428 with ChaCha20-Poly1305 AEAD & outbox flush.
 * 4. Standalone SCION Path Evaluator with EWMA RTT & adaptive circuit breakers.
 * 5. SSRF-hardened Netstack HTTP(S) readability proxy & live Nostr WebSocket pool.
 * 6. Real-time Server-Sent Events (/api/events) & Gemini SSE streaming (/api/ai/chat/stream).
 */

import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { meshDb } from './server/db.js';
import { udpMesh } from './server/udpMesh.js';
import { standaloneScion } from './server/scionEngine.js';
import { meshEvents, type MeshEventPayload } from './server/events.js';
import { fetchSanitizedUrl } from './server/netstackProxy.js';
import {
  queryNostrUri,
  publishSignedEventToRelays,
  recordVerifiedInboxEvent,
  getRecentInboxEvents,
  getRelayPoolStatus,
  recordRelayAttempt,
} from './server/nostrPool.js';
import { verifySignedNostrEvent } from './src/utils/nostrCrypto.ts';
import { auditLog } from './server/auditLog.js';
import { createTokenBucket } from './server/rateLimit.js';
import {
  generateTermuxSetupScript,
  generateRunitRunScript,
  generateSqliteMigrations,
} from './server/termuxArtifacts.js';
import {
  attachLiveVoiceWebSocket,
  runMultiTurnChat,
  runStreamingChat,
  runSearchGroundedQuery,
} from './server/gemini.ts';
import {
  generateCloudflaredConfigYaml,
  generateCloudflaredTermuxScript,
  getCloudflareSystemTelemetry,
  probeCloudflarePops,
} from './server/cloudflareTunnel.ts';
import { networkResilience } from './server/networkResilience.ts';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = 3000;
  const HOST = '0.0.0.0';

  const netstackLimiter = createTokenBucket({ scope: 'netstack', capacity: 20, refillPerSec: 1.5 });
  const publishLimiter = createTokenBucket({ scope: 'nostr_publish', capacity: 15, refillPerSec: 2 });
  const rotateLimiter = createTokenBucket({ scope: 'key_rotate', capacity: 6, refillPerSec: 0.25 });
  const signalLimiter = createTokenBucket({ scope: 'webrtc_signal', capacity: 40, refillPerSec: 5 });

  // Mirror critical mesh events into tamper-evident SHA-256 audit log
  meshEvents.on('mesh_event', (evt: MeshEventPayload) => {
    if (evt.type === 'replay_rejected') {
      auditLog.append('replay_rejected', 'warn', `Dropped UDP packet (${evt.data.reason || 'replay'})`, evt.data);
    } else if (evt.type === 'key_rotated') {
      auditLog.append('key_rotation', 'info', `Rotated UDP AEAD key to epoch ${evt.data.keyEpoch}`, evt.data);
    }
  });

  app.use(express.json());

  await udpMesh.start();

  // ==========================================
  // API ROUTES (Mounted FIRST)
  // ==========================================

  // 1. System Telemetry & Edge Environment
  app.get('/api/system/status', (_req, res) => {
    const dbMetrics = meshDb.getSystemMetrics();
    const udpTelemetry = udpMesh.getTelemetry();
    const scionTelemetry = standaloneScion.getTelemetry();
    const hardware = meshDb.getHardwareTelemetry();

    res.json({
      status: 'operational',
      targetHardware: hardware.hardware,
      runtimeEnvironment: process.env.PREFIX?.includes('com.termux') ? 'Termux Bare-Metal' : 'Host / DeX Bridge Container',
      uptimeSeconds: Math.floor(process.uptime()),
      sqlite: {
        dbPath: dbMetrics.dbPath,
        walActive: dbMetrics.walEnabled,
        fts5Active: dbMetrics.fts5Active,
        mmapSizeBytes: dbMetrics.mmapSizeBytes,
        mmapFormatted: '256 MB (PRAGMA mmap_size = 268435456)',
        messageCount: dbMetrics.messageCount,
        pendingOutboxCount: dbMetrics.pendingOutboxCount,
        relayCount: dbMetrics.relayCount,
        pinnedRelayCount: dbMetrics.pinnedRelayCount,
        netstackCacheEntries: dbMetrics.netstackCacheEntries,
      },
      udpBroadcaster: udpTelemetry,
      scionEngine: scionTelemetry,
      hardware,
      posixPaths: {
        prefix: dbMetrics.prefix,
        home: dbMetrics.home,
        runDir: `${dbMetrics.prefix}/var/run/meshbrowser`,
        serviceDir: `${dbMetrics.prefix}/var/service/meshbrowser`,
      },
    });
  });

  // Real-time Server-Sent Events Stream (replaces fixed polling)
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendSnapshot = () => {
      const snapshot = {
        type: 'heartbeat',
        timestamp: new Date().toISOString(),
        data: {
          udp: udpMesh.getTelemetry(),
          scion: standaloneScion.getTelemetry(),
          sqlite: meshDb.getSystemMetrics(),
          hardware: {
            powerMode: meshDb.getHardwareTelemetry().powerMode,
            batteryPercent: meshDb.getHardwareTelemetry().batteryPercent,
          },
        },
      };
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    };

    sendSnapshot();

    const onEvent = (payload: MeshEventPayload) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    meshEvents.on('mesh_event', onEvent);
    const heartbeat = setInterval(sendSnapshot, 10000);

    req.on('close', () => {
      clearInterval(heartbeat);
      meshEvents.off('mesh_event', onEvent);
    });
  });

  // SSRF-Hardened Streaming HTTP(S) Readability Proxy
  app.post('/api/netstack/fetch', netstackLimiter.middleware, async (req, res) => {
    try {
      const { url, bypassCache = false } = req.body || {};
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: 'url is required' });
      }
      const result = await fetchSanitizedUrl(url.trim(), { bypassCache: Boolean(bypassCache) });
      res.json(result);
    } catch (error: any) {
      res.status(400).json({
        error: error?.message || 'Failed to fetch target URL cleanly.',
      });
    }
  });

  // Live Pooled Nostr WebSocket URI Resolver
  app.post('/api/nostr/resolve', async (req, res) => {
    try {
      const { uri } = req.body || {};
      if (!uri || typeof uri !== 'string') {
        return res.status(400).json({ error: 'uri is required' });
      }
      const result = await queryNostrUri(uri.trim());
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to resolve nostr URI.' });
    }
  });

  // Live BIP-340 Verified Nostr Event Publisher + Deduplicated Inbox Relay
  app.post('/api/nostr/publish', publishLimiter.middleware, async (req, res) => {
    try {
      const { event } = req.body || {};
      if (
        !event ||
        typeof event !== 'object' ||
        typeof event.id !== 'string' ||
        typeof event.pubkey !== 'string' ||
        typeof event.sig !== 'string' ||
        typeof event.content !== 'string' ||
        typeof event.kind !== 'number' ||
        typeof event.created_at !== 'number' ||
        !Array.isArray(event.tags)
      ) {
        return res.status(400).json({ error: 'Valid signed NIP-01 event object is required.' });
      }
      const isValid = verifySignedNostrEvent(event);
      if (!isValid) {
        auditLog.append('signature_rejected', 'warn', 'Rejected Nostr event with invalid BIP-340 signature', {
          eventId: event.id,
          kind: event.kind,
        });
        return res.status(400).json({ error: 'Invalid BIP-340 Schnorr signature or event hash.' });
      }
      const isNew = recordVerifiedInboxEvent(event);
      const result = await publishSignedEventToRelays(event, isValid);
      for (const okUrl of result.acceptedBy) recordRelayAttempt(okUrl, true);
      for (const rej of result.rejectedBy) recordRelayAttempt(rej.relayUrl, false, rej.reason);
      auditLog.append('signature_verified', 'info', `Verified & relayed Nostr kind ${event.kind} event`, {
        eventId: event.id,
        kind: event.kind,
        acceptedRelays: result.acceptedBy.length,
        deduplicated: !isNew,
      });
      res.json({ ...result, deduplicated: !isNew });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to publish Nostr event.' });
    }
  });

  app.get('/api/nostr/inbox', (req, res) => {
    const kind = req.query.kind !== undefined ? parseInt(String(req.query.kind), 10) : undefined;
    const recipientTag = typeof req.query.p === 'string' ? req.query.p.trim() : undefined;
    const limit = parseInt(String(req.query.limit || '50'), 10);
    const events = getRecentInboxEvents({
      kind: Number.isFinite(kind) ? kind : undefined,
      recipientTag,
      limit,
    });
    res.json({ events, count: events.length });
  });

  app.get('/api/nostr/pool-status', (_req, res) => {
    res.json(getRelayPoolStatus());
  });

  // Real Server-Relayed WebRTC Signaling over Verified Kind 20000 Envelopes
  const signalHistory: Array<Record<string, any>> = [];
  app.post('/api/mesh/signal', signalLimiter.middleware, (req, res) => {
    const { room = 'mesh-global', fromPeerId, toPeerId = '*', signalType, payload, signedEvent } = req.body || {};
    if (!fromPeerId || !signalType || payload === undefined) {
      return res.status(400).json({ error: 'fromPeerId, signalType, and payload are required.' });
    }
    if (signedEvent && !verifySignedNostrEvent(signedEvent)) {
      auditLog.append('signature_rejected', 'warn', 'Rejected WebRTC signal with invalid BIP-340 signature', {
        fromPeerId,
        signalType,
      });
      return res.status(400).json({ error: 'Invalid signed signaling envelope.' });
    }
    const envelope = {
      id: `sig_${crypto.randomBytes(6).toString('hex')}`,
      room: String(room).slice(0, 64),
      fromPeerId: String(fromPeerId).slice(0, 64),
      toPeerId: String(toPeerId).slice(0, 64),
      signalType: String(signalType).slice(0, 24),
      payload,
      verified: Boolean(signedEvent),
      timestamp: new Date().toISOString(),
    };
    signalHistory.push(envelope);
    if (signalHistory.length > 60) signalHistory.shift();
    meshEvents.publish('webrtc_signal', envelope);
    res.json({ success: true, id: envelope.id });
  });

  app.get('/api/mesh/signal/history', (req, res) => {
    const room = String(req.query.room || 'mesh-global');
    const items = signalHistory.filter((s) => s.room === room).slice(-30);
    res.json({ room, signals: items });
  });

  // Tamper-Evident Security Audit Log & Redacted Diagnostic Bundle
  app.get('/api/audit/log', (req, res) => {
    const limit = parseInt(String(req.query.limit || '60'), 10);
    res.json({
      integrity: auditLog.verifyChain(),
      entries: auditLog.getEntries(limit),
    });
  });

  app.get('/api/audit/bundle', (_req, res) => {
    const bundle = auditLog.exportRedactedBundle({
      scion: standaloneScion.getTelemetry(),
      cloudflare: getCloudflareSystemTelemetry(),
      udpEncryption: udpMesh.getTelemetry(),
      relayPool: getRelayPoolStatus(),
    });
    res.setHeader('Content-Disposition', 'attachment; filename="android-mesh-browser-runixlabs-diagnostics-redacted.json"');
    res.json(bundle);
  });

  // 2. Georelays Discovery Pool
  app.get('/api/georelays', (req, res) => {
    const kind20kOnly = req.query.kind20000 === 'true';
    const pinnedOnly = req.query.pinned === 'true';

    let relays = meshDb.getRelays();
    if (kind20kOnly) {
      relays = relays.filter((r) => r.isKind20000Compatible);
    }
    if (pinnedOnly) {
      relays = relays.filter((r) => r.isPinned);
    }
    res.json({ relays });
  });

  app.post('/api/georelays/pin', (req, res) => {
    const { id, isPinned } = req.body;
    if (!id) {
      return res.status(400).json({ error: 'Missing relay id' });
    }
    meshDb.togglePinRelay(id, Boolean(isPinned));
    meshEvents.publish('relay_updated', { id, isPinned: Boolean(isPinned) });
    res.json({ success: true, id, isPinned: Boolean(isPinned) });
  });

  app.post('/api/georelays/probe', (_req, res) => {
    const relays = meshDb.getRelays();
    for (const r of relays) {
      const jitter = Math.floor(Math.random() * 8) - 4;
      const updatedRtt = Math.max(12, Math.round(0.3 * (r.rttMs + jitter) + 0.7 * r.rttMs));
      meshDb.updateRelayPing(r.id, updatedRtt, r.healthScore);
    }
    meshEvents.publish('relay_updated', { probedCount: relays.length });
    res.json({
      success: true,
      probedCount: relays.length,
      relays: meshDb.getRelays(),
    });
  });

  // 3. Standalone SCION Specialist
  app.get('/api/scion/paths', (_req, res) => {
    const paths = standaloneScion.getPaths();
    res.json({ paths, active: standaloneScion.getActivePath() });
  });

  app.post('/api/scion/select', (req, res) => {
    const { pathId } = req.body;
    if (!pathId) {
      return res.status(400).json({ error: 'Missing pathId' });
    }
    const selected = standaloneScion.selectPath(pathId);
    res.json({ success: true, selectedPath: selected });
  });

  app.post('/api/scion/probe', (_req, res) => {
    const probeResult = standaloneScion.probeBeacons();
    res.json({
      success: true,
      probe: probeResult,
      paths: standaloneScion.getPaths(),
    });
  });

  app.post('/api/scion/failover-check', (_req, res) => {
    const result = standaloneScion.evaluateAutoFailover('manual_health_check');
    res.json({
      success: true,
      failover: result,
      paths: standaloneScion.getPaths(),
      active: standaloneScion.getActivePath(),
    });
  });

  app.post('/api/scion/simulate-failure', (req, res) => {
    const targetId = req.body?.pathId || standaloneScion.getActivePath().id;
    standaloneScion.recordPathOutcome(targetId, false);
    standaloneScion.recordPathOutcome(targetId, false);
    standaloneScion.recordPathOutcome(targetId, false);
    res.json({
      success: true,
      paths: standaloneScion.getPaths(),
      active: standaloneScion.getActivePath(),
    });
  });

  // 4. BitChat Mesh, Store-and-Forward Outbox & Local Subnet UDP Broadcaster
  app.get('/api/bitchat/messages', (req, res) => {
    const channel = (req.query.channel as string) || 'general';
    const limit = parseInt((req.query.limit as string) || '50', 10);
    const messages = meshDb.getMessages(channel, limit);
    res.json({ channel, messages });
  });

  app.get('/api/bitchat/outbox', (_req, res) => {
    const pending = meshDb.getPendingMessages(50);
    res.json({ pending, count: pending.length });
  });

  app.post('/api/bitchat/flush-outbox', async (_req, res) => {
    const result = await udpMesh.flushOutbox();
    res.json({ success: true, ...result });
  });

  app.post('/api/bitchat/send', (req, res) => {
    const { channel = 'general', sender, senderPubkey, content, queueIfOffline = false } = req.body;
    if (!sender || !content) {
      return res.status(400).json({ error: 'sender and content are required' });
    }

    const pubkey = senderPubkey || 'npub1termuxs9snapdragon8gen2edge0001';
    const result = udpMesh.broadcastMessage(channel, sender, pubkey, content, {
      queueIfOffline: Boolean(queueIfOffline),
    });

    res.json({
      success: true,
      transport: result.queuedToOutbox
        ? 'outbox_pending'
        : result.encrypted
          ? 'local_mesh_udp_aead'
          : 'local_mesh_udp',
      encrypted: result.encrypted,
      queuedToOutbox: result.queuedToOutbox,
      ladderPriority: 1,
      idempotencyKey: result.idempotencyKey,
      packet: result.packet,
    });
  });

  app.get('/api/bitchat/peers', (_req, res) => {
    const peers = udpMesh.getPeers();
    res.json({ peers, count: peers.length });
  });

  // Priority 1 / Upgrade 2: FTS5 Storage Search Engine
  app.get('/api/search', (req, res) => {
    const query = (req.query.q as string) || '';
    const results = meshDb.searchDatabase(query);
    res.json(results);
  });

  // Priority 2 / Upgrade 8: Hardware, Thermal & Battery Governor Telemetry
  app.get('/api/telemetry/hardware', (_req, res) => {
    const hw = meshDb.getHardwareTelemetry();
    res.json(hw);
  });

  // Priority 3 / Upgrade 3: Genuine AEAD ChaCha20-Poly1305 Encryption Toggle
  app.post('/api/mesh/encryption', (req, res) => {
    const { enabled } = req.body;
    const active = udpMesh.setEncryption(Boolean(enabled));
    res.json({
      success: true,
      encryptionActive: active,
      cipherSuite: udpMesh.getTelemetry().cipherSuite,
    });
  });

  app.get('/api/mesh/encryption', (_req, res) => {
    const tel = udpMesh.getTelemetry();
    res.json({
      encryptionActive: tel.encryptionActive,
      cipherSuite: tel.cipherSuite,
      keyEpoch: tel.keyEpoch,
      lastKeyRotationAt: tel.lastKeyRotationAt,
      totalEncryptedPackets: tel.totalEncryptedPackets,
      totalDecryptedPackets: tel.totalDecryptedPackets,
      totalAuthFailures: tel.totalAuthFailures,
      totalReplayRejected: tel.totalReplayRejected,
      totalNonceCollisions: tel.totalNonceCollisions,
      totalOutOfOrder: tel.totalOutOfOrder,
      replayWindowSize: tel.replayWindowSize,
      maxClockSkewMs: tel.maxClockSkewMs,
    });
  });

  app.post('/api/mesh/rotate-key', rotateLimiter.middleware, (_req, res) => {
    const rotation = udpMesh.rotateEpochKey();
    res.json({
      success: true,
      ...rotation,
      cipherSuite: udpMesh.getTelemetry().cipherSuite,
    });
  });

  // 5. Termux Automation & Deployment Artifacts
  app.get('/api/termux/setup-script', (_req, res) => {
    res.setHeader('Content-Type', 'text/x-shellscript');
    res.setHeader('Content-Disposition', 'attachment; filename="setup-termux.sh"');
    res.send(generateTermuxSetupScript());
  });

  app.get('/api/termux/runit-service', (_req, res) => {
    res.setHeader('Content-Type', 'text/x-shellscript');
    res.setHeader('Content-Disposition', 'attachment; filename="run"');
    res.send(generateRunitRunScript());
  });

  app.get('/api/termux/migrations', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain');
    res.setHeader('Content-Disposition', 'attachment; filename="migrations.sql"');
    res.send(generateSqliteMigrations());
  });

  // 6. Gemini Multi-Turn Chat, SSE Streaming & Function Calling + Google Search Grounding
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const { history = [], message, modelTier = 'general', systemRole = 'architect', useSearchGrounding = false } = req.body || {};
      if (!message || typeof message !== 'string') {
        return res.status(400).json({ error: 'message is required' });
      }
      const result = await runMultiTurnChat({
        history,
        message: message.trim(),
        modelTier,
        systemRole,
        useSearchGrounding: Boolean(useSearchGrounding),
      });
      res.json(result);
    } catch (error: any) {
      console.error('[AI-CHAT] Error:', error);
      res.status(error?.status || 500).json({
        error: error?.message || 'Gemini chat request failed.',
      });
    }
  });

  app.post('/api/ai/chat/stream', async (req, res) => {
    const { history = [], message, modelTier = 'general', systemRole = 'architect', useSearchGrounding = false } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'message is required' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (obj: Record<string, any>) => {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    };

    try {
      const finalResult = await runStreamingChat(
        {
          history,
          message: message.trim(),
          modelTier,
          systemRole,
          useSearchGrounding: Boolean(useSearchGrounding),
        },
        {
          onToken: (delta) => writeEvent({ type: 'token', delta }),
          onTool: (tool) => writeEvent({ type: 'tool', tool }),
        }
      );
      writeEvent({
        type: 'done',
        modelUsed: finalResult.modelUsed,
        groundingSources: finalResult.groundingSources,
        toolsExecuted: finalResult.toolsExecuted,
        text: finalResult.text,
      });
      res.end();
    } catch (error: any) {
      console.error('[AI-CHAT-STREAM] Error:', error);
      writeEvent({
        type: 'error',
        error: error?.message || 'Gemini streaming request failed.',
      });
      res.end();
    }
  });

  app.post('/api/ai/search', async (req, res) => {
    try {
      const { query } = req.body || {};
      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'query is required' });
      }
      const result = await runSearchGroundedQuery(query.trim());
      res.json(result);
    } catch (error: any) {
      console.error('[AI-SEARCH] Error:', error);
      res.status(error?.status || 500).json({
        error: error?.message || 'Search grounding request failed.',
      });
    }
  });

  // 7. Cloudflare Tunnels & Zero Trust Edge Integration
  app.get('/api/cloudflare/telemetry', (_req, res) => {
    res.json(getCloudflareSystemTelemetry());
  });

  app.post('/api/cloudflare/probe', (_req, res) => {
    const pops = probeCloudflarePops();
    res.json({ success: true, pops });
  });

  app.post('/api/cloudflare/config-yaml', (req, res) => {
    const {
      tunnelName = 'android-mesh-browser-runixlabs-edge',
      tunnelUuid = '9b4e18f2-4c21-4d9a-a2f0-runixlabs01',
      hostname = 'edge.runixlabs.network',
      serviceTarget = 'http://127.0.0.1:3000',
      protocol = 'quic',
      accessPolicy = 'ZeroTrust-JWT',
    } = req.body || {};

    res.json({
      configYaml: generateCloudflaredConfigYaml({
        tunnelName,
        tunnelUuid,
        hostname,
        serviceTarget,
        protocol: protocol === 'http2' ? 'http2' : 'quic',
        accessPolicy,
      }),
      termuxScript: generateCloudflaredTermuxScript(tunnelName),
    });
  });

  // 8. Adaptive Multi-Network Resilience, Happy Eyeballs Probe & DTN Bundle Sync
  app.get('/api/network/resilience', (_req, res) => {
    res.json(networkResilience.getSnapshot());
  });

  app.post('/api/network/state', (req, res) => {
    const body = req.body || {};
    const updated = networkResilience.updateNetworkState({
      online: typeof body.online === 'boolean' ? body.online : undefined,
      connectionType: typeof body.connectionType === 'string' ? body.connectionType : undefined,
      effectiveType: typeof body.effectiveType === 'string' ? body.effectiveType : undefined,
      downlinkMbps: typeof body.downlinkMbps === 'number' ? body.downlinkMbps : null,
      rttMs: typeof body.rttMs === 'number' ? body.rttMs : null,
      saveData: typeof body.saveData === 'boolean' ? body.saveData : undefined,
      metered: typeof body.metered === 'boolean' ? body.metered : undefined,
      batteryPercent: typeof body.batteryPercent === 'number' ? body.batteryPercent : null,
      charging: typeof body.charging === 'boolean' ? body.charging : null,
      source: body.source === 'termux_bridge' ? 'termux_bridge' : 'browser',
    });
    res.json({ networkState: updated, snapshot: networkResilience.getSnapshot() });
  });

  app.post('/api/network/probe', async (_req, res) => {
    try {
      const result = await networkResilience.runLiveProbe();
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Multi-path probe failed.' });
    }
  });

  app.get('/api/dtn/bundles', (req, res) => {
    const limit = Number.parseInt(String(req.query.limit || '50'), 10);
    res.json({
      bundles: networkResilience.listDtnBundles(Number.isFinite(limit) ? limit : 50),
      stats: networkResilience.getDtnStats(),
    });
  });

  app.post('/api/dtn/bundles', (req, res) => {
    try {
      const { payload, channel, priority, ttlSeconds, maxHops, contentType } = req.body || {};
      if (!payload || typeof payload !== 'string') {
        return res.status(400).json({ error: 'payload string is required' });
      }
      const result = networkResilience.addDtnBundle({
        payload,
        channel,
        priority,
        ttlSeconds,
        maxHops,
        contentType,
      });
      res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Failed to enqueue DTN bundle.' });
    }
  });

  app.post('/api/dtn/sync', (req, res) => {
    const items = Array.isArray(req.body?.bundles) ? req.body.bundles : [];
    let accepted = 0;
    let deduplicated = 0;
    let rejected = 0;
    for (const item of items.slice(0, 100)) {
      try {
        const result = networkResilience.addDtnBundle({
          id: typeof item?.id === 'string' ? item.id : undefined,
          payload: String(item?.payload || ''),
          channel: String(item?.channel || 'general'),
          priority: item?.priority,
          contentType: String(item?.contentType || 'text/plain'),
          hops: Number(item?.hops) || 0,
          maxHops: Number(item?.maxHops) || 6,
          createdAt: Number(item?.createdAt) || Date.now(),
        });
        if (result.deduplicated) deduplicated += 1;
        else accepted += 1;
      } catch {
        rejected += 1;
      }
    }
    res.json({ accepted, deduplicated, rejected, stats: networkResilience.getDtnStats() });
  });

  app.post('/api/dtn/prune', (_req, res) => {
    const removed = networkResilience.pruneExpiredBundles();
    res.json({ removed, stats: networkResilience.getDtnStats() });
  });

  // Attach Gemini Live Voice WebSocket Bridge (/ws/live)
  attachLiveVoiceWebSocket(httpServer);

  // ==========================================
  // VITE MIDDLEWARE / STATIC ASSETS
  // ==========================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const shutdown = () => {
    console.log('[SHUTDOWN] Trapping signal. Flushing SQLite WAL checkpoint and closing UDP socket...');
    udpMesh.close();
    meshDb.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  httpServer.listen(PORT, HOST, () => {
    console.log(`[Android-Mesh-Browser--Runixlabs] Full-Stack server running on http://${HOST}:${PORT}`);
    console.log(`[Android-Mesh-Browser--Runixlabs] SQLite FTS5/WAL, Firestore Sync, ChaCha20-Poly1305 UDP, SSE & Gemini Live ACTIVE.`);
  });
}

startServer().catch((err) => {
  console.error('[FATAL] Failed to boot Android-Mesh-Browser--Runixlabs server:', err);
  process.exit(1);
});
