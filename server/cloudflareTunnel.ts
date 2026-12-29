/**
 * Cloudflare Tunnels (cloudflared) & Zero Trust Systems Integration
 * Coordinates QUIC/HTTP2 Anycast tunnels, EWMA PoP telemetry, circuit breakers,
 * ingress routing rules, Access policies, and Termux ARM64 daemon configuration.
 */

import { meshEvents } from './events.js';
import { auditLog } from './auditLog.js';

export interface CloudflareEdgeNode {
  popCode: string;
  city: string;
  protocol: 'quic' | 'http2';
  rttMs: number;
  ewmaRttMs: number;
  rttHistory: number[];
  activeConnections: number;
  circuitState: 'CLOSED' | 'HALF_OPEN' | 'OPEN';
  status: 'CONNECTED' | 'STANDBY';
}

export interface CloudflareIngressProfile {
  tunnelName: string;
  tunnelUuid: string;
  hostname: string;
  serviceTarget: string;
  protocol: 'quic' | 'http2';
  accessPolicy: string;
}

export const DEFAULT_CLOUDFLARE_POPS: CloudflareEdgeNode[] = [
  { popCode: 'ZRH', city: 'Zurich', protocol: 'quic', rttMs: 9, ewmaRttMs: 9.0, rttHistory: [11, 10, 9, 10, 9], activeConnections: 4, circuitState: 'CLOSED', status: 'CONNECTED' },
  { popCode: 'FRA', city: 'Frankfurt', protocol: 'quic', rttMs: 16, ewmaRttMs: 16.0, rttHistory: [18, 17, 15, 16, 16], activeConnections: 4, circuitState: 'CLOSED', status: 'CONNECTED' },
  { popCode: 'AMS', city: 'Amsterdam', protocol: 'http2', rttMs: 21, ewmaRttMs: 21.0, rttHistory: [24, 22, 20, 22, 21], activeConnections: 2, circuitState: 'CLOSED', status: 'STANDBY' },
  { popCode: 'IAD', city: 'Ashburn', protocol: 'quic', rttMs: 74, ewmaRttMs: 74.0, rttHistory: [78, 75, 73, 76, 74], activeConnections: 0, circuitState: 'CLOSED', status: 'STANDBY' },
];

export function probeCloudflarePops(): CloudflareEdgeNode[] {
  const prevBest = DEFAULT_CLOUDFLARE_POPS.find((p) => p.status === 'CONNECTED')?.popCode;
  for (const pop of DEFAULT_CLOUDFLARE_POPS) {
    const jitter = Math.floor(Math.random() * 5) - 2;
    pop.rttMs = Math.max(4, pop.rttMs + jitter);
    pop.ewmaRttMs = Math.round((0.3 * pop.rttMs + 0.7 * pop.ewmaRttMs) * 10) / 10;
    pop.rttHistory = [...pop.rttHistory.slice(-15), pop.ewmaRttMs];
  }
  const ranked = [...DEFAULT_CLOUDFLARE_POPS]
    .filter((p) => p.circuitState !== 'OPEN')
    .sort((a, b) => a.ewmaRttMs - b.ewmaRttMs);
  const newBest = ranked[0];
  if (newBest && prevBest && newBest.popCode !== prevBest) {
    newBest.status = 'CONNECTED';
    meshEvents.publish('failover_triggered', {
      layer: 'cloudflare',
      fromPop: prevBest,
      toPop: newBest.popCode,
      ewmaRttMs: newBest.ewmaRttMs,
    });
    auditLog.append('failover', 'warn', `Cloudflare edge promoted ${prevBest} -> ${newBest.popCode}`, {
      fromPop: prevBest,
      toPop: newBest.popCode,
      ewmaRttMs: newBest.ewmaRttMs,
    });
  }
  meshEvents.publish('cf_updated', {
    bestPop: newBest?.popCode || DEFAULT_CLOUDFLARE_POPS[0].popCode,
    ewmaRttMs: newBest?.ewmaRttMs || DEFAULT_CLOUDFLARE_POPS[0].ewmaRttMs,
  });
  return DEFAULT_CLOUDFLARE_POPS;
}

export function generateCloudflaredConfigYaml(profile: CloudflareIngressProfile): string {
  return `# ==============================================================================
# cloudflared Tunnel Configuration (Android-Mesh-Browser--Runixlabs Zero-Trust Edge Ingress)
# Protocol: ${profile.protocol.toUpperCase()} | Access: ${profile.accessPolicy}
# ==============================================================================
tunnel: ${profile.tunnelUuid}
credentials-file: /data/data/com.termux/files/home/.cloudflared/${profile.tunnelUuid}.json
protocol: ${profile.protocol}
ha-connections: 4
metrics: 127.0.0.1:2000

ingress:
  # Primary Android-Mesh-Browser--Runixlabs Web & Terminal UI
  - hostname: ${profile.hostname}
    service: ${profile.serviceTarget}
    originRequest:
      noTLSVerify: false
      connectTimeout: 10s
      http2Origin: true

  # Gemini Live Voice WebSocket Bridge
  - hostname: ${profile.hostname}
    path: /ws/live
    service: ws://127.0.0.1:3000

  # Nostr Relay WebSocket & nostr-rest Bridge
  - hostname: relay.${profile.hostname}
    service: http://127.0.0.1:3000

  # Catch-all required by cloudflared
  - service: http_status:404
`;
}

export function generateCloudflaredTermuxScript(tunnelName: string): string {
  return `#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
PREFIX="\${PREFIX:-/data/data/com.termux/files/usr}"
SERVICE_DIR="\${PREFIX}/var/service/cloudflared"

if ! command -v cloudflared >/dev/null 2>&1; then
  pkg update -y && pkg install -y cloudflared
fi

mkdir -p "\${SERVICE_DIR}/log"
cat << 'EOF' > "\${SERVICE_DIR}/run"
#!/data/data/com.termux/files/usr/bin/sh
exec 2>&1
termux-wake-lock 2>/dev/null || true
exec cloudflared tunnel --no-autoupdate --protocol quic run ${tunnelName}
EOF
chmod 755 "\${SERVICE_DIR}/run"
sv-enable cloudflared || true
echo "[✓] cloudflared runit service provisioned for tunnel: ${tunnelName}"
`;
}

export function getCloudflareSystemTelemetry() {
  return {
    daemon: 'cloudflared (Argo QUIC Multiplexer)',
    activeProtocol: 'quic',
    haConnections: 4,
    zeroTrustAccess: 'JWT + Device Posture Ready',
    warpSplitTunnel: 'RFC1918 + SCION ISD17 Bypass',
    pops: DEFAULT_CLOUDFLARE_POPS,
  };
}
