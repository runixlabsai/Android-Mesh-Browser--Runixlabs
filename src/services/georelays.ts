import { GeoRelay, PrivacyGeoMode } from '../types/meshbrowser';
import { INITIAL_GEO_RELAYS } from '../data/seedData';

export class GeoRelaysService {
  private relays: GeoRelay[] = [...INITIAL_GEO_RELAYS];

  public getRelays(): GeoRelay[] {
    return this.relays;
  }

  public getRelayById(id: string): GeoRelay | undefined {
    return this.relays.find((r) => r.id === id);
  }

  public async syncFromServer(): Promise<GeoRelay[]> {
    try {
      const res = await fetch('/api/georelays');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.relays) && data.relays.length > 0) {
          this.relays = data.relays;
        }
      }
    } catch {}
    return this.relays;
  }

  public pinRelay(relayId: string, pinned: boolean): void {
    const r = this.relays.find((rel) => rel.id === relayId);
    if (r) {
      r.isPinned = pinned;
    }
    fetch('/api/georelays/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: relayId, isPinned: pinned }),
    }).catch(() => {});
  }

  public getScoredRelays(
    privacyMode: PrivacyGeoMode,
    preferKind20000 = false
  ): Array<GeoRelay & { compositeScore: number }> {
    return this.relays
      .filter((r) => {
        if (privacyMode === 'pinned_only') return r.isPinned;
        return true;
      })
      .map((relay) => {
        let score = relay.healthScore * 1.6 - relay.rttMs * 0.5;
        if (relay.isPinned) score += 30;
        if (preferKind20000 && relay.isKind20000Compatible) score += 25;
        if (relay.isNostrRestBridge) score += 10;

        const blurredLat = privacyMode === 'coarse' ? Math.round(relay.lat * 10) / 10 : relay.lat;
        const blurredLng = privacyMode === 'coarse' ? Math.round(relay.lng * 10) / 10 : relay.lng;

        return {
          ...relay,
          lat: blurredLat,
          lng: blurredLng,
          compositeScore: Math.max(0, Math.round(score)),
        };
      })
      .sort((a, b) => b.compositeScore - a.compositeScore);
  }

  public probeAllRelays(): void {
    this.relays.forEach((r) => {
      const jitter = Math.random() * 6 - 3;
      r.rttMs = Math.max(8, Math.round(0.3 * (r.rttMs + jitter) + 0.7 * r.rttMs));
      r.lastChecked = 'Just now';
    });
    fetch('/api/georelays/probe', { method: 'POST' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.relays) {
          this.relays = data.relays;
        }
      })
      .catch(() => {});
  }
}

export const georelaysService = new GeoRelaysService();
