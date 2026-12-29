/**
 * MeshBrowser Architectural Types & Domain Contracts
 */

export type ProtocolScheme = 'http' | 'https' | 'nostr' | 'bitchat' | 'internal';

export type TransportType =
  | 'scion_multipath'
  | 'cloudflare_tunnel'
  | 'direct_ip'
  | 'psiphon_tunnel'
  | 'local_mesh_ble'
  | 'nostr_relay_websocket'
  | 'nostr_rest_bridge';

export type PrivacyGeoMode = 'coarse' | 'pinned_only' | 'disabled';

export interface GeoRelay {
  id: string;
  url: string;
  name: string;
  country: string;
  city: string;
  lat: number;
  lng: number;
  rttMs: number;
  healthScore: number; // 0 - 100
  isKind20000Compatible: boolean; // BitChat relay compatibility
  isNostrRestBridge: boolean;
  isPinned?: boolean;
  activeConnections: number;
  lastChecked: string;
}

export interface ScionPath {
  id: string;
  isdAs: string; // e.g. 17-ffaa:1:1
  hops: string[];
  latencyMs: number;
  ewmaRttMs?: number;
  rttHistory?: number[];
  circuitState?: 'CLOSED' | 'HALF_OPEN' | 'OPEN';
  bandwidthMbps: number;
  mtu: number;
  cryptoValid: boolean;
  geoFencedRegions: string[];
  score: number;
  selected: boolean;
}

export interface MeshPeer {
  id: string;
  alias: string;
  transport: 'ble' | 'wifi_direct';
  rssi: number; // dBm, e.g. -65
  hops: number;
  lastSeen: string;
  activeChannels: string[];
  batteryPercent: number;
}

export interface BitChatMessage {
  id: string;
  channel: string;
  sender: string;
  senderPubkey: string;
  content: string;
  timestamp: string;
  transportUsed: TransportType;
  hops?: number;
  kind20000EventId?: string;
  relayUrl?: string;
  deliveryState?: 'pending' | 'delivered';
}

export interface NostrProfile {
  pubkey: string;
  npub: string;
  name: string;
  about: string;
  nip05?: string;
  relays: string[];
  banner?: string;
}

export interface NostrEvent {
  id: string;
  pubkey: string;
  kind: number;
  createdAt: number;
  tags: string[][];
  content: string;
  sig: string;
}

export interface AgentCapability {
  name: string;
  package: string;
  specialization: 'web' | 'scion' | 'nostr' | 'bitchat' | 'georelays' | 'render';
  schemesSupported: ProtocolScheme[];
  description: string;
}

export interface AgentBid {
  agentName: string;
  specialization: AgentCapability['specialization'];
  score: number; // 0 - 100
  confidence: number;
  recommendedTransport: TransportType;
  rationale: string;
  warnings?: string[];
  estimatedLatencyMs: number;
  proposedSteps: string[];
}

export interface CoordinatorPlan {
  id: string;
  targetUri: string;
  parsedScheme: ProtocolScheme;
  timestamp: string;
  primaryAgent: string;
  selectedTransport: TransportType;
  fallbackTransportLadder: TransportType[];
  scionPath?: ScionPath;
  selectedRelays?: GeoRelay[];
  bids: AgentBid[];
  overallScore: number;
  securityChecks: {
    ephemeralIdentityUsed: boolean;
    localMeshOptInConfirmed: boolean;
    geoPrivacyEnforced: PrivacyGeoMode;
    sanitizedTextRendering: boolean;
    psiphonTunneled: boolean;
    cloudflareTunneled?: boolean;
  };
  executionTrace: Array<{
    step: string;
    agent: string;
    durationMs: number;
    status: 'ok' | 'fallback' | 'warn' | 'info';
    detail: string;
  }>;
}

export interface BrowserHistoryItem {
  id: string;
  uri: string;
  title: string;
  scheme: ProtocolScheme;
  timestamp: string;
  transport: TransportType;
}

export interface BrowserBookmark {
  id: string;
  uri: string;
  title: string;
  scheme: ProtocolScheme;
  category: 'web' | 'nostr' | 'bitchat' | 'scion' | 'cloudflare';
}

export interface BrowserSessionState {
  currentUri: string;
  history: BrowserHistoryItem[];
  historyIndex: number;
  bookmarks: BrowserBookmark[];
  localMeshOptIn: boolean;
  geoPrivacyMode: PrivacyGeoMode;
  userCoarseRegion: string;
  psiphonActive: boolean;
  cloudflareActive: boolean;
  userKeyPair: {
    npub: string;
    nsec: string;
    isEphemeral: boolean;
  };
  pinnedRelayIds: string[];
  activeBitChatChannel: string;
}

export interface TermuxSystemStatus {
  status: string;
  targetHardware: string;
  runtimeEnvironment: string;
  uptimeSeconds: number;
  sqlite: {
    dbPath: string;
    walActive: boolean;
    fts5Active?: boolean;
    mmapSizeBytes: number;
    mmapFormatted: string;
    messageCount: number;
    pendingOutboxCount?: number;
    relayCount: number;
    pinnedRelayCount: number;
    netstackCacheEntries?: number;
  };
  udpBroadcaster: {
    port: number;
    isListening: boolean;
    totalPacketsSent: number;
    totalPacketsReceived: number;
    totalDeduplicated: number;
    totalEncryptedPackets?: number;
    totalDecryptedPackets?: number;
    totalAuthFailures?: number;
    totalReplayRejected?: number;
    totalNonceCollisions?: number;
    totalOutOfOrder?: number;
    replayWindowSize?: number;
    maxClockSkewMs?: number;
    keyEpoch?: number;
    lastKeyRotationAt?: string;
    encryptionActive?: boolean;
    cipherSuite?: string;
    activePeerCount: number;
    broadcastTarget: string;
    ladderPriority: string;
  };
  scionEngine: {
    localIsdAs: string;
    activePathId: string;
    activeEgressIsdAs: string;
    activeRttMs: number;
    activeBandwidthMbps: number;
    circuitState?: 'CLOSED' | 'HALF_OPEN' | 'OPEN';
    cryptoVerified: boolean;
    engineMode: string;
  };
  hardware?: {
    batteryPercent: number;
    batteryStatus: string;
    powerMode: string;
    powerGovernor: string;
    telemetrySource: string;
    throttlingActive: boolean;
    systemLoadAvg1m: number;
    processRssMb: number;
  };
  posixPaths: {
    prefix: string;
    home: string;
    runDir: string;
    serviceDir: string;
  };
}
