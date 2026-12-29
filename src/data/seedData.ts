import { GeoRelay, ScionPath, MeshPeer, BitChatMessage, NostrProfile, NostrEvent, BrowserBookmark } from '../types/meshbrowser';

export const INITIAL_GEO_RELAYS: GeoRelay[] = [
  {
    id: 'relay-fra-1',
    url: 'wss://relay.damus.io',
    name: 'Damus Global Frankfurt',
    country: 'DE',
    city: 'Frankfurt',
    lat: 50.1109,
    lng: 8.6821,
    rttMs: 18,
    healthScore: 98,
    isKind20000Compatible: true,
    isNostrRestBridge: true,
    activeConnections: 1420,
    lastChecked: '1s ago',
  },
  {
    id: 'relay-ams-1',
    url: 'wss://nos.lol',
    name: 'NosLol Amsterdam Node',
    country: 'NL',
    city: 'Amsterdam',
    lat: 52.3676,
    lng: 4.9041,
    rttMs: 24,
    healthScore: 96,
    isKind20000Compatible: true,
    isNostrRestBridge: false,
    activeConnections: 980,
    lastChecked: '3s ago',
  },
  {
    id: 'relay-zur-scion',
    url: 'wss://scion-relay.ethz.ch',
    name: 'ETH Zurich SCION Nostr Gate',
    country: 'CH',
    city: 'Zurich',
    lat: 47.3769,
    lng: 8.5417,
    rttMs: 14,
    healthScore: 99,
    isKind20000Compatible: true,
    isNostrRestBridge: true,
    isPinned: true,
    activeConnections: 450,
    lastChecked: 'Just now',
  },
  {
    id: 'relay-tyo-1',
    url: 'wss://relay.nostr.band',
    name: 'NostrBand Tokyo Edge',
    country: 'JP',
    city: 'Tokyo',
    lat: 35.6762,
    lng: 139.6503,
    rttMs: 145,
    healthScore: 92,
    isKind20000Compatible: false,
    isNostrRestBridge: true,
    activeConnections: 2100,
    lastChecked: '5s ago',
  },
  {
    id: 'relay-sfo-1',
    url: 'wss://relay.snort.social',
    name: 'Snort SFO Core',
    country: 'US',
    city: 'San Francisco',
    lat: 37.7749,
    lng: -122.4194,
    rttMs: 110,
    healthScore: 94,
    isKind20000Compatible: true,
    isNostrRestBridge: true,
    activeConnections: 3300,
    lastChecked: '2s ago',
  },
  {
    id: 'relay-sin-1',
    url: 'wss://nostr-relay.singapore.net',
    name: 'SG Equatorial Mesh Relay',
    country: 'SG',
    city: 'Singapore',
    lat: 1.3521,
    lng: 103.8198,
    rttMs: 172,
    healthScore: 90,
    isKind20000Compatible: true,
    isNostrRestBridge: false,
    activeConnections: 640,
    lastChecked: '12s ago',
  }
];

export const INITIAL_SCION_PATHS: ScionPath[] = [
  {
    id: 'scion-path-alpha',
    isdAs: '17-ffaa:1:1 (ISD 17 Switzerland)',
    hops: ['ISD17-AS1 (ETHZ)', 'ISD17-AS4 (SWITCH)', 'ISD16-AS12 (GEANT)', 'ISD19-AS30 (Anapaya EU)'],
    latencyMs: 12.4,
    bandwidthMbps: 980,
    mtu: 1472,
    cryptoValid: true,
    geoFencedRegions: ['CH', 'DE', 'FR'],
    score: 96,
    selected: true,
  },
  {
    id: 'scion-path-beta',
    isdAs: '17-ffaa:1:2 (ISD 17 Low-Latency Transit)',
    hops: ['ISD17-AS1 (ETHZ)', 'ISD17-AS2 (CERN)', 'ISD18-AS5 (DE-CIX)', 'ISD19-AS30 (Anapaya EU)'],
    latencyMs: 16.8,
    bandwidthMbps: 1200,
    mtu: 1500,
    cryptoValid: true,
    geoFencedRegions: ['CH', 'DE'],
    score: 91,
    selected: false,
  },
  {
    id: 'scion-path-gamma',
    isdAs: '20-ffaa:0:110 (ISD 20 US-East Transatlantic)',
    hops: ['ISD17-AS1 (ETHZ)', 'ISD16-AS1 (London Interxion)', 'ISD20-AS2 (New York 325 Hudson)'],
    latencyMs: 74.2,
    bandwidthMbps: 450,
    mtu: 1400,
    cryptoValid: true,
    geoFencedRegions: ['CH', 'GB', 'US'],
    score: 84,
    selected: false,
  }
];

export const INITIAL_LOCAL_MESH_PEERS: MeshPeer[] = [
  {
    id: 'peer-ble-0x89a',
    alias: 'cypher-node-berlin',
    transport: 'ble',
    rssi: -58,
    hops: 1,
    lastSeen: '2s ago',
    activeChannels: ['#local-mesh', '#mesh-berlin', '#emergency'],
    batteryPercent: 88,
  },
  {
    id: 'peer-ble-0x43c',
    alias: 'pocket-relay-42',
    transport: 'ble',
    rssi: -72,
    hops: 1,
    lastSeen: '8s ago',
    activeChannels: ['#local-mesh', '#scion-net'],
    batteryPercent: 64,
  },
  {
    id: 'peer-wifi-0x99f',
    alias: 'repeater-rooftop-03',
    transport: 'wifi_direct',
    rssi: -62,
    hops: 2,
    lastSeen: '1s ago',
    activeChannels: ['#local-mesh', '#mesh-berlin', '#global'],
    batteryPercent: 99,
  }
];

export const INITIAL_BITCHAT_MESSAGES: BitChatMessage[] = [
  {
    id: 'msg-1',
    channel: '#mesh-berlin',
    sender: 'cypher-node-berlin',
    senderPubkey: 'npub1mesh799fa3xzz0m992k',
    content: 'Mesh beacon broadcast active over BLE advertisement. Routing hop count: 1.',
    timestamp: '12:41:04',
    transportUsed: 'local_mesh_ble',
    hops: 1,
  },
  {
    id: 'msg-2',
    channel: '#mesh-berlin',
    sender: 'repeater-rooftop-03',
    senderPubkey: 'npub1rooftop89q1x93mzk00',
    content: 'WiFi Direct link bridged. Forwarding Kind 20000 fallback to Zurich SCION relay wss://scion-relay.ethz.ch',
    timestamp: '12:42:15',
    transportUsed: 'nostr_relay_websocket',
    relayUrl: 'wss://scion-relay.ethz.ch',
    kind20000EventId: 'e20000_b89a3f211cde8932',
  },
  {
    id: 'msg-3',
    channel: '#mesh-berlin',
    sender: 'anonymous-wanderer',
    senderPubkey: 'npub1ephemeral8309xk21a',
    content: 'Testing dual transport ladder: local BLE mesh is fast, no internet packets leaked.',
    timestamp: '12:43:50',
    transportUsed: 'local_mesh_ble',
    hops: 2,
  }
];

export const INITIAL_NOSTR_PROFILES: Record<string, NostrProfile> = {
  'npub1meshbrowser777x': {
    pubkey: '3bf0c63fcb93463407af97b5e09188374e877a28f74a6a5d91e82735146933ff',
    npub: 'npub1meshbrowser777x',
    name: 'MeshBrowser Core Agent',
    about: 'Terminal-first browser engine: HTTP + Nostr + BitChat mesh + SCION path-aware routing.',
    nip05: 'agent@meshbrowser.network',
    relays: ['wss://scion-relay.ethz.ch', 'wss://relay.damus.io'],
  },
  'npub1fiatjaf88301xx': {
    pubkey: '32e1827635450ebb3c5a7d12c1f8e7b2b514439ac10a67eef3d9fd9c5c68e245',
    npub: 'npub1fiatjaf88301xx',
    name: 'fiatjaf',
    about: 'Nostr protocol designer. Decentralized, censorship-resistant relays.',
    nip05: 'fiatjaf@fiatjaf.com',
    relays: ['wss://nos.lol', 'wss://relay.damus.io'],
  }
};

export const INITIAL_NOSTR_EVENTS: NostrEvent[] = [
  {
    id: 'evt_001_nip_scion',
    pubkey: '3bf0c63fcb93463407af97b5e09188374e877a28f74a6a5d91e82735146933ff',
    kind: 1,
    createdAt: 1725501000,
    tags: [['t', 'meshbrowser'], ['t', 'scion'], ['t', 'nostr']],
    content: 'MeshBrowser Multi-Agent Coordinator initialized. Routing nostr: queries via GeoRelay score matrix (biasing low-RTT, healthy, kind 20000 compatible relays) over SCION authenticated paths.',
    sig: '7f9a12c499e...a9b3'
  },
  {
    id: 'evt_002_nip_bitchat',
    pubkey: '32e1827635450ebb3c5a7d12c1f8e7b2b514439ac10a67eef3d9fd9c5c68e245',
    kind: 1,
    createdAt: 1725501800,
    tags: [['t', 'bitchat'], ['k', '20000']],
    content: 'Kind 20000 ephemeral events provide the ideal bridge when local mesh hops cannot reach the recipient. BitChat clients publish transient encrypted payloads with 1-hour expiration.',
    sig: '3b89a01f...cc01'
  }
];

export const INITIAL_BOOKMARKS: BrowserBookmark[] = [
  {
    id: 'bm-1',
    uri: 'https://scion-architecture.net/overview.html',
    title: 'SCION Path-Aware Internet Overview',
    scheme: 'https',
    category: 'scion',
  },
  {
    id: 'bm-2',
    uri: 'nostr:npub1meshbrowser777x',
    title: 'MeshBrowser Core Identity (Nostr)',
    scheme: 'nostr',
    category: 'nostr',
  },
  {
    id: 'bm-3',
    uri: 'bitchat:#mesh-berlin',
    title: 'BitChat Berlin Local Mesh Room',
    scheme: 'bitchat',
    category: 'bitchat',
  },
  {
    id: 'bm-4',
    uri: 'https://github.com/scionproto/scion',
    title: 'SCION Reference Implementation (Go)',
    scheme: 'https',
    category: 'web',
  },
  {
    id: 'bm-5',
    uri: 'nostr:evt_001_nip_scion',
    title: 'Nostr Note: SCION Coordinator Dispatch',
    scheme: 'nostr',
    category: 'nostr',
  }
];

export const STATIC_WEB_DOCS: Record<string, { title: string; contentType: string; textContent: string }> = {
  'https://scion-architecture.net/overview.html': {
    title: 'SCION Architecture — Scalability, Control, and Isolation On Next-generation networks',
    contentType: 'text/html; charset=utf-8',
    textContent: `SCION: A Future Internet Architecture

1. Core Architecture Principles
SCION is the first clean-slate path-aware Internet architecture designed from scratch to provide route control, failure isolation, and explicit trust information for end-to-end communication.

2. Isolation Domains (ISD)
SCION divides the world into Isolation Domains (ISDs) that group Autonomous Systems (ASes) sharing a common trust root and governance structure.
- Prevents BGP-style route hijacking across geopolitical boundaries.
- Enables multi-path communication across multiple distinct ISPs concurrently.

3. Path-Aware Networking
Unlike traditional IP routing where routers dynamically select paths without host visibility:
- End hosts learn multiple cryptographically authenticated path segments (Up-paths, Core-paths, Down-paths).
- End systems can choose paths based on latency, bandwidth, geopolitical boundaries, or resilience requirements.
- Packets carry selected path information in the packet header, validated via symmetric MACs.

4. MeshBrowser Integration
MeshBrowser coordinates with the SCION control-plane agent to evaluate available ISD-AS paths prior to initiating standard HTTP(S) or Nostr WebSocket sessions. If SCION is unavailable, the agent falls back to Psiphon tunneled egress or standard direct IP.`
  },
  'https://github.com/scionproto/scion': {
    title: 'scionproto/scion — Reference Go Implementation of SCION',
    contentType: 'text/html; charset=utf-8',
    textContent: `Package scion / scionproto

Official Go implementation of the SCION path-aware network stack.
Components:
- Daemon (sciond): Local control plane query interface for path lookup and verification.
- Border Router (posix-router): High-throughput packet forwarding engine using cryptographically signed Hop Fields.
- Control Service (CS): Beacon server, path server, and certificate authority for the AS.

Compatibility in MeshBrowser:
Package 'meshbrowser/scion' provides an adapter boundary invoking the SCION daemon to score authenticated path segments before handing the selected path descriptor to 'meshbrowser/netstack'.`
  }
};
