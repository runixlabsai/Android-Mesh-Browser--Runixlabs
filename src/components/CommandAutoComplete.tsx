import React, { useEffect, useRef } from 'react';
import {
  CommandSuggestion,
  CATEGORY_BADGES,
  COMMAND_CATALOG,
} from '../data/commandCatalog';
import { Terminal, CornerDownLeft, Sparkles } from 'lucide-react';
import { BrowserSessionState } from '../types/meshbrowser';
import { scionService } from '../services/scion';
import { georelaysService } from '../services/georelays';

export interface DynamicSuggestion {
  text: string;
  displayText: string;
  category: CommandSuggestion['category'];
  description: string;
  subsystem: string;
  isSubcommand?: boolean;
  parentCommand?: string;
  sessionReason?: string;
  scoreBoost?: number;
}

export interface SessionQuickSuggestion {
  label: string;
  command: string;
  reason: string;
  color: string;
}

/**
 * Generates contextual clickable suggestions reflecting browserEngine's live session state.
 */
export function computeSessionQuickSuggestions(
  session: BrowserSessionState
): SessionQuickSuggestion[] {
  const pills: SessionQuickSuggestion[] = [];

  pills.push({
    label: 'coordinator trace',
    command: 'coordinator trace',
    reason: `Trace ${session.currentUri.slice(0, 26)}`,
    color: '#C084FC',
  });

  if (session.historyIndex > 0) {
    const prev = session.history[session.historyIndex - 1];
    pills.push({
      label: 'back',
      command: 'back',
      reason: `Return to ${prev?.uri?.slice(0, 22) || 'previous'}`,
      color: '#4ADE80',
    });
  }

  const isCurrentBookmarked = session.bookmarks.some((b) => b.uri === session.currentUri);
  if (!isCurrentBookmarked && session.currentUri) {
    pills.push({
      label: 'bookmark current',
      command: `bookmark add ${session.currentUri}`,
      reason: 'Save active URI',
      color: '#4AA3DE',
    });
  }

  if (session.activeBitChatChannel) {
    pills.push({
      label: `open bitchat:${session.activeBitChatChannel}`,
      command: `open bitchat:${session.activeBitChatChannel}`,
      reason: 'Enter active BitChat channel',
      color: '#FACC15',
    });
  }

  pills.push({
    label: session.localMeshOptIn ? 'mesh peers' : 'mesh on',
    command: session.localMeshOptIn ? 'mesh peers' : 'mesh on',
    reason: session.localMeshOptIn ? 'Inspect active mesh neighbors' : 'Enable local UDP/BLE radio',
    color: '#FB923C',
  });

  pills.push({
    label: session.cloudflareActive ? 'cf status' : 'cf on',
    command: session.cloudflareActive ? 'cf status' : 'cf on',
    reason: session.cloudflareActive ? 'Inspect Cloudflare QUIC PoPs' : 'Enable Cloudflare Anycast egress',
    color: '#38BDF8',
  });

  return pills.slice(0, 5);
}

/**
 * Computes prefix ghost completion string (for inline faded TAB preview inside input).
 */
export function computeInlineGhostSuffix(
  inputVal: string,
  suggestions: DynamicSuggestion[]
): string {
  if (!inputVal || suggestions.length === 0) return '';
  const lower = inputVal.toLowerCase();
  const top = suggestions[0];
  if (top.text.toLowerCase().startsWith(lower) && top.text.length > inputVal.length) {
    return top.text.slice(inputVal.length);
  }
  return '';
}

/**
 * Session-state-aware command & URI suggestion engine.
 */
export function computeCommandSuggestions(
  inputVal: string,
  session: BrowserSessionState
): DynamicSuggestion[] {
  const raw = inputVal.trimStart();
  const parts = raw.split(' ');
  const root = parts[0].toLowerCase();
  const arg = parts.slice(1).join(' ').toLowerCase();

  // Direct URI prefix typing (without 'open' keyword)
  if (
    parts.length === 1 &&
    (root.startsWith('http') || root.startsWith('nostr:') || root.startsWith('bitchat:'))
  ) {
    const uriCandidates = [
      ...session.history.map((h) => ({
        uri: h.uri,
        label: `History (${h.transport})`,
        reason: 'SESSION HISTORY',
      })),
      ...session.bookmarks.map((b) => ({
        uri: b.uri,
        label: b.title,
        reason: 'BOOKMARK',
      })),
      {
        uri: `bitchat:${session.activeBitChatChannel}`,
        label: `Active BitChat Channel (${session.activeBitChatChannel})`,
        reason: 'ACTIVE CHANNEL',
      },
    ];
    const unique = Array.from(new Map(uriCandidates.map((u) => [u.uri, u])).values());
    return unique
      .filter((u) => u.uri.toLowerCase().includes(root))
      .map((u) => ({
        text: u.uri,
        displayText: u.uri,
        category: 'NAVIGATION',
        description: `${u.label} — Navigate directly via Coordinator`,
        subsystem: 'browserEngine.navigateToUri()',
        sessionReason: u.reason,
      }));
  }

  // 1. Contextual Subcommand / Argument Expansion
  if (parts.length > 1) {
    if (root === 'scion') {
      const livePaths = scionService.getPaths();
      const items: DynamicSuggestion[] = [
        {
          text: 'scion paths',
          displayText: 'scion paths',
          category: 'SCION',
          description: 'List evaluated ISD-AS multi-paths with EWMA RTT, bandwidth, and circuit state',
          subsystem: 'ScionService.scorePaths()',
          isSubcommand: true,
          parentCommand: 'scion',
        },
        {
          text: 'scion probe',
          displayText: 'scion probe',
          category: 'SCION',
          description: 'Trigger active beacon probing across Isolation Domain control planes',
          subsystem: 'ScionService.probeBeacons()',
          isSubcommand: true,
          parentCommand: 'scion',
        },
        ...livePaths.map((p) => ({
          text: `scion pick ${p.id}`,
          displayText: `scion pick ${p.id} (${p.isdAs}) [${p.latencyMs}ms]`,
          category: 'SCION' as const,
          description: `Switch active SCION egress path (${p.hops.join(' -> ')})`,
          subsystem: 'ScionService.selectPath()',
          isSubcommand: true,
          parentCommand: 'scion',
          sessionReason: p.selected ? 'ACTIVE' : undefined,
        })),
      ];
      return items.filter((i) => i.text.toLowerCase().includes(raw.toLowerCase()));
    }

    if (root === 'pin') {
      const relays = georelaysService.getRelays();
      return relays
        .filter((r) => r.id.toLowerCase().includes(arg) || r.name.toLowerCase().includes(arg) || r.city.toLowerCase().includes(arg))
        .map((r) => {
          const isPinned = r.isPinned || session.pinnedRelayIds.includes(r.id);
          return {
            text: `pin ${r.id}`,
            displayText: `pin ${r.id} (${r.name})`,
            category: 'GEORELAYS',
            description: `${isPinned ? 'Unpin' : 'Pin'} relay ${r.url} (${r.city}, ${r.rttMs}ms)`,
            subsystem: 'GeoRelaysService.pinRelay()',
            isSubcommand: true,
            parentCommand: 'pin',
            sessionReason: isPinned ? 'PINNED' : undefined,
          };
        });
    }

    if (root === 'open' || root === 'goto') {
      const targets = [
        ...session.history
          .slice()
          .reverse()
          .map((h) => ({ uri: h.uri, label: `Recent [${h.scheme}]`, tag: 'HISTORY' })),
        ...session.bookmarks.map((b) => ({ uri: b.uri, label: b.title, tag: 'BOOKMARK' })),
        {
          uri: `bitchat:${session.activeBitChatChannel}`,
          label: `BitChat ${session.activeBitChatChannel}`,
          tag: 'ACTIVE CHANNEL',
        },
        { uri: 'https://scion-architecture.net/overview.html', label: 'SCION Architecture Overview', tag: 'SEEDED' },
        { uri: 'nostr:npub1meshbrowser777x', label: 'MeshBrowser Public Identity', tag: 'SEEDED' },
      ];
      const uniqueTargets = Array.from(new Map(targets.map((t) => [t.uri, t])).values());
      return uniqueTargets
        .filter((t) => t.uri.toLowerCase().includes(arg) || t.label.toLowerCase().includes(arg))
        .map((t) => ({
          text: `${root} ${t.uri}`,
          displayText: `${root} ${t.uri} — ${t.label}`,
          category: 'NAVIGATION',
          description: `Coordinate multi-agent transport and resolve ${t.uri}`,
          subsystem: 'browserEngine.navigateToUri()',
          isSubcommand: true,
          parentCommand: root,
          sessionReason: t.uri === session.currentUri ? 'CURRENT URI' : t.tag,
        }));
    }

    if (root === '/join' || root === '/msg') {
      const channels = Array.from(
        new Set([session.activeBitChatChannel, '#mesh-berlin', '#global', '#scion-dev', '#termux-ops'])
      );
      return channels
        .filter((c) => c.toLowerCase().includes(arg))
        .map((c) => ({
          text: root === '/msg' ? `/msg ${c} ` : `/join ${c}`,
          displayText: root === '/msg' ? `/msg ${c} <message>` : `/join ${c}`,
          category: 'BITCHAT',
          description:
            root === '/msg'
              ? `Send message to BitChat channel ${c} (Opt-in: ${session.localMeshOptIn ? 'LOCAL MESH' : 'KIND 20000'})`
              : `Switch active BitChat room to ${c}`,
          subsystem: 'bitchatService.handleIrcCommand()',
          isSubcommand: true,
          parentCommand: root,
          sessionReason: c === session.activeBitChatChannel ? 'ACTIVE ROOM' : undefined,
        }));
    }

    if (root === 'mesh') {
      const sub = [
        { text: 'mesh on', desc: 'Enable local BLE & UDP broadcaster (Opt-In confirmed)' },
        { text: 'mesh off', desc: 'Disable radio broadcast; fallback to Nostr Kind 20000' },
        { text: 'mesh peers', desc: 'Inspect discovered LAN / BLE peer nodes and RSSI' },
        { text: 'mesh scan', desc: 'Actively ping local subnet UDP port 37428' },
      ];
      return sub
        .filter((s) => s.text.toLowerCase().includes(raw.toLowerCase()))
        .map((s) => ({
          text: s.text,
          displayText: s.text,
          category: 'MESH_RADIO',
          description: s.desc,
          subsystem: 'BitChatService.setMeshOptIn()',
          isSubcommand: true,
          parentCommand: 'mesh',
          sessionReason:
            (s.text === 'mesh off' && session.localMeshOptIn) || (s.text === 'mesh on' && !session.localMeshOptIn)
              ? 'SUGGESTED'
              : undefined,
        }));
    }

    if (root === 'outbox') {
      return [
        { text: 'outbox list', desc: 'Inspect pending offline BitChat store-and-forward queue' },
        { text: 'outbox flush', desc: 'Flush pending offline messages immediately over UDP/Nostr' },
      ]
        .filter((o) => o.text.toLowerCase().includes(raw.toLowerCase()))
        .map((o) => ({
          text: o.text,
          displayText: o.text,
          category: 'MESH_RADIO',
          description: o.desc,
          subsystem: 'UdpMeshBroadcaster.flushOutbox()',
          isSubcommand: true,
          parentCommand: 'outbox',
        }));
    }

    if (root === 'geo') {
      const geoModes = [
        { text: 'geo coarse', desc: 'Set coarse ~15km fuzzed coordinate bins' },
        { text: 'geo pinned', desc: 'Zero location disclosed; use only manual pinned relays' },
        { text: 'geo off', desc: 'Disable geo-fuzzing (uses standard relay coordinates)' },
      ];
      return geoModes
        .filter((g) => g.text.toLowerCase().includes(raw.toLowerCase()))
        .map((g) => ({
          text: g.text,
          displayText: g.text,
          category: 'PRIVACY_SECURITY',
          description: g.desc,
          subsystem: 'browserEngine.state.geoPrivacyMode',
          isSubcommand: true,
          parentCommand: 'geo',
          sessionReason:
            (g.text === 'geo coarse' && session.geoPrivacyMode === 'coarse') ||
            (g.text === 'geo pinned' && session.geoPrivacyMode === 'pinned_only')
              ? 'CURRENT'
              : undefined,
        }));
    }

    if (root === 'coordinator') {
      return [
        { text: 'coordinator plan', desc: `Show multi-agent bids & transport for ${session.currentUri}` },
        { text: 'coordinator trace', desc: `Step-by-step latency trace for ${session.currentUri}` },
      ]
        .filter((c) => c.text.toLowerCase().includes(raw.toLowerCase()))
        .map((c) => ({
          text: c.text,
          displayText: c.text,
          category: 'COORDINATOR',
          description: c.desc,
          subsystem: 'coordinatorService.generatePlan()',
          isSubcommand: true,
          parentCommand: 'coordinator',
        }));
    }

    if (root === 'psiphon') {
      return [
        { text: 'psiphon on', desc: 'Enable multi-hop anti-censorship SOCKS5 tunnel' },
        { text: 'psiphon off', desc: 'Bypass Psiphon; use native SCION / IP stack' },
      ]
        .filter((p) => p.text.toLowerCase().includes(raw.toLowerCase()))
        .map((p) => ({
          text: p.text,
          displayText: p.text,
          category: 'PRIVACY_SECURITY',
          description: p.desc,
          subsystem: 'NetstackService.psiphon',
          isSubcommand: true,
          parentCommand: 'psiphon',
          sessionReason:
            (p.text === 'psiphon off' && session.psiphonActive) || (p.text === 'psiphon on' && !session.psiphonActive)
              ? 'RECOMMENDED'
              : undefined,
        }));
    }

    if (root === 'cf' || root === 'tunnel') {
      return [
        { text: `${root} status`, desc: 'Inspect Cloudflare Anycast PoPs, EWMA RTT, and Zero Trust status' },
        { text: `${root} on`, desc: 'Activate Cloudflare QUIC Tunnel egress in Coordinator ladder' },
        { text: `${root} off`, desc: 'Deactivate Cloudflare Tunnel egress' },
        { text: `${root} yaml`, desc: 'Generate cloudflared config.yml ingress specification' },
      ]
        .filter((p) => p.text.toLowerCase().includes(raw.toLowerCase()))
        .map((p) => ({
          text: p.text,
          displayText: p.text,
          category: 'PRIVACY_SECURITY',
          description: p.desc,
          subsystem: 'CloudflareTunnelEngine',
          isSubcommand: true,
          parentCommand: root,
          sessionReason:
            (p.text.endsWith('off') && session.cloudflareActive) ||
            (p.text.endsWith('on') && !session.cloudflareActive)
              ? 'SUGGESTED'
              : undefined,
        }));
    }

    if (root === 'keys') {
      return [
        { text: 'keys show', desc: `Display active npub (${session.userKeyPair.npub.slice(0, 14)}...)` },
        { text: 'keys ephemeral', desc: 'Generate new ephemeral identity in RAM (zero disk touch)' },
      ]
        .filter((k) => k.text.toLowerCase().includes(raw.toLowerCase()))
        .map((k) => ({
          text: k.text,
          displayText: k.text,
          category: 'PRIVACY_SECURITY',
          description: k.desc,
          subsystem: 'NostrService.generateEphemeralIdentity()',
          isSubcommand: true,
          parentCommand: 'keys',
        }));
    }

    if (root === 'encrypt') {
      return [
        { text: 'encrypt on', desc: 'Activate ChaCha20-Poly1305 AEAD encrypted UDP frame envelopes' },
        { text: 'encrypt off', desc: 'Transmit cleartext frames (standard interoperable mode)' },
        { text: 'encrypt status', desc: 'Inspect cipher parameters and AEAD packet counters' },
      ]
        .filter((e) => e.text.toLowerCase().includes(raw.toLowerCase()))
        .map((e) => ({
          text: e.text,
          displayText: e.text,
          category: 'PRIVACY_SECURITY',
          description: e.desc,
          subsystem: 'UdpMeshBroadcaster.setEncryption()',
          isSubcommand: true,
          parentCommand: 'encrypt',
        }));
    }

    if (root === 'bookmark') {
      const items: DynamicSuggestion[] = [
        {
          text: `bookmark add ${session.currentUri}`,
          displayText: `bookmark add ${session.currentUri}`,
          category: 'NAVIGATION',
          description: 'Bookmark the active session URI immediately',
          subsystem: 'browserEngine.state.bookmarks',
          isSubcommand: true,
          parentCommand: 'bookmark',
          sessionReason: 'CURRENT URI',
        },
      ];
      return items.filter((b) => b.text.toLowerCase().includes(raw.toLowerCase()));
    }

    if (root === 'search' || root === 'find') {
      const searchTopics = ['SCION', 'ISD-17', 'BitChat', 'Snapdragon', 'Zurich', 'ChaCha20'];
      return searchTopics
        .filter((t) => !arg || t.toLowerCase().includes(arg))
        .map((topic) => ({
          text: `${root} ${topic}`,
          displayText: `${root} ${topic}`,
          category: 'STORAGE_SEARCH',
          description: `Search SQLite FTS5 index for "${topic}"`,
          subsystem: 'MeshStorageEngine (WAL + FTS5)',
          isSubcommand: true,
          parentCommand: root,
        }));
    }
  }

  // 2. Context-aware ranking of root catalog
  const query = raw.toLowerCase();
  const scored = COMMAND_CATALOG.filter((item) => {
    if (!raw) return true;
    return (
      item.command.toLowerCase().startsWith(query) ||
      item.signature.toLowerCase().includes(query) ||
      item.description.toLowerCase().includes(query) ||
      item.category.toLowerCase().includes(query)
    );
  }).map((m) => {
    let boost = 0;
    let sessionReason: string | undefined;

    if (raw && m.command.toLowerCase().startsWith(query)) boost += 100;
    if (m.command === 'back' && session.historyIndex > 0) {
      boost += 40;
      sessionReason = 'HISTORY AVAILABLE';
    }
    if (m.command === 'forward' && session.historyIndex < session.history.length - 1) {
      boost += 40;
      sessionReason = 'FORWARD AVAILABLE';
    }
    if (m.command === 'coordinator') {
      boost += 35;
      sessionReason = 'ACTIVE PLAN';
    }
    if (m.command === 'mesh' && !session.localMeshOptIn) {
      boost += 25;
      sessionReason = 'MESH STANDBY';
    }
    if (m.command === 'cf' && session.cloudflareActive) {
      boost += 30;
      sessionReason = 'TUNNEL ACTIVE';
    }
    if (m.command === '/msg' && session.activeBitChatChannel) {
      boost += 28;
      sessionReason = session.activeBitChatChannel;
    }

    return {
      text: m.command === '/msg' ? `/msg ${session.activeBitChatChannel} ` : m.command,
      displayText: m.signature,
      category: m.category,
      description: m.description,
      subsystem: m.subsystem,
      sessionReason,
      scoreBoost: boost,
    };
  });

  scored.sort((a, b) => (b.scoreBoost || 0) - (a.scoreBoost || 0));
  return scored;
}

interface CommandAutoCompleteProps {
  inputVal: string;
  session: BrowserSessionState;
  selectedIndex: number;
  onSelect: (completedText: string, shouldExecuteImmediately?: boolean) => void;
  onClose: () => void;
  isOpen: boolean;
}

export const CommandAutoComplete: React.FC<CommandAutoCompleteProps> = ({
  inputVal,
  session,
  selectedIndex,
  onSelect,
  onClose,
  isOpen,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeItemRef = useRef<HTMLDivElement>(null);

  const suggestions = computeCommandSuggestions(inputVal, session).slice(0, 7);

  useEffect(() => {
    if (activeItemRef.current) {
      activeItemRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedIndex]);

  if (!isOpen || suggestions.length === 0) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      id="terminal-autocomplete-dropdown"
      className="absolute bottom-full left-0 right-0 mb-2 mx-4 sm:mx-6 z-30 bg-[#0E1420] border border-slate-700/80 rounded-xl shadow-2xl text-xs overflow-hidden"
    >
      {/* Header bar */}
      <div className="px-4 py-2 bg-[#111827] border-b border-slate-800 flex items-center justify-between text-xs text-slate-400 select-none">
        <div className="flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-sky-400" />
          <span className="text-slate-200 font-medium">
            Suggestions ({suggestions.length})
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline">↑↓ Move</span>
          <span>Tab Complete</span>
          <span>Enter Run</span>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-100 cursor-pointer ml-1"
            aria-label="Close suggestions"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Suggestions list */}
      <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/60">
        {suggestions.map((item, idx) => {
          const isSelected = idx === selectedIndex;
          const badge = CATEGORY_BADGES[item.category] || CATEGORY_BADGES.UTILITY;

          return (
            <div
              key={`${item.text}-${idx}`}
              ref={isSelected ? activeItemRef : null}
              id={`autocomplete-item-${idx}`}
              onClick={() =>
                onSelect(item.text, !item.displayText.includes('<') && !item.displayText.includes('['))
              }
              className={`px-4 py-2.5 transition-colors cursor-pointer flex items-center justify-between gap-4 ${
                isSelected ? 'bg-sky-500/12' : 'hover:bg-slate-800/50'
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`font-mono font-medium text-xs truncate ${isSelected ? 'text-sky-300' : 'text-slate-100'}`}>
                    {item.displayText}
                  </span>
                  <span className="text-[11px] text-slate-500">·</span>
                  <span className="text-[11px]" style={{ color: badge.color }}>
                    {badge.label}
                  </span>
                  {item.sessionReason && (
                    <>
                      <span className="text-[11px] text-slate-500">·</span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                        <Sparkles className="w-2.5 h-2.5" />
                        {item.sessionReason}
                      </span>
                    </>
                  )}
                </div>

                <p className="text-xs text-slate-400 truncate mt-0.5">
                  {item.description}
                </p>
              </div>

              {isSelected && (
                <CornerDownLeft className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
