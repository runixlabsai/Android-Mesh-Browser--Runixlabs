import { ScionPath } from '../types/meshbrowser';
import { INITIAL_SCION_PATHS } from '../data/seedData';

export class ScionService {
  private paths: ScionPath[] = [...INITIAL_SCION_PATHS];

  public getPaths(): ScionPath[] {
    return this.paths;
  }

  public async syncFromServer(): Promise<ScionPath[]> {
    try {
      const res = await fetch('/api/scion/paths');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.paths) && data.paths.length > 0) {
          this.paths = data.paths;
        }
      }
    } catch {}
    return this.paths;
  }

  public selectPath(pathId: string): void {
    this.paths.forEach((p) => {
      p.selected = p.id === pathId;
    });
    fetch('/api/scion/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pathId }),
    }).catch(() => {});
  }

  public getSelectedPath(): ScionPath {
    return this.paths.find((p) => p.selected) || this.paths[0];
  }

  public scorePaths(): ScionPath[] {
    return this.paths
      .map((p) => {
        const rtt = p.ewmaRttMs ?? p.latencyMs;
        const latencyPenalty = rtt * 0.4;
        const cryptoBonus = p.cryptoValid ? 25 : -100;
        const bwBonus = Math.min(20, p.bandwidthMbps / 50);
        const breakerPenalty = p.circuitState === 'OPEN' ? -60 : p.circuitState === 'HALF_OPEN' ? -15 : 0;
        const computedScore = Math.max(10, Math.min(100, Math.round(75 - latencyPenalty + cryptoBonus + bwBonus + breakerPenalty)));
        p.score = computedScore;
        return p;
      })
      .sort((a, b) => b.score - a.score);
  }

  public probeBeacons(): void {
    this.paths.forEach((p) => {
      const jitter = Math.random() * 2 - 1;
      p.latencyMs = Math.max(5, Math.round((p.latencyMs + jitter) * 10) / 10);
      p.ewmaRttMs = Math.round((0.3 * p.latencyMs + 0.7 * (p.ewmaRttMs ?? p.latencyMs)) * 10) / 10;
    });
    fetch('/api/scion/probe', { method: 'POST' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.paths)) {
          this.paths = data.paths;
        }
      })
      .catch(() => {});
  }
}

export const scionService = new ScionService();
