import { EventEmitter } from 'node:events';

export type MeshEventType =
  | 'udp_packet'
  | 'peer_discovered'
  | 'outbox_flushed'
  | 'encryption_toggled'
  | 'key_rotated'
  | 'replay_rejected'
  | 'scion_probed'
  | 'failover_triggered'
  | 'relay_updated'
  | 'relay_message'
  | 'webrtc_signal'
  | 'cf_updated'
  | 'netstack_fetch'
  | 'audit_event'
  | 'network_transition'
  | 'network_probed'
  | 'heartbeat';

export interface MeshEventPayload {
  type: MeshEventType;
  timestamp: string;
  data: Record<string, any>;
}

class MeshEventBus extends EventEmitter {
  private recentEvents: MeshEventPayload[] = [];
  private readonly maxRecent = 50;

  public publish(type: MeshEventType, data: Record<string, any>): MeshEventPayload {
    const payload: MeshEventPayload = {
      type,
      timestamp: new Date().toISOString(),
      data,
    };
    this.recentEvents.push(payload);
    if (this.recentEvents.length > this.maxRecent) {
      this.recentEvents.shift();
    }
    this.emit('mesh_event', payload);
    return payload;
  }

  public getRecentEvents(): MeshEventPayload[] {
    return [...this.recentEvents];
  }
}

export const meshEvents = new MeshEventBus();
meshEvents.setMaxListeners(100);
