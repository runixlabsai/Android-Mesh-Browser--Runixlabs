import {
  CoordinatorPlan,
  ProtocolScheme,
  TransportType,
  AgentBid,
  BrowserSessionState,
  GeoRelay,
  ScionPath
} from '../types/meshbrowser';
import { INITIAL_GEO_RELAYS, INITIAL_SCION_PATHS, INITIAL_LOCAL_MESH_PEERS } from '../data/seedData';
import { scionService } from './scion';
import { georelaysService } from './georelays';

export class DeterministicCoordinator {
  /**
   * Evaluates a URI and produces a deterministic CoordinatorPlan
   * based on advertised capabilities, SCION path scoring, GeoRelay bias,
   * privacy settings, and transport fallback ladders.
   */
  public generatePlan(uri: string, session: BrowserSessionState): CoordinatorPlan {
    const scheme = this.parseScheme(uri);
    const bids: AgentBid[] = [];
    const executionTrace: CoordinatorPlan['executionTrace'] = [];

    const startTime = Date.now();
    executionTrace.push({
      step: 'URI_PARSING',
      agent: 'meshbrowser/agent',
      durationMs: 1.2,
      status: 'ok',
      detail: `Parsed input URI "${uri}" with resolved scheme [${scheme}].`
    });

    // 1. Web Agent Bid
    if (scheme === 'http' || scheme === 'https') {
      const isHttps = scheme === 'https';
      bids.push({
        agentName: 'meshbrowser/netstack (WebAgent)',
        specialization: 'web',
        score: isHttps ? 96 : 82,
        confidence: 0.99,
        recommendedTransport: session.psiphonActive
          ? 'psiphon_tunnel'
          : session.cloudflareActive
            ? 'cloudflare_tunnel'
            : 'scion_multipath',
        rationale: `Standard HTTP(S) protocol semantics requested. Egress can be routed via SCION multipath, Cloudflare QUIC Tunnel, or Psiphon tunnel.`,
        warnings: !isHttps ? ['Insecure plain HTTP requested; plaintext transit vulnerability.'] : undefined,
        estimatedLatencyMs: session.psiphonActive ? 65 : session.cloudflareActive ? 12 : 18,
        proposedSteps: [
          'SCION path discovery & Cloudflare Zero-Trust PoP evaluation',
          session.psiphonActive
            ? 'Psiphon SOCKS5 proxy handshake'
            : session.cloudflareActive
              ? 'cloudflared QUIC Anycast tunnel encapsulation'
              : 'Standard TLS 1.3 socket dial',
          'HTTP GET / HEAD execution with concurrency limits',
          'Sanitized text extraction & readability stream'
        ]
      });
    } else {
      bids.push({
        agentName: 'meshbrowser/netstack (WebAgent)',
        specialization: 'web',
        score: 10,
        confidence: 0.1,
        recommendedTransport: 'direct_ip',
        rationale: `Not an HTTP/HTTPS scheme; can only act as secondary transport bridge if needed.`,
        estimatedLatencyMs: 999,
        proposedSteps: []
      });
    }

    // 2. SCION Agent Bid (Routing Specialist)
    // SCION acts as an underlay path specialist for all IP-based schemes
    const eligibleForScion = scheme === 'http' || scheme === 'https' || scheme === 'nostr' || scheme === 'bitchat';
    const activeScionPath: ScionPath = scionService.getSelectedPath() || INITIAL_SCION_PATHS[0];
    
    bids.push({
      agentName: 'meshbrowser/scion (ScionAgent)',
      specialization: 'scion',
      score: eligibleForScion ? 94 : 20,
      confidence: 0.95,
      recommendedTransport: 'scion_multipath',
      rationale: `Evaluated 3 authenticated ISD-AS paths. Best path: ${activeScionPath.isdAs} (hops: ${activeScionPath.hops.length}, latency: ${activeScionPath.latencyMs}ms, MTU: ${activeScionPath.mtu}).`,
      estimatedLatencyMs: activeScionPath.latencyMs,
      proposedSteps: [
        `Control-plane beacon check on ISD 17`,
        `Cryptographic Hop Field validation`,
        `Assigning path score ${activeScionPath.score}/100 to packet header`,
        `Handing authenticated path descriptor to protocol specialist`
      ]
    });

    executionTrace.push({
      step: 'SCION_PATH_EVALUATION',
      agent: 'meshbrowser/scion',
      durationMs: 3.4,
      status: 'ok',
      detail: `Selected path ${activeScionPath.id} (${activeScionPath.latencyMs}ms) via ${activeScionPath.hops[0]}`
    });

    // 3. GeoRelays Agent Bid
    const biasedRelays = this.selectBiasedRelays(session, scheme);
    const bestRelay = biasedRelays[0];

    bids.push({
      agentName: 'meshbrowser/georelays (GeoRelayAgent)',
      specialization: 'georelays',
      score: scheme === 'nostr' || scheme === 'bitchat' ? 95 : 60,
      confidence: 0.92,
      recommendedTransport: 'nostr_relay_websocket',
      rationale: `Biased relay pool against ${session.geoPrivacyMode} privacy profile. Selected ${bestRelay.name} (${bestRelay.city}, ${bestRelay.country}) with RTT ${bestRelay.rttMs}ms, Kind 20000=${bestRelay.isKind20000Compatible}.`,
      estimatedLatencyMs: bestRelay.rttMs,
      proposedSteps: [
        `Load Georelays JSON/CSV cache`,
        `Apply user privacy filter: ${session.geoPrivacyMode}`,
        `Prioritize pinned relays and low-RTT nodes`,
        `Provide top ${biasedRelays.length} active relay endpoints to transport pool`
      ]
    });

    executionTrace.push({
      step: 'GEORELAY_BIAS_SCORING',
      agent: 'meshbrowser/georelays',
      durationMs: 2.1,
      status: 'ok',
      detail: `Biased top relay: ${bestRelay.url} (${bestRelay.city}, ${bestRelay.rttMs}ms, Health: ${bestRelay.healthScore})`
    });

    // 4. Nostr Agent Bid
    if (scheme === 'nostr') {
      bids.push({
        agentName: 'meshbrowser/nostr (NostrAgent)',
        specialization: 'nostr',
        score: 98,
        confidence: 0.98,
        recommendedTransport: 'nostr_relay_websocket',
        rationale: `NIP-19 / NIP-21 URI target identified. Querying relay pool with cryptographic signature verification.`,
        estimatedLatencyMs: bestRelay.rttMs + 10,
        proposedSteps: [
          'Decode bech32 prefix (npub/nevent/note/naddr)',
          `Query relay pool [${biasedRelays.map(r => r.url).join(', ')}]`,
          'Perform NIP-01 / NIP-05 profile verification',
          'Stream event payload to Sanitized Text Renderer'
        ]
      });
    } else {
      bids.push({
        agentName: 'meshbrowser/nostr (NostrAgent)',
        specialization: 'nostr',
        score: scheme === 'bitchat' ? 85 : 15,
        confidence: 0.5,
        recommendedTransport: 'nostr_relay_websocket',
        rationale: scheme === 'bitchat' 
          ? `Acts as secondary fallback transport (Kind 20000 ephemeral events) when local mesh hops fail.`
          : `Inactive for non-Nostr scheme.`,
        estimatedLatencyMs: 120,
        proposedSteps: []
      });
    }

    // 5. BitChat Agent Bid
    if (scheme === 'bitchat') {
      const peersAvailable = session.localMeshOptIn && INITIAL_LOCAL_MESH_PEERS.length > 0;
      const primaryTransport: TransportType = peersAvailable ? 'local_mesh_ble' : 'nostr_relay_websocket';
      
      bids.push({
        agentName: 'meshbrowser/bitchat (BitChatAgent)',
        specialization: 'bitchat',
        score: 99,
        confidence: 0.99,
        recommendedTransport: primaryTransport,
        rationale: `BitChat URI resolved. Preference hierarchy: [1. Local Mesh BLE/WiFi] -> [2. Nostr Kind 20000 Relay] -> [3. nostr-rest bridge]. Local mesh opt-in: ${session.localMeshOptIn ? 'ENABLED' : 'OPT-IN REQUIRED'}.`,
        warnings: !session.localMeshOptIn ? ['Local mesh discovery is disabled (privacy safe); routing via Kind 20000 Nostr fallback.'] : undefined,
        estimatedLatencyMs: peersAvailable ? 8 : (bestRelay.rttMs + 15),
        proposedSteps: [
          'Parse channel or peer target',
          session.localMeshOptIn ? 'Check active BLE / WiFi-Direct mesh neighbors' : 'Bypass local mesh discovery (privacy preference)',
          peersAvailable ? 'Direct broadcast over local mesh radio' : `Fallback: publish Kind 20000 ephemeral event to ${bestRelay.url}`,
          'Update local BitChat channel state'
        ]
      });
    } else {
      bids.push({
        agentName: 'meshbrowser/bitchat (BitChatAgent)',
        specialization: 'bitchat',
        score: 5,
        confidence: 0.05,
        recommendedTransport: 'local_mesh_ble',
        rationale: `Inactive for non-BitChat scheme.`,
        estimatedLatencyMs: 999,
        proposedSteps: []
      });
    }

    // 6. Sanitized Text Render Agent Bid
    bids.push({
      agentName: 'meshbrowser/browser (TextRenderAgent)',
      specialization: 'render',
      score: 90,
      confidence: 0.95,
      recommendedTransport: 'direct_ip',
      rationale: `High-speed terminal text extractor. Strips JavaScript, stylesheets, tracker beacons, and DOM clutter; streams Markdown & ANSI tokens.`,
      estimatedLatencyMs: 2,
      proposedSteps: [
        'Sanitize HTML/XML payload buffer',
        'Extract semantic title, headings, readable paragraphs',
        'Emit colored terminal stream with zero rendering lag'
      ]
    });

    // Deterministic Coordinator Decision Logic:
    let primaryAgent = 'meshbrowser/netstack (WebAgent)';
    let selectedTransport: TransportType = 'scion_multipath';
    const fallbackTransportLadder: TransportType[] = [];

    if (scheme === 'http' || scheme === 'https') {
      primaryAgent = 'meshbrowser/netstack (WebAgent)';
      if (session.psiphonActive) {
        selectedTransport = 'psiphon_tunnel';
        fallbackTransportLadder.push('cloudflare_tunnel', 'scion_multipath', 'direct_ip');
      } else if (session.cloudflareActive) {
        selectedTransport = 'cloudflare_tunnel';
        fallbackTransportLadder.push('scion_multipath', 'psiphon_tunnel', 'direct_ip');
      } else {
        selectedTransport = 'scion_multipath';
        fallbackTransportLadder.push('cloudflare_tunnel', 'direct_ip', 'psiphon_tunnel');
      }
    } else if (scheme === 'nostr') {
      primaryAgent = 'meshbrowser/nostr (NostrAgent)';
      selectedTransport = 'nostr_relay_websocket';
      fallbackTransportLadder.push('nostr_rest_bridge', 'scion_multipath');
    } else if (scheme === 'bitchat') {
      primaryAgent = 'meshbrowser/bitchat (BitChatAgent)';
      if (session.localMeshOptIn && INITIAL_LOCAL_MESH_PEERS.length > 0) {
        selectedTransport = 'local_mesh_ble';
        fallbackTransportLadder.push('nostr_relay_websocket', 'nostr_rest_bridge');
      } else {
        selectedTransport = 'nostr_relay_websocket';
        fallbackTransportLadder.push('nostr_rest_bridge');
      }
    } else {
      primaryAgent = 'meshbrowser/browser (BrowserEngine)';
      selectedTransport = 'direct_ip';
    }

    executionTrace.push({
      step: 'COORDINATOR_ARBITRATION',
      agent: 'meshbrowser/agent',
      durationMs: 0.9,
      status: 'ok',
      detail: `Arbitration resolved: Primary specialist [${primaryAgent}], selected transport [${selectedTransport}], fallback ladder: [${fallbackTransportLadder.join(' -> ')}]`
    });

    const topBid = bids.reduce((prev, curr) => (curr.score > prev.score ? curr : prev), bids[0]);

    return {
      id: `plan_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      targetUri: uri,
      parsedScheme: scheme,
      timestamp: new Date().toLocaleTimeString(),
      primaryAgent,
      selectedTransport,
      fallbackTransportLadder,
      scionPath: activeScionPath,
      selectedRelays: biasedRelays.slice(0, 3),
      bids,
      overallScore: Math.round(topBid.score),
      securityChecks: {
        ephemeralIdentityUsed: session.userKeyPair.isEphemeral,
        localMeshOptInConfirmed: session.localMeshOptIn,
        geoPrivacyEnforced: session.geoPrivacyMode,
        sanitizedTextRendering: true,
        psiphonTunneled: session.psiphonActive,
        cloudflareTunneled: session.cloudflareActive,
      },
      executionTrace
    };
  }

  public parseScheme(rawUri: string): ProtocolScheme {
    const trimmed = rawUri.trim().toLowerCase();
    if (trimmed.startsWith('nostr:')) return 'nostr';
    if (trimmed.startsWith('bitchat:')) return 'bitchat';
    if (trimmed.startsWith('http://')) return 'http';
    if (trimmed.startsWith('https://')) return 'https';
    if (trimmed.startsWith('open ') || trimmed.startsWith('goto ')) {
      const target = trimmed.replace(/^(open|goto)\s+/, '');
      return this.parseScheme(target);
    }
    // internal commands like help, bookmarks, history, scion, geo, etc.
    return 'internal';
  }

  /**
   * Biases relays according to GeoRelay rules:
   * 1. Pinned relays first.
   * 2. If geo privacy is 'pinned_only', only use pinned relays.
   * 3. Filter by Kind 20000 compatibility if scheme is bitchat.
   * 4. Sort by health and low RTT.
   */
  public selectBiasedRelays(session: BrowserSessionState, scheme: ProtocolScheme): GeoRelay[] {
    const liveRelays = georelaysService.getRelays();
    let pool = liveRelays.length > 0 ? [...liveRelays] : [...INITIAL_GEO_RELAYS];

    // Mark pinned
    pool = pool.map(relay => ({
      ...relay,
      isPinned: session.pinnedRelayIds.includes(relay.id) || relay.isPinned
    }));

    if (session.geoPrivacyMode === 'pinned_only') {
      const pinned = pool.filter(r => r.isPinned);
      return pinned.length > 0 ? pinned : pool.slice(0, 1);
    }

    // If BitChat, prefer Kind 20000 compatible relays
    if (scheme === 'bitchat') {
      pool.sort((a, b) => {
        if (a.isKind20000Compatible && !b.isKind20000Compatible) return -1;
        if (!a.isKind20000Compatible && b.isKind20000Compatible) return 1;
        return a.rttMs - b.rttMs;
      });
    } else {
      // General scoring: pinned first, then composite score = healthScore*2 - rttMs
      pool.sort((a, b) => {
        if (a.isPinned && !b.isPinned) return -1;
        if (!a.isPinned && b.isPinned) return 1;
        const scoreA = (a.healthScore * 1.5) - (a.rttMs * 0.4);
        const scoreB = (b.healthScore * 1.5) - (b.rttMs * 0.4);
        return scoreB - scoreA;
      });
    }

    return pool;
  }
}

export const coordinatorService = new DeterministicCoordinator();
