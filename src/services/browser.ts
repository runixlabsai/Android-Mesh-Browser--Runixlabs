import {
  BrowserSessionState,
  CoordinatorPlan,
  ProtocolScheme,
  BrowserBookmark,
} from '../types/meshbrowser';
import { INITIAL_BOOKMARKS } from '../data/seedData';
import { coordinatorService } from './coordinator';
import { netstackService } from './netstack';
import { nostrService } from './nostr';
import { bitchatService } from './bitchat';
import { georelaysService } from './georelays';
import { scionService } from './scion';

export interface CommandExecutionOutput {
  text: string;
  plan?: CoordinatorPlan;
  scheme?: ProtocolScheme;
  isError?: boolean;
}

export class BrowserEngine {
  private state: BrowserSessionState;

  constructor() {
    this.state = {
      currentUri: 'https://scion-architecture.net/overview.html',
      history: [
        {
          id: 'hist-init',
          uri: 'https://scion-architecture.net/overview.html',
          title: 'SCION Path-Aware Internet Overview',
          scheme: 'https',
          timestamp: new Date().toLocaleTimeString(),
          transport: 'scion_multipath',
        },
      ],
      historyIndex: 0,
      bookmarks: [...INITIAL_BOOKMARKS],
      localMeshOptIn: false,
      geoPrivacyMode: 'coarse',
      userCoarseRegion: 'Europe/Zurich (ISD 17)',
      psiphonActive: false,
      cloudflareActive: false,
      userKeyPair: {
        npub: 'npub1meshbrowser777x',
        nsec: 'nsec1ephemeral_private_unexposed',
        isEphemeral: true,
      },
      pinnedRelayIds: ['relay-ch-01'],
      activeBitChatChannel: '#mesh-berlin',
    };
  }

  public getState(): BrowserSessionState {
    return { ...this.state };
  }

  public updateState(updater: (prev: BrowserSessionState) => BrowserSessionState): BrowserSessionState {
    this.state = updater(this.state);
    return { ...this.state };
  }

  /**
   * Main command dispatch loop for cmd/meshbrowser
   */
  public async executeCommand(input: string): Promise<CommandExecutionOutput> {
    const trimmed = input.trim();
    if (!trimmed) {
      return { text: '' };
    }

    // 1. BitChat IRC slash commands
    if (trimmed.startsWith('/')) {
      const relays = georelaysService.getRelays();
      const ircResult = bitchatService.handleIrcCommand(
        trimmed,
        this.state.userKeyPair.npub,
        this.state.localMeshOptIn,
        relays
      );
      if (ircResult.channelChanged) {
        this.state.activeBitChatChannel = ircResult.channelChanged;
      }
      return { text: `\x1b[33m${ircResult.output}\x1b[0m`, scheme: 'bitchat' };
    }

    const parts = trimmed.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1).join(' ');

    switch (cmd) {
      case 'help':
        return {
          text: `\x1b[1;36m=== Android-Mesh-Browser--Runixlabs Command Interface Reference ===\x1b[0m
  \x1b[32mopen <url>\x1b[0m              Navigate to HTTP(S), nostr: or bitchat: target
  \x1b[32mgoto <url>\x1b[0m              Alias for open
  \x1b[32mback / forward\x1b[0m          Traverse navigation history
  \x1b[32mhistory\x1b[0m                 Display past visited URLs & transports used
  \x1b[32mbookmarks\x1b[0m               List saved locations & shortcuts
  \x1b[32mbookmark add <uri>\x1b[0m      Save current or specified URI to bookmarks

\x1b[1;34mSpecialist Subsystems:\x1b[0m
  \x1b[34mcoordinator [plan|trace]\x1b[0m Inspect multi-agent plan for current URI
  \x1b[34mscion [paths|probe|pick]\x1b[0m Inspect & select SCION ISD-AS authenticated paths (EWMA)
  \x1b[35mgeorelays [list|probe]\x1b[0m   Query & ping geo-biased Nostr relays
  \x1b[33mmesh [on|off|scan|peers]\x1b[0m Control local BLE/WiFi-Direct discovery (Opt-In)
  \x1b[33moutbox [list|flush]\x1b[0m      Inspect or flush offline BitChat store-and-forward queue
  \x1b[36mgeo [coarse|pinned|off]\x1b[0m  Configure geolocation privacy resolution
  \x1b[36mpsiphon [on|off]\x1b[0m         Toggle Psiphon anti-censorship egress tunnel
  \x1b[36mcf [on|off|status|yaml]\x1b[0m  Control Cloudflare Tunnel (cloudflared QUIC/Zero Trust)
  \x1b[32mencrypt [on|off|status]\x1b[0m  Manage ChaCha20-Poly1305 AEAD UDP frame encryption
  \x1b[32mkeys [ephemeral|show]\x1b[0m    Manage secp256k1 keys without disk export
  \x1b[35msearch <query>\x1b[0m           SQLite FTS5 full-text search across messages & relays
  \x1b[32mbattery / thermal\x1b[0m        Hardware thermal zones & adaptive battery governor
  \x1b[36mnet [status|probe]\x1b[0m       Adaptive transport ladder & Happy Eyeballs probe
  \x1b[33mdtn [status|queue|sync]\x1b[0m  Delay-Tolerant Networking SHA-256 bundle queue
  \x1b[32mgovernor\x1b[0m                 View active power governor & probe fanout
  \x1b[36mwebsearch <query>\x1b[0m        Live Google Search Grounding (gemini-4-hydrogen)
  \x1b[36mask <prompt>\x1b[0m             Query Android-Mesh-Browser--Runixlabs Gemini AI with diagnostic tool-calling

\x1b[1;33mBitChat Protocol IRC shortcuts:\x1b[0m
  \x1b[33m/join <#chan>\x1b[0m           Switch active BitChat room
  \x1b[33m/msg <target> <text>\x1b[0m    Dispatch direct message via mesh ladder
  \x1b[33m/peers\x1b[0m                  List reachable BLE/WiFi mesh neighbors
  \x1b[33m/mode\x1b[0m                   Display current radio & transport mode
  \x1b[90mclear\x1b[0m                   Clear terminal viewport`,
        };

      case 'clear':
        return { text: '__CLEAR__' };

      case 'history': {
        const lines = this.state.history.map((h, i) => {
          const isCurrent = i === this.state.historyIndex;
          const marker = isCurrent ? '\x1b[1;32m -> \x1b[0m' : '    ';
          return `${marker}\x1b[90m[${i}] ${h.timestamp}\x1b[0m \x1b[36m[${h.scheme.toUpperCase()}]\x1b[0m ${h.uri} \x1b[90m(${h.transport})\x1b[0m`;
        });
        return {
          text: `\x1b[1;36m=== Browser Navigation History (${this.state.history.length}) ===\x1b[0m\n${lines.join('\n')}`,
        };
      }

      case 'bookmarks': {
        const lines = this.state.bookmarks.map(
          (b) => `  • \x1b[35m[${b.scheme.padEnd(7)}]\x1b[0m \x1b[37m${b.title.padEnd(36)}\x1b[0m -> \x1b[36m${b.uri}\x1b[0m`
        );
        return {
          text: `\x1b[1;36m=== Saved Bookmarks (${this.state.bookmarks.length}) ===\x1b[0m\n${lines.join('\n')}`,
        };
      }

      case 'bookmark': {
        if (parts[1] === 'add') {
          const uriToSave = parts[2] || this.state.currentUri;
          const scheme = coordinatorService.parseScheme(uriToSave);
          const newBm: BrowserBookmark = {
            id: `bm-${Date.now()}`,
            uri: uriToSave,
            title: uriToSave,
            scheme,
            category: scheme === 'nostr' ? 'nostr' : scheme === 'bitchat' ? 'bitchat' : 'web',
          };
          this.state.bookmarks.push(newBm);
          return { text: `\x1b[32m[✓] Bookmarked:\x1b[0m ${uriToSave}` };
        }
        return { text: 'Usage: bookmark add [uri]' };
      }

      case 'back': {
        if (this.state.historyIndex > 0) {
          this.state.historyIndex--;
          const prev = this.state.history[this.state.historyIndex];
          return this.navigateToUri(prev.uri);
        }
        return { text: '\x1b[33mAlready at earliest history entry.\x1b[0m' };
      }

      case 'forward': {
        if (this.state.historyIndex < this.state.history.length - 1) {
          this.state.historyIndex++;
          const next = this.state.history[this.state.historyIndex];
          return this.navigateToUri(next.uri);
        }
        return { text: '\x1b[33mAlready at newest history entry.\x1b[0m' };
      }

      case 'scion': {
        if (parts[1] === 'probe') {
          scionService.probeBeacons();
          return {
            text: '\x1b[32m[SCION] Probed ISD-17 control-plane beacons. Updated EWMA RTT latencies and circuit-breaker scores.\x1b[0m',
          };
        }
        if (parts[1] === 'pick' && parts[2]) {
          scionService.selectPath(parts[2]);
          return { text: `\x1b[34m[SCION] Active egress path switched to ${parts[2]}\x1b[0m` };
        }
        await scionService.syncFromServer();
        const paths = scionService.scorePaths();
        const lines = paths.map((p) => {
          const mark = p.selected ? '\x1b[1;32m[*]\x1b[0m' : '\x1b[90m[ ]\x1b[0m';
          const breaker =
            p.circuitState === 'OPEN'
              ? '\x1b[31mOPEN\x1b[0m'
              : p.circuitState === 'HALF_OPEN'
                ? '\x1b[33mHALF_OPEN\x1b[0m'
                : '\x1b[32mCLOSED\x1b[0m';
          return `  ${mark} \x1b[36m${p.id.padEnd(15)}\x1b[0m Score:\x1b[32m${String(p.score).padEnd(4)}\x1b[0m EWMA:${p.ewmaRttMs ?? p.latencyMs}ms | BW:${p.bandwidthMbps}Mbps | Breaker:${breaker} | ISD:${p.isdAs}`;
        });
        return {
          text: `\x1b[1;34m=== SCION Authenticated Multi-Path Table ===\x1b[0m\n${lines.join('\n')}\n\x1b[90mType "scion pick <id>" to select or "scion probe" to re-verify beacons.\x1b[0m`,
        };
      }

      case 'georelays':
      case 'relays': {
        if (parts[1] === 'probe') {
          georelaysService.probeAllRelays();
          return { text: '\x1b[35m[GEORELAYS] Pinged relay pool across Europe, US, Asia. EWMA RTT updated.\x1b[0m' };
        }
        await georelaysService.syncFromServer();
        const scored = georelaysService.getScoredRelays(this.state.geoPrivacyMode, false);
        const lines = scored.map((r) => {
          const pinBadge = r.isPinned ? '\x1b[1;35m[PIN]\x1b[0m' : '     ';
          const rttColor = r.rttMs < 35 ? '\x1b[32m' : r.rttMs < 75 ? '\x1b[33m' : '\x1b[31m';
          return `  ${pinBadge} \x1b[37m${r.name.padEnd(26)}\x1b[0m ${r.city}, ${r.country} | RTT:${rttColor}${String(r.rttMs).padStart(3)}ms\x1b[0m | Health:\x1b[32m${r.healthScore}%\x1b[0m | K20k:${r.isKind20000Compatible ? '\x1b[32mYES\x1b[0m' : '\x1b[90mNO\x1b[0m'}`;
        });
        return {
          text: `\x1b[1;35m=== GeoRelay Discovery Pool (Privacy: ${this.state.geoPrivacyMode.toUpperCase()}) ===\x1b[0m\n${lines.join('\n')}\n\x1b[90mType "pin <relay-id>" to persist trusted relay pin without disclosing location.\x1b[0m`,
        };
      }

      case 'pin': {
        if (!args) return { text: 'Usage: pin <relay-id>' };
        const relay = georelaysService.getRelayById(args);
        if (relay) {
          const pinned = !relay.isPinned;
          georelaysService.pinRelay(args, pinned);
          if (pinned && !this.state.pinnedRelayIds.includes(args)) {
            this.state.pinnedRelayIds.push(args);
          } else if (!pinned) {
            this.state.pinnedRelayIds = this.state.pinnedRelayIds.filter((id) => id !== args);
          }
          return {
            text: `${pinned ? '\x1b[32m[PINNED]\x1b[0m' : '\x1b[33m[UNPINNED]\x1b[0m'} relay ${relay.name} (${relay.url}) persisted to SQLite.`,
          };
        }
        return { text: `\x1b[31mRelay "${args}" not found in discovery cache.\x1b[0m`, isError: true };
      }

      case 'mesh': {
        if (parts[1] === 'on') {
          this.state.localMeshOptIn = true;
          return {
            text: '\x1b[1;32m[MESH OPT-IN ENABLED]\x1b[0m BLE and UDP subnet advertisements active on port 37428.',
          };
        }
        if (parts[1] === 'off') {
          this.state.localMeshOptIn = false;
          return {
            text: '\x1b[33m[MESH OPT-IN DISABLED]\x1b[0m Physical radio scans halted. BitChat will fallback to Nostr Kind 20000 relays.',
          };
        }
        if (parts[1] === 'peers' || parts[1] === 'scan') {
          const res = bitchatService.handleIrcCommand('/peers', this.state.userKeyPair.npub, this.state.localMeshOptIn, georelaysService.getRelays());
          return { text: `\x1b[33m${res.output}\x1b[0m`, scheme: 'bitchat' };
        }
        return {
          text: `Local Mesh Status: ${this.state.localMeshOptIn ? '\x1b[32mENABLED\x1b[0m' : '\x1b[33mDISABLED\x1b[0m'}\nUsage: mesh [on|off|scan|peers]`,
        };
      }

      case 'outbox': {
        const sub = parts[1]?.toLowerCase();
        if (sub === 'flush') {
          try {
            const res = await fetch('/api/bitchat/flush-outbox', { method: 'POST' });
            const data = await res.json();
            return {
              text: `\x1b[1;32m[OUTBOX FLUSH COMPLETE]\x1b[0m Flushed: ${data.flushed} | Remaining Pending: ${data.remaining}`,
            };
          } catch {
            return { text: '\x1b[31mUnable to flush outbox queue.\x1b[0m', isError: true };
          }
        }
        try {
          const res = await fetch('/api/bitchat/outbox');
          const data = await res.json();
          const lines = (data.pending || []).map(
            (m: any) => `  • \x1b[33m[${m.channel}]\x1b[0m <${m.sender}> retries:${m.retryCount} — ${m.content}`
          );
          return {
            text: `\x1b[1;33m=== BitChat Store-and-Forward Outbox (${data.count || 0} pending) ===\x1b[0m\n${
              lines.length > 0 ? lines.join('\n') : '  \x1b[32m(All messages delivered — outbox empty)\x1b[0m'
            }\n\x1b[90mRun "outbox flush" to force delivery retry.\x1b[0m`,
          };
        } catch {
          return { text: 'Outbox inspection unavailable offline.' };
        }
      }

      case 'geo': {
        if (parts[1] === 'coarse') {
          this.state.geoPrivacyMode = 'coarse';
          return { text: '\x1b[32m[PRIVACY] Geo mode set to COARSE (~15km regional fuzzing).\x1b[0m' };
        }
        if (parts[1] === 'pinned') {
          this.state.geoPrivacyMode = 'pinned_only';
          return { text: '\x1b[32m[PRIVACY] Geo mode set to PINNED_ONLY (zero location disclosed).\x1b[0m' };
        }
        if (parts[1] === 'off' || parts[1] === 'disabled') {
          this.state.geoPrivacyMode = 'disabled';
          return { text: '\x1b[33m[PRIVACY] Geo fuzzing DISABLED (full coordinates visible).\x1b[0m' };
        }
        return {
          text: `Current Geo Privacy Mode: \x1b[36m${this.state.geoPrivacyMode}\x1b[0m\nOptions: geo coarse | geo pinned | geo off`,
        };
      }

      case 'psiphon': {
        if (parts[1] === 'on') {
          this.state.psiphonActive = true;
          return { text: '\x1b[32m[PSIPHON] Anti-censorship egress tunnel ACTIVATED (SOCKS5 proxy core).\x1b[0m' };
        }
        if (parts[1] === 'off') {
          this.state.psiphonActive = false;
          return { text: '\x1b[33m[PSIPHON] Egress tunnel DEACTIVATED. Using SCION / Direct IP.\x1b[0m' };
        }
        return { text: `Psiphon Egress: ${this.state.psiphonActive ? '\x1b[32mACTIVE\x1b[0m' : '\x1b[90mBYPASSED\x1b[0m'}` };
      }

      case 'cf':
      case 'tunnel': {
        const sub = parts[1]?.toLowerCase();
        if (sub === 'on') {
          this.state.cloudflareActive = true;
          return {
            text: '\x1b[1;32m[CLOUDFLARE]\x1b[0m cloudflared QUIC Anycast Tunnel EGRESS ACTIVATED via nearest Edge PoP (ZRH/FRA).',
          };
        }
        if (sub === 'off') {
          this.state.cloudflareActive = false;
          return {
            text: '\x1b[33m[CLOUDFLARE]\x1b[0m Cloudflare Tunnel egress DEACTIVATED. Returning to SCION / Direct IP.',
          };
        }
        if (sub === 'yaml') {
          try {
            const res = await fetch('/api/cloudflare/config-yaml', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({}),
            });
            if (res.ok) {
              const data = await res.json();
              return { text: `\x1b[1;36m=== Generated cloudflared config.yml ===\x1b[0m\n\x1b[32m${data.configYaml}\x1b[0m` };
            }
          } catch {}
        }
        try {
          const res = await fetch('/api/cloudflare/telemetry');
          if (res.ok) {
            const cf = await res.json();
            const pops = (cf.pops || [])
              .map(
                (p: any) =>
                  `  • \x1b[36m${p.popCode}\x1b[0m (${p.city.padEnd(10)}) [${p.protocol.toUpperCase()}] EWMA:\x1b[32m${p.ewmaRttMs ?? p.rttMs}ms\x1b[0m | Conns:${p.activeConnections} | ${
                    p.status === 'CONNECTED' ? '\x1b[32mCONNECTED\x1b[0m' : '\x1b[90mSTANDBY\x1b[0m'
                  }`
              )
              .join('\n');
            return {
              text: `\x1b[1;32m=== Cloudflare Tunnels & Edge Systems (${this.state.cloudflareActive ? 'ACTIVE' : 'STANDBY'}) ===\x1b[0m
\x1b[90mDaemon:\x1b[0m     ${cf.daemon}
\x1b[90mZero Trust:\x1b[0m ${cf.zeroTrustAccess}
\x1b[90mSplit-Tun:\x1b[0m  ${cf.warpSplitTunnel}

Anycast PoPs:
${pops}

\x1b[90mUsage: cf [on|off|status|yaml]\x1b[0m`,
            };
          }
        } catch {}
        return { text: `Cloudflare Tunnel Egress: ${this.state.cloudflareActive ? 'ACTIVE' : 'STANDBY'}. Usage: cf [on|off|status|yaml]` };
      }

      case 'websearch':
      case 'gsearch': {
        if (!args) return { text: 'Usage: websearch <query> (Uses gemini-4-hydrogen with Google Search grounding)' };
        try {
          const res = await fetch('/api/ai/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: args }),
          });
          const data = await res.json();
          if (!res.ok) {
            return { text: `\x1b[31mSearch Grounding Error: ${data.error || res.statusText}\x1b[0m`, isError: true };
          }
          const sources = (data.groundingSources || [])
            .map((s: any, idx: number) => `  \x1b[36m[${idx + 1}] ${s.title}\x1b[0m -> ${s.uri}`)
            .join('\n');
          return {
            text: `\x1b[1;36m=== Google Search Grounded Intelligence (${data.modelUsed}) ===\x1b[0m\n\x1b[90mQuery:\x1b[0m ${args}\n\n${data.text}${
              sources ? `\n\n\x1b[1;32mVerified Grounding Sources:\x1b[0m\n${sources}` : ''
            }`,
          };
        } catch (err: any) {
          return { text: `\x1b[31mSearch Grounding failed: ${err?.message || 'Network error'}\x1b[0m`, isError: true };
        }
      }

      case 'ask': {
        if (!args) return { text: 'Usage: ask <prompt> (Queries Android-Mesh-Browser--Runixlabs Gemini intelligence with diagnostic tools)' };
        try {
          const res = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              history: [],
              message: args,
              modelTier: 'general',
              systemRole: 'architect',
              useSearchGrounding: false,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            return { text: `\x1b[31mGemini Error: ${data.error || res.statusText}\x1b[0m`, isError: true };
          }
          const toolsBadge =
            Array.isArray(data.toolsExecuted) && data.toolsExecuted.length > 0
              ? `\n\x1b[35m[Tools Executed]: ${data.toolsExecuted.map((t: any) => `${t.name} (${t.summary})`).join(' | ')}\x1b[0m\n`
              : '';
          return {
            text: `\x1b[1;35m=== Android-Mesh-Browser--Runixlabs AI (${data.modelUsed}) ===\x1b[0m${toolsBadge}\n${data.text}`,
          };
        } catch (err: any) {
          return { text: `\x1b[31mGemini request failed: ${err?.message || 'Network error'}\x1b[0m`, isError: true };
        }
      }

      case 'termux':
      case 'dex':
      case 'edge': {
        return {
          text: `\x1b[1;32m=== Samsung DeX & Termux Bare-Metal Edge Telemetry ===\x1b[0m
\x1b[90mHardware:\x1b[0m Samsung Galaxy Tab S9 (Snapdragon 8 Gen 2, ARM64)
\x1b[90mRuntime:\x1b[0m  Bare-Metal Termux (No PRoot, No Docker)
\x1b[90mStorage:\x1b[0m  Embedded SQLite WAL + FTS5 + 256MB mmap (PRAGMA mmap_size = 268435456)
\x1b[90mMesh:\x1b[0m     UDP Broadcaster (Port 37428) + ChaCha20-Poly1305 AEAD + Outbox Queue
\x1b[90mSCION:\x1b[0m    Standalone Multi-Path EWMA Specialist (Zero sciond requirement)
\x1b[90mPOSIX:\x1b[0m    $PREFIX = /data/data/com.termux/files/usr | $HOME = /data/data/com.termux/files/home`,
        };
      }

      case 'net': {
        const sub = (parts[1] || 'status').toLowerCase();
        try {
          if (sub === 'probe') {
            const res = await fetch('/api/network/probe', { method: 'POST' });
            const data = await res.json();
            const winner = data.raceResult
              ? `${data.raceResult.winnerLabel} (${data.raceResult.elapsedMs}ms, aborted ${data.raceResult.abortedCandidates.length})`
              : 'none (fallback active)';
            return {
              text: `\x1b[1;36m=== Happy Eyeballs Multi-Path Probe ===\x1b[0m
\x1b[90mWinner:\x1b[0m ${winner}
\x1b[90mCaptive Portal:\x1b[0m ${data.captivePortalSuspected ? '\x1b[33mSUSPECTED\x1b[0m' : '\x1b[32mClear\x1b[0m'}
\x1b[90mRecommended:\x1b[0m ${data.snapshot?.recommendedTransport || 'unknown'}`,
            };
          }
          const res = await fetch('/api/network/resilience');
          const data = await res.json();
          const lines = (data.ladder || [])
            .map((t: any, i: number) => `  #${i + 1} ${t.label.padEnd(25)} ${String(t.ewmaRttMs).padStart(4)}ms  [${t.status}]`)
            .join('\n');
          return {
            text: `\x1b[1;36m=== Adaptive Transport Ladder ===\x1b[0m
\x1b[90mLink:\x1b[0m ${data.networkState?.connectionType || 'unknown'} · ${data.networkState?.effectiveType || 'unknown'} · online=${data.networkState?.online}
\x1b[90mRecommended:\x1b[0m \x1b[32m${data.recommendedTransport}\x1b[0m
${lines}`,
          };
        } catch (err: any) {
          return { text: `\x1b[31mNetwork resilience check failed: ${err?.message || 'offline'}\x1b[0m`, isError: true };
        }
      }

      case 'governor': {
        try {
          const res = await fetch('/api/network/resilience');
          const data = await res.json();
          const g = data.governor;
          return {
            text: `\x1b[1;32m=== Adaptive Power Governor ===\x1b[0m
\x1b[90mMode:\x1b[0m            ${String(g?.mode || 'normal').toUpperCase()}
\x1b[90mProbe Interval:\x1b[0m  ${Math.round((g?.probeIntervalMs || 20000) / 1000)}s
\x1b[90mMultipath Fanout:\x1b[0m ${g?.multipathFanout ?? 3}
\x1b[90mBackground:\x1b[0m      ${g?.allowBackgroundProbes ? 'enabled' : 'paused'}
\x1b[90mReason:\x1b[0m          ${g?.reason || 'n/a'}`,
          };
        } catch (err: any) {
          return { text: `\x1b[31mGovernor status unavailable: ${err?.message || 'offline'}\x1b[0m`, isError: true };
        }
      }

      case 'dtn': {
        const sub = (parts[1] || 'status').toLowerCase();
        try {
          if (sub === 'queue') {
            const payload = parts.slice(2).join(' ').trim();
            if (!payload) return { text: 'Usage: dtn queue <message>' };
            const res = await fetch('/api/dtn/bundles', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ payload, channel: this.state.activeBitChatChannel.replace(/^#/, '') || 'general', priority: 'normal' }),
            });
            const data = await res.json();
            return {
              text: `\x1b[32m[DTN]\x1b[0m ${data.deduplicated ? 'Deduplicated' : 'Queued'} bundle sha256:${String(data.bundle?.id || '').slice(0, 14)}…`,
            };
          }
          if (sub === 'sync' || sub === 'prune') {
            const res = await fetch('/api/dtn/prune', { method: 'POST' });
            const data = await res.json();
            return {
              text: `\x1b[32m[DTN]\x1b[0m Pruned ${data.removed || 0} expired bundle(s). Active: ${data.stats?.totalBundles ?? 0}/${data.stats?.maxCapacity ?? 200}.`,
            };
          }
          const res = await fetch('/api/dtn/bundles');
          const data = await res.json();
          return {
            text: `\x1b[1;33m=== DTN Store-and-Forward Bundle Queue ===\x1b[0m
\x1b[90mTotal:\x1b[0m ${data.stats?.totalBundles ?? 0}/${data.stats?.maxCapacity ?? 200} · \x1b[90mCritical:\x1b[0m ${data.stats?.criticalBundles ?? 0}
${(data.bundles || []).slice(0, 8).map((b: any) => `  • [${b.priority}] sha256:${b.id.slice(0, 10)} (${b.hops}/${b.maxHops} hops): ${b.payload.slice(0, 50)}`).join('\n') || '  (queue empty)'}`,
          };
        } catch (err: any) {
          return { text: `\x1b[31mDTN command failed: ${err?.message || 'offline'}\x1b[0m`, isError: true };
        }
      }

      case 'broadcast': {
        if (!args) return { text: 'Usage: broadcast <message>' };
        try {
          const res = await fetch('/api/bitchat/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              channel: this.state.activeBitChatChannel.replace(/^#/, '') || 'general',
              sender: 'Terminal-DeX-Operator',
              senderPubkey: this.state.userKeyPair.npub,
              content: args,
            }),
          });
          const data = await res.json();
          return {
            text: `\x1b[1;33m[UDP-MESH ${data.encrypted ? 'AEAD ChaCha20-Poly1305' : 'CLEARTEXT'}]\x1b[0m Broadcast -> 255.255.255.255:37428\nPayload: "${args}"\n\x1b[90mSHA-256 Idempotency:\x1b[0m ${data.idempotencyKey || 'ok'}`,
          };
        } catch {
          return { text: `[UDP-MESH] Transmitted locally: "${args}"` };
        }
      }

      case 'keys': {
        if (parts[1] === 'ephemeral') {
          const newKeys = nostrService.generateEphemeralIdentity();
          this.state.userKeyPair = {
            npub: newKeys.npub,
            nsec: newKeys.nsec,
            isEphemeral: true,
          };
          return {
            text: `\x1b[1;32m[KEYS] Generated fresh Ephemeral Identity:\x1b[0m\n  NPub: \x1b[36m${newKeys.npub}\x1b[0m\n  NSec: \x1b[90m[In-memory ephemeral - never written to disk]\x1b[0m`,
          };
        }
        if (parts[1] === 'show') {
          return {
            text: `\x1b[1;36mIdentity State:\x1b[0m\n  Type: ${this.state.userKeyPair.isEphemeral ? '\x1b[32mEphemeral (RAM Only)\x1b[0m' : 'User-Configured'}\n  NPub: \x1b[36m${this.state.userKeyPair.npub}\x1b[0m`,
          };
        }
        return { text: 'Usage: keys [ephemeral|show]' };
      }

      case 'search':
      case 'find': {
        if (!args) return { text: 'Usage: search <query> (e.g. search SCION, find berlin, search WAL)' };
        try {
          const res = await fetch(`/api/search?q=${encodeURIComponent(args)}`);
          if (res.ok) {
            const data = await res.json();
            const msgLines = (data.messages || []).map(
              (m: any) => `  • \x1b[33m[MSG ${m.channel}]\x1b[0m <${m.sender}>: ${m.content}`
            );
            const relayLines = (data.relays || []).map(
              (r: any) => `  • \x1b[35m[RELAY]\x1b[0m ${r.name} (${r.city}, ${r.country}) - ${r.url} [\x1b[32m${r.rttMs}ms\x1b[0m]`
            );
            const bmMatches = this.state.bookmarks
              .filter(
                (b) =>
                  b.title.toLowerCase().includes(args.toLowerCase()) ||
                  b.uri.toLowerCase().includes(args.toLowerCase())
              )
              .map((b) => `  • \x1b[36m[BOOKMARK]\x1b[0m ${b.title} -> ${b.uri}`);

            const allLines = [...msgLines, ...relayLines, ...bmMatches];
            return {
              text: `\x1b[1;35m=== SQLite ${String(data.engine || 'FTS5').toUpperCase()} Search Results for "${args}" (${allLines.length} hits) ===\x1b[0m\n${
                allLines.length > 0 ? allLines.join('\n') : '  \x1b[90m(No matching records found)\x1b[0m'
              }`,
            };
          }
        } catch {}
        return { text: `No matches for "${args}".` };
      }

      case 'battery':
      case 'thermal':
      case 'throttle': {
        try {
          const res = await fetch('/api/telemetry/hardware');
          if (res.ok) {
            const hw = await res.json();
            const zones = (hw.thermalZones || [])
              .map((z: any) => {
                const stColor =
                  z.status === 'THROTTLING' ? '\x1b[31m' : z.status === 'WARM' ? '\x1b[33m' : '\x1b[32m';
                return `  • ${z.zone.padEnd(46)} \x1b[36m${z.tempCelsius}°C\x1b[0m ${stColor}[${z.status}]\x1b[0m`;
              })
              .join('\n');

            return {
              text: `\x1b[1;32m=== Hardware, Thermal & Power Governor Telemetry (${hw.telemetrySource}) ===\x1b[0m
\x1b[90mHardware:\x1b[0m   ${hw.hardware}
\x1b[90mBattery:\x1b[0m    \x1b[32m${hw.batteryPercent}%\x1b[0m (${hw.batteryStatus})
\x1b[90mPowerMode:\x1b[0m  ${hw.powerMode === 'NORMAL' ? '\x1b[32mNORMAL\x1b[0m' : `\x1b[33m${hw.powerMode}\x1b[0m`} | Governor: ${hw.powerGovernor}
\x1b[90mLoad / RSS:\x1b[0m 1m=${hw.systemLoadAvg1m} | RSS=${hw.processRssMb}MB | Wake-Lock: ${hw.termuxWakeLock ? 'ACQUIRED' : 'SAVING'}

Thermal Zones:
${zones}`,
            };
          }
        } catch {}
        return { text: 'Hardware telemetry endpoint unreachable.' };
      }

      case 'encrypt': {
        const sub = parts[1]?.toLowerCase();
        if (sub === 'on' || sub === 'enable') {
          try {
            await fetch('/api/mesh/encryption', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ enabled: true }),
            });
          } catch {}
          return {
            text: `\x1b[1;32m[SECURITY] ChaCha20-Poly1305 AEAD frame encryption ACTIVATED.\x1b[0m\nUDP datagrams on port 37428 use HKDF-SHA256 key + 12B nonce + 16B Poly1305 tag.`,
          };
        }
        if (sub === 'off' || sub === 'disable') {
          try {
            await fetch('/api/mesh/encryption', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ enabled: false }),
            });
          } catch {}
          return {
            text: `\x1b[33m[SECURITY] Frame encryption DEACTIVATED.\x1b[0m Transmitting cleartext interoperable UDP JSON frames.`,
          };
        }
        try {
          const res = await fetch('/api/mesh/encryption');
          if (res.ok) {
            const st = await res.json();
            return {
              text: `\x1b[1;36m=== UDP Wire Encryption Status ===\x1b[0m
State:     ${st.encryptionActive ? '\x1b[32mACTIVE\x1b[0m' : '\x1b[33mCLEARTEXT\x1b[0m'}
Cipher:    ${st.cipherSuite}
Encrypted: ${st.totalEncryptedPackets} pkts | Decrypted: ${st.totalDecryptedPackets} pkts | Auth Drops: ${st.totalAuthFailures}`,
            };
          }
        } catch {}
        return { text: 'Usage: encrypt [on|off|status]' };
      }

      case 'clipboard': {
        const action = parts[1]?.toLowerCase();
        if (action === 'copy') {
          try {
            if (navigator.clipboard) {
              await navigator.clipboard.writeText(this.state.currentUri);
              return { text: `\x1b[32m[CLIPBOARD] Copied current URI:\x1b[0m ${this.state.currentUri}` };
            }
          } catch {}
          return { text: `[CLIPBOARD] Current URI: ${this.state.currentUri}` };
        }
        if (action === 'paste') {
          try {
            if (navigator.clipboard) {
              const text = await navigator.clipboard.readText();
              if (text) return this.navigateToUri(text.trim());
            }
          } catch {}
          return { text: '\x1b[33m[CLIPBOARD] Empty or permission denied.\x1b[0m' };
        }
        return { text: 'Usage: clipboard [copy|paste]' };
      }

      case 'coordinator': {
        const plan = coordinatorService.generatePlan(this.state.currentUri, this.state);
        if (parts[1] === 'trace') {
          const traceLines = plan.executionTrace.map(
            (t) =>
              `  \x1b[32m[${t.status.toUpperCase()}]\x1b[0m \x1b[36m${t.step.padEnd(24)}\x1b[0m (${t.agent}) ${t.durationMs}ms - ${t.detail}`
          );
          return {
            text: `\x1b[1;35m=== Coordinator Execution Trace for ${this.state.currentUri} ===\x1b[0m\n${traceLines.join('\n')}`,
            plan,
          };
        }
        const bidLines = plan.bids.map(
          (b) =>
            `  • \x1b[37m${b.agentName.padEnd(36)}\x1b[0m Score: \x1b[32m${String(b.score).padEnd(4)}\x1b[0m Latency: \x1b[36m${b.estimatedLatencyMs}ms\x1b[0m\n    \x1b[90mRationale:\x1b[0m ${b.rationale}`
        );
        return {
          text: `\x1b[1;35m=== Multi-Agent Coordinator Plan ===\x1b[0m
\x1b[90mTarget:\x1b[0m    ${plan.targetUri} [Scheme: ${plan.parsedScheme}]
\x1b[90mSelected:\x1b[0m  \x1b[32m${plan.primaryAgent}\x1b[0m
\x1b[90mTransport:\x1b[0m \x1b[36m${plan.selectedTransport}\x1b[0m (Ladder: ${plan.fallbackTransportLadder.join(' -> ') || 'None'})
\x1b[90mSCION AS:\x1b[0m  ${plan.scionPath?.isdAs || 'Direct'}

\x1b[1;36mSpecialist Bids:\x1b[0m
${bidLines.join('\n')}`,
          plan,
        };
      }

      case 'open':
      case 'goto': {
        if (!args) return { text: 'Usage: open <url> (e.g. https://... or nostr:... or bitchat:...)' };
        return this.navigateToUri(args);
      }

      default: {
        if (
          trimmed.startsWith('http://') ||
          trimmed.startsWith('https://') ||
          trimmed.startsWith('nostr:') ||
          trimmed.startsWith('bitchat:')
        ) {
          return this.navigateToUri(trimmed);
        }
        return {
          text: `\x1b[31mUnknown command "${cmd}".\x1b[0m Type \x1b[32m"help"\x1b[0m for command list, or \x1b[36m"open <url>"\x1b[0m to navigate.`,
          isError: true,
        };
      }
    }
  }

  public async navigateToUri(rawUri: string): Promise<CommandExecutionOutput> {
    const plan = coordinatorService.generatePlan(rawUri, this.state);
    this.state.currentUri = rawUri;

    this.state.history.push({
      id: `hist-${Date.now()}`,
      uri: rawUri,
      title: rawUri,
      scheme: plan.parsedScheme,
      timestamp: new Date().toLocaleTimeString(),
      transport: plan.selectedTransport,
    });
    this.state.historyIndex = this.state.history.length - 1;

    let renderedContent = '';

    if (plan.parsedScheme === 'http' || plan.parsedScheme === 'https') {
      const response = await netstackService.fetchUrl(
        rawUri,
        this.state.psiphonActive,
        plan.scionPath,
        this.state.cloudflareActive
      );
      renderedContent = response.sanitizedText;
    } else if (plan.parsedScheme === 'nostr') {
      const relays = plan.selectedRelays || georelaysService.getRelays();
      const nostrRes = await nostrService.resolveUriAsync(rawUri, relays, false);
      renderedContent = nostrRes.renderedText;
    } else if (plan.parsedScheme === 'bitchat') {
      const channelTarget = rawUri.replace(/^bitchat:/i, '') || '#mesh-berlin';
      this.state.activeBitChatChannel = channelTarget.startsWith('#') ? channelTarget : `#${channelTarget}`;
      const msgs = bitchatService.getMessages(this.state.activeBitChatChannel);
      const msgLines = msgs.map(
        (m) =>
          `\x1b[90m[${m.timestamp}]\x1b[0m \x1b[33m<${m.sender}>\x1b[0m \x1b[90m(${m.transportUsed.replace('_', ' ')})\x1b[0m ${m.content}`
      );
      renderedContent = `\x1b[1;33m=== BitChat Room: ${this.state.activeBitChatChannel} ===\x1b[0m
Mode: Dual-Transport (1. Local Mesh UDP/BLE -> 2. Nostr Kind 20000 Relay)
Local Mesh Opt-In: ${this.state.localMeshOptIn ? '\x1b[32mENABLED\x1b[0m' : '\x1b[33mOPT-IN REQUIRED (run "mesh on")\x1b[0m'}
Active Messages in Room:
${msgLines.length > 0 ? msgLines.join('\n') : '  (No messages yet in this channel. Send one with /msg)'}

\x1b[90mType "/msg ${this.state.activeBitChatChannel} <message>" or "/join <channel>" to interact.\x1b[0m`;
    } else {
      renderedContent = `[Internal Navigation Target: ${rawUri}]`;
    }

    const headerBar = `\x1b[1;36m[Android-Mesh-Browser--Runixlabs]\x1b[0m ${rawUri}
\x1b[90mAgent:\x1b[0m ${plan.primaryAgent} | \x1b[90mTransport:\x1b[0m \x1b[32m${plan.selectedTransport}\x1b[0m | \x1b[90mSCION:\x1b[0m \x1b[34m${plan.scionPath?.isdAs.split(' ')[0] || 'Direct'}\x1b[0m
──────────────────────────────────────────────────────────────────────────`;

    return {
      text: `${headerBar}\n${renderedContent}`,
      plan,
      scheme: plan.parsedScheme,
    };
  }
}

export const browserEngine = new BrowserEngine();
