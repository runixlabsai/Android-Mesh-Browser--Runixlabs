import { BitChatMessage, MeshPeer, TransportType, GeoRelay } from '../types/meshbrowser';
import { INITIAL_BITCHAT_MESSAGES, INITIAL_LOCAL_MESH_PEERS } from '../data/seedData';
import { nostrService } from './nostr';

export interface BitChatDispatchResult {
  message: BitChatMessage;
  transportUsed: TransportType;
  fallbackTriggered: boolean;
  channel: string;
  outputLog: string;
}

export class BitChatService {
  private messages: BitChatMessage[] = [...INITIAL_BITCHAT_MESSAGES];
  private localPeers: MeshPeer[] = [...INITIAL_LOCAL_MESH_PEERS];
  private currentChannel: string = '#mesh-berlin';

  public getMessages(channel?: string): BitChatMessage[] {
    const targetChannel = channel || this.currentChannel;
    return this.messages.filter(m => m.channel === targetChannel);
  }

  public getAllMessages(): BitChatMessage[] {
    return this.messages;
  }

  public getPeers(): MeshPeer[] {
    return this.localPeers;
  }

  public getCurrentChannel(): string {
    return this.currentChannel;
  }

  public setCurrentChannel(channel: string): void {
    if (!channel.startsWith('#')) {
      channel = `#${channel}`;
    }
    this.currentChannel = channel;
  }

  private persistToEdgeDaemon(
    channel: string,
    sender: string,
    senderPubkey: string,
    content: string,
    localMeshOptIn: boolean
  ): void {
    if (typeof fetch !== 'function') return;
    fetch('/api/bitchat/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel,
        sender,
        senderPubkey,
        content,
        queueIfOffline: !localMeshOptIn,
      }),
    }).catch(() => {
      // Offline browser sandbox fallback — local memory retains message
    });
  }

  /**
   * Dispatches a message following the required preference order:
   * 1. Local mesh transport (if user opted in and peers are active)
   * 2. Nostr relay fallback (Kind 20000 ephemeral event)
   * 3. Optional nostr-rest bridge
   */
  public sendMessage(
    content: string,
    channel: string,
    senderPubkey: string,
    localMeshOptIn: boolean,
    biasedRelays: GeoRelay[],
    forceRestBridge = false
  ): BitChatDispatchResult {
    const activeChannel = channel.startsWith('#') ? channel : `#${channel}`;
    const timestamp = new Date().toLocaleTimeString();

    this.persistToEdgeDaemon(activeChannel, 'local-node', senderPubkey, content, localMeshOptIn);

    // 1. Preference: Local Mesh Transport
    if (localMeshOptIn && this.localPeers.length > 0) {
      const bestPeer = this.localPeers[0];
      const newMsg: BitChatMessage = {
        id: `msg_mesh_${Date.now()}`,
        channel: activeChannel,
        sender: 'local-node',
        senderPubkey,
        content,
        timestamp,
        transportUsed: 'local_mesh_ble',
        hops: bestPeer.hops,
      };

      this.messages.push(newMsg);
      return {
        message: newMsg,
        transportUsed: 'local_mesh_ble',
        fallbackTriggered: false,
        channel: activeChannel,
        outputLog: `[BitChat Mesh Direct] Sent via BLE link (${bestPeer.alias}, RSSI: ${bestPeer.rssi}dBm, Hop: ${bestPeer.hops}). Zero internet packets emitted.`
      };
    }

    // 2. Preference Fallback: Nostr Relay (Kind 20000 ephemeral broadcast)
    const relay = biasedRelays.find(r => r.isKind20000Compatible) || biasedRelays[0];
    const k20000Event = nostrService.publishKind20000(activeChannel, content, senderPubkey, biasedRelays);

    if (forceRestBridge && relay.isNostrRestBridge) {
      // 3. Optional REST bridge fallback
      const restMsg: BitChatMessage = {
        id: `msg_rest_${Date.now()}`,
        channel: activeChannel,
        sender: 'local-node',
        senderPubkey,
        content,
        timestamp,
        transportUsed: 'nostr_rest_bridge',
        kind20000EventId: k20000Event.id,
        relayUrl: relay.url,
      };
      this.messages.push(restMsg);
      return {
        message: restMsg,
        transportUsed: 'nostr_rest_bridge',
        fallbackTriggered: true,
        channel: activeChannel,
        outputLog: `[BitChat Fallback] Local mesh unavailable. Dispatched via nostr-rest HTTP POST bridge to ${relay.url} (Kind 20000 id: ${k20000Event.id.substring(0, 14)}...).`
      };
    }

    const relayMsg: BitChatMessage = {
      id: `msg_relay_${Date.now()}`,
      channel: activeChannel,
      sender: 'local-node',
      senderPubkey,
      content,
      timestamp,
      transportUsed: 'nostr_relay_websocket',
      kind20000EventId: k20000Event.id,
      relayUrl: relay.url,
    };
    this.messages.push(relayMsg);

    return {
      message: relayMsg,
      transportUsed: 'nostr_relay_websocket',
      fallbackTriggered: true,
      channel: activeChannel,
      outputLog: `[BitChat Fallback] Local mesh ${!localMeshOptIn ? 'opt-in disabled' : 'unreachable'}. Published Kind 20000 ephemeral note to ${relay.name} (${relay.url}). TTL: 3600s.`
    };
  }

  /**
   * Handles IRC-style commands
   */
  public handleIrcCommand(
    commandLine: string,
    senderPubkey: string,
    localMeshOptIn: boolean,
    biasedRelays: GeoRelay[]
  ): { output: string; channelChanged?: string } {
    const parts = commandLine.trim().split(' ');
    const cmd = parts[0].toLowerCase();
    const arg = parts.slice(1).join(' ');

    switch (cmd) {
      case '/join': {
        if (!arg) return { output: 'Usage: /join <#channel>' };
        const newChan = arg.startsWith('#') ? arg : `#${arg}`;
        this.setCurrentChannel(newChan);
        return {
          output: `Joined channel ${newChan}. Type messages or /peers to inspect local mesh neighbors.`,
          channelChanged: newChan
        };
      }
      case '/peers': {
        if (!localMeshOptIn) {
          return {
            output: 'Mesh discovery is OPTED OUT. Run "mesh on" to enable BLE/WiFi peer discovery.'
          };
        }
        const lines = this.localPeers.map(
          p => `  • ${p.alias.padEnd(22)} [${p.transport.toUpperCase()}] RSSI: ${p.rssi}dBm | Hops: ${p.hops} | Bat: ${p.batteryPercent}%`
        );
        return {
          output: `=== Active Local Mesh Neighbors (${this.localPeers.length}) ===\n${lines.join('\n')}`
        };
      }
      case '/msg': {
        if (parts.length < 3) return { output: 'Usage: /msg <target> <message>' };
        const target = parts[1];
        const content = parts.slice(2).join(' ');
        const res = this.sendMessage(content, target, senderPubkey, localMeshOptIn, biasedRelays);
        return { output: res.outputLog };
      }
      case '/mode': {
        return {
          output: `Current channel: ${this.currentChannel} | Mesh Opt-In: ${localMeshOptIn ? 'YES' : 'NO'} | Relays: ${biasedRelays.length}`
        };
      }
      case '/ping': {
        return { output: 'PONG from local mesh controller: RTT <1ms.' };
      }
      default:
        return { output: `Unknown IRC command "${cmd}". Supported: /join, /peers, /msg, /mode, /ping.` };
    }
  }
}

export const bitchatService = new BitChatService();
