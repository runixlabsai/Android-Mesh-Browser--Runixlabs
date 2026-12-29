/**
 * MeshBrowser Terminal Command Catalog & Auto-Complete Registry
 * Provides structured metadata for all available browser engine methods,
 * specialists, subcommands, and contextual argument completions.
 */

export type CommandCategory = 
  | 'NAVIGATION' 
  | 'SCION' 
  | 'COORDINATOR' 
  | 'GEORELAYS' 
  | 'BITCHAT' 
  | 'MESH_RADIO' 
  | 'PRIVACY_SECURITY' 
  | 'DEX_EDGE' 
  | 'STORAGE_SEARCH'
  | 'UTILITY';

export interface CommandSuggestion {
  command: string;
  signature: string;
  category: CommandCategory;
  description: string;
  example: string;
  subsystem: string;
  methodRef: string;
  hasSubcommands?: boolean;
  subcommands?: string[];
  requiresArgs?: boolean;
}

export const COMMAND_CATALOG: CommandSuggestion[] = [
  // 1. Navigation & History
  {
    command: 'open',
    signature: 'open <uri>',
    category: 'NAVIGATION',
    description: 'Resolve and navigate to an HTTP(S), nostr:, or bitchat: target through multi-agent coordination.',
    example: 'open https://scion-architecture.net/overview.html',
    subsystem: 'BrowserEngine / Coordinator',
    methodRef: 'browserEngine.navigateToUri(rawUri)',
    requiresArgs: true
  },
  {
    command: 'goto',
    signature: 'goto <uri>',
    category: 'NAVIGATION',
    description: 'Alias for open. Directly navigates to the target URI.',
    example: 'goto bitchat:#mesh-berlin',
    subsystem: 'BrowserEngine',
    methodRef: 'browserEngine.navigateToUri(rawUri)',
    requiresArgs: true
  },
  {
    command: 'back',
    signature: 'back',
    category: 'NAVIGATION',
    description: 'Traverse backward in the multi-protocol session history.',
    example: 'back',
    subsystem: 'BrowserEngine',
    methodRef: 'browserEngine.state.historyIndex--'
  },
  {
    command: 'forward',
    signature: 'forward',
    category: 'NAVIGATION',
    description: 'Traverse forward in the multi-protocol session history.',
    example: 'forward',
    subsystem: 'BrowserEngine',
    methodRef: 'browserEngine.state.historyIndex++'
  },
  {
    command: 'history',
    signature: 'history',
    category: 'NAVIGATION',
    description: 'Display all visited URLs, timestamps, schemes, and transport mechanisms.',
    example: 'history',
    subsystem: 'BrowserEngine',
    methodRef: 'browserEngine.state.history'
  },
  {
    command: 'bookmarks',
    signature: 'bookmarks',
    category: 'NAVIGATION',
    description: 'List saved bookmarks across Web, Nostr, and BitChat mesh rooms.',
    example: 'bookmarks',
    subsystem: 'BrowserEngine',
    methodRef: 'browserEngine.state.bookmarks'
  },
  {
    command: 'bookmark',
    signature: 'bookmark add [uri]',
    category: 'NAVIGATION',
    description: 'Save the current URI or specified URI into persistent local bookmarks.',
    example: 'bookmark add nostr:npub1meshbrowser777x',
    subsystem: 'BrowserEngine',
    methodRef: 'browserEngine.state.bookmarks.push()',
    hasSubcommands: true,
    subcommands: ['add']
  },

  // 2. Storage & Full-Text Search (Priority 1 Enhancement)
  {
    command: 'search',
    signature: 'search <query>',
    category: 'STORAGE_SEARCH',
    description: 'Execute instant Full-Text Search across SQLite WAL database, BitChat message logs, and relays.',
    example: 'search SCION',
    subsystem: 'MeshStorageEngine (WAL + FTS)',
    methodRef: 'meshDb.searchDatabase(query)',
    requiresArgs: true
  },
  {
    command: 'find',
    signature: 'find <query>',
    category: 'STORAGE_SEARCH',
    description: 'Fast keyword search across all cached resources, message streams, and relay nodes.',
    example: 'find berlin',
    subsystem: 'MeshStorageEngine',
    methodRef: 'meshDb.searchDatabase(query)',
    requiresArgs: true
  },
  {
    command: 'websearch',
    signature: 'websearch <query>',
    category: 'STORAGE_SEARCH',
    description: 'Live Google Search Grounding via gemini-4-hydrogen with verified web citations.',
    example: 'websearch SCION architecture 2026',
    subsystem: 'Gemini Search Grounding',
    methodRef: 'runSearchGroundedQuery(query)',
    requiresArgs: true
  },
  {
    command: 'ask',
    signature: 'ask <prompt>',
    category: 'COORDINATOR',
    description: 'Ask the MeshBrowser AI Architect directly from the terminal stream.',
    example: 'ask Compare SCION ISD routing vs Cloudflare QUIC tunnels',
    subsystem: 'Gemini Multi-Turn Engine',
    methodRef: 'runMultiTurnChat()',
    requiresArgs: true
  },

  // 3. Multi-Agent Coordinator
  {
    command: 'coordinator',
    signature: 'coordinator [plan|trace]',
    category: 'COORDINATOR',
    description: 'Inspect multi-agent specialist scoring, rationale bids, and step-by-step resolution traces.',
    example: 'coordinator plan',
    subsystem: 'CoordinatorService',
    methodRef: 'coordinatorService.generatePlan()',
    hasSubcommands: true,
    subcommands: ['plan', 'trace']
  },

  // 4. SCION Multi-Path Specialist
  {
    command: 'scion',
    signature: 'scion [paths|probe|pick <id>]',
    category: 'SCION',
    description: 'Query authenticated ISD-AS path segments, probe beacons, or switch active egress route.',
    example: 'scion paths',
    subsystem: 'ScionService / StandaloneScionEngine',
    methodRef: 'scionService.scorePaths()',
    hasSubcommands: true,
    subcommands: ['paths', 'probe', 'pick']
  },

  // 5. GeoRelays Discovery Pool
  {
    command: 'georelays',
    signature: 'georelays [list|probe]',
    category: 'GEORELAYS',
    description: 'Query and ping geo-biased Nostr relays; monitor RTT latency and Kind 20000 capability.',
    example: 'georelays',
    subsystem: 'GeoRelaysService',
    methodRef: 'georelaysService.getScoredRelays()',
    hasSubcommands: true,
    subcommands: ['list', 'probe']
  },
  {
    command: 'relays',
    signature: 'relays [probe]',
    category: 'GEORELAYS',
    description: 'Alias for georelays. Displays active relay health and discovery pool.',
    example: 'relays probe',
    subsystem: 'GeoRelaysService',
    methodRef: 'georelaysService.probeAllRelays()',
    hasSubcommands: true,
    subcommands: ['probe']
  },
  {
    command: 'pin',
    signature: 'pin <relay-id>',
    category: 'GEORELAYS',
    description: 'Toggle pinned state for a relay. Pinned relays bypass location fuzzing while keeping privacy.',
    example: 'pin relay-ch-01',
    subsystem: 'GeoRelaysService',
    methodRef: 'georelaysService.pinRelay()',
    requiresArgs: true
  },

  // 6. BitChat Mesh & UDP Broadcaster
  {
    command: 'mesh',
    signature: 'mesh [on|off|scan|peers]',
    category: 'MESH_RADIO',
    description: 'Control physical radio scanning and Local Subnet UDP Broadcaster (Ladder Priority #1).',
    example: 'mesh on',
    subsystem: 'BitChatService / UdpMeshBroadcaster',
    methodRef: 'bitchatService.setMeshOptIn()',
    hasSubcommands: true,
    subcommands: ['on', 'off', 'scan', 'peers']
  },
  {
    command: 'broadcast',
    signature: 'broadcast <message>',
    category: 'MESH_RADIO',
    description: 'Transmit an unrooted datagram frame over local subnet broadcast (255.255.255.255:37428) with SHA-256 deduplication.',
    example: 'broadcast Hello Tab S9 Mesh Node',
    subsystem: 'UdpMeshBroadcaster',
    methodRef: 'udpMesh.broadcastMessage()',
    requiresArgs: true
  },
  {
    command: 'encrypt',
    signature: 'encrypt [on|off|status]',
    category: 'PRIVACY_SECURITY',
    description: 'Toggle ChaCha20-Poly1305 AEAD encrypted frame envelopes for local UDP mesh datagrams.',
    example: 'encrypt on',
    subsystem: 'UdpMeshBroadcaster (Cryptographic Layer)',
    methodRef: 'udpMesh.setEncryption()',
    hasSubcommands: true,
    subcommands: ['on', 'off', 'status']
  },
  {
    command: 'outbox',
    signature: 'outbox [list|flush]',
    category: 'MESH_RADIO',
    description: 'Inspect or flush queued offline BitChat store-and-forward messages in SQLite WAL.',
    example: 'outbox flush',
    subsystem: 'UdpMeshBroadcaster (Outbox Queue)',
    methodRef: 'udpMesh.flushOutbox()',
    hasSubcommands: true,
    subcommands: ['list', 'flush']
  },

  // 7. IRC BitChat Slash Commands
  {
    command: '/join',
    signature: '/join <#channel>',
    category: 'BITCHAT',
    description: 'Switch active BitChat room without page reloads.',
    example: '/join #mesh-berlin',
    subsystem: 'BitChatService (IRC Handler)',
    methodRef: 'bitchatService.handleIrcCommand()',
    requiresArgs: true
  },
  {
    command: '/msg',
    signature: '/msg <target> <text>',
    category: 'BITCHAT',
    description: 'Dispatch a chat payload through the transport ladder (UDP Mesh -> Kind 20000 Relay).',
    example: '/msg #general Ready for deployment',
    subsystem: 'BitChatService',
    methodRef: 'bitchatService.handleIrcCommand()',
    requiresArgs: true
  },
  {
    command: '/peers',
    signature: '/peers',
    category: 'BITCHAT',
    description: 'List active BLE and local subnet UDP discovered peers with signal strength and hops.',
    example: '/peers',
    subsystem: 'BitChatService / UdpMeshBroadcaster',
    methodRef: 'bitchatService.getDiscoveredPeers()'
  },
  {
    command: '/mode',
    signature: '/mode',
    category: 'BITCHAT',
    description: 'Display current physical radio state, opt-in privacy, and fallback relay configuration.',
    example: '/mode',
    subsystem: 'BitChatService',
    methodRef: 'bitchatService.handleIrcCommand()'
  },

  // 8. Privacy & Cryptography
  {
    command: 'geo',
    signature: 'geo [coarse|pinned|off]',
    category: 'PRIVACY_SECURITY',
    description: 'Set geolocation privacy resolution (coarse ~15km bins, pinned relays only, or raw GPS off).',
    example: 'geo coarse',
    subsystem: 'BrowserEngine (Privacy Engine)',
    methodRef: 'browserEngine.state.geoPrivacyMode',
    hasSubcommands: true,
    subcommands: ['coarse', 'pinned', 'off']
  },
  {
    command: 'psiphon',
    signature: 'psiphon [on|off]',
    category: 'PRIVACY_SECURITY',
    description: 'Toggle Psiphon multi-hop anti-censorship egress tunnel for restricted network environments.',
    example: 'psiphon on',
    subsystem: 'NetstackService',
    methodRef: 'browserEngine.state.psiphonActive',
    hasSubcommands: true,
    subcommands: ['on', 'off']
  },
  {
    command: 'cf',
    signature: 'cf [on|off|status|yaml]',
    category: 'PRIVACY_SECURITY',
    description: 'Manage Cloudflare Tunnels (cloudflared QUIC multiplexers, PoP telemetry, config.yml).',
    example: 'cf status',
    subsystem: 'CloudflareTunnelEngine',
    methodRef: 'getCloudflareSystemTelemetry()',
    hasSubcommands: true,
    subcommands: ['on', 'off', 'status', 'yaml']
  },
  {
    command: 'keys',
    signature: 'keys [ephemeral|show]',
    category: 'PRIVACY_SECURITY',
    description: 'Generate fresh in-memory secp256k1 identity or display current public npub without disk exposure.',
    example: 'keys show',
    subsystem: 'NostrService',
    methodRef: 'nostrService.generateEphemeralIdentity()',
    hasSubcommands: true,
    subcommands: ['ephemeral', 'show']
  },

  // 9. Bare-Metal Termux & DeX Edge Telemetry (Priority 2 Enhancement)
  {
    command: 'termux',
    signature: 'termux',
    category: 'DEX_EDGE',
    description: 'Display Termux bare-metal telemetry, POSIX boundaries ($PREFIX / $HOME), and runit service status.',
    example: 'termux',
    subsystem: 'TermuxBridge',
    methodRef: 'TermuxBridge.getStatus()'
  },
  {
    command: 'dex',
    signature: 'dex',
    category: 'DEX_EDGE',
    description: 'Alias for termux. Displays Samsung DeX desktop mode parameters and hardware info.',
    example: 'dex',
    subsystem: 'TermuxBridge',
    methodRef: 'TermuxBridge.getStatus()'
  },
  {
    command: 'edge',
    signature: 'edge',
    category: 'DEX_EDGE',
    description: 'Alias for termux. Inspects ARM64 Snapdragon 8 Gen 2 edge configuration.',
    example: 'edge',
    subsystem: 'TermuxBridge',
    methodRef: 'TermuxBridge.getStatus()'
  },
  {
    command: 'battery',
    signature: 'battery',
    category: 'DEX_EDGE',
    description: 'Inspect Snapdragon 8 Gen 2 thermal zones, battery state, and wake-lock persistence.',
    example: 'battery',
    subsystem: 'TermuxBridge (Hardware Monitor)',
    methodRef: 'TermuxBridge.getBatteryThermal()'
  },
  {
    command: 'thermal',
    signature: 'thermal',
    category: 'DEX_EDGE',
    description: 'Display CPU core cluster temperatures and thermal throttling status.',
    example: 'thermal',
    subsystem: 'TermuxBridge (Hardware Monitor)',
    methodRef: 'TermuxBridge.getBatteryThermal()'
  },
  {
    command: 'clipboard',
    signature: 'clipboard [copy|paste]',
    category: 'DEX_EDGE',
    description: 'Bridge terminal content with Samsung DeX / Termux system clipboard.',
    example: 'clipboard copy',
    subsystem: 'TermuxBridge (termux-clipboard)',
    methodRef: 'navigator.clipboard',
    hasSubcommands: true,
    subcommands: ['copy', 'paste']
  },

  // 10. Utility
  {
    command: 'clear',
    signature: 'clear',
    category: 'UTILITY',
    description: 'Clear all entries from the terminal viewport stream.',
    example: 'clear',
    subsystem: 'TerminalView',
    methodRef: 'setLogs([])'
  },
  {
    command: 'net',
    signature: 'net [status|probe]',
    category: 'SCION',
    description: 'Inspect the adaptive multi-network transport ladder or run a Happy Eyeballs probe.',
    example: 'net probe',
    subsystem: 'NetworkResilienceEngine',
    methodRef: 'networkResilience.runLiveProbe()',
    hasSubcommands: true,
    subcommands: ['status', 'probe']
  },
  {
    command: 'dtn',
    signature: 'dtn [status|queue|sync]',
    category: 'MESH_RADIO',
    description: 'Manage the content-addressed SHA-256 Delay-Tolerant Networking bundle queue.',
    example: 'dtn queue hello-from-edge',
    subsystem: 'DTNBundleStore',
    methodRef: 'networkResilience.addDtnBundle()',
    hasSubcommands: true,
    subcommands: ['status', 'queue', 'sync']
  },
  {
    command: 'governor',
    signature: 'governor',
    category: 'DEX_EDGE',
    description: 'Display the active adaptive power governor mode, probe cadence, and multipath fanout.',
    example: 'governor',
    subsystem: 'PowerGovernor',
    methodRef: 'computePowerGovernor()'
  },
  {
    command: 'help',
    signature: 'help',
    category: 'UTILITY',
    description: 'Display comprehensive command syntax reference and quickstart examples.',
    example: 'help',
    subsystem: 'BrowserEngine',
    methodRef: 'browserEngine.executeCommand("help")'
  }
];

export const CATEGORY_BADGES: Record<CommandCategory, { label: string; color: string; bg: string; border: string }> = {
  NAVIGATION: { label: 'NAV', color: '#4ADE80', bg: '#0A1F12', border: '#4ADE80/30' },
  SCION: { label: 'SCION', color: '#4AA3DE', bg: '#091A29', border: '#4AA3DE/30' },
  COORDINATOR: { label: 'COORD', color: '#C084FC', bg: '#1C0E2D', border: '#C084FC/30' },
  GEORELAYS: { label: 'RELAYS', color: '#E879F9', bg: '#250E28', border: '#E879F9/30' },
  BITCHAT: { label: 'BITCHAT', color: '#FACC15', bg: '#231D08', border: '#FACC15/30' },
  MESH_RADIO: { label: 'MESH', color: '#FB923C', bg: '#241407', border: '#FB923C/30' },
  PRIVACY_SECURITY: { label: 'PRIVACY', color: '#38BDF8', bg: '#08202E', border: '#38BDF8/30' },
  DEX_EDGE: { label: 'TERMUX', color: '#4ADE80', bg: '#0F2615', border: '#4ADE80/40' },
  STORAGE_SEARCH: { label: 'FTS_SQL', color: '#A78BFA', bg: '#191129', border: '#A78BFA/30' },
  UTILITY: { label: 'UTIL', color: '#94A3B8', bg: '#131720', border: '#94A3B8/30' }
};
