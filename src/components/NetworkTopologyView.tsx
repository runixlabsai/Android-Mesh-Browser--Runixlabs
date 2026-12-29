import React, { useState, useEffect, useCallback } from 'react';
import {
  Zap,
  Radio,
  Server,
  Pin,
  PinOff,
  RefreshCw,
  CheckCircle2,
  ArrowRight,
  Cloud,
  Copy,
  Check,
  Plus,
  Trash2,
  Power,
  KeyRound,
  ShieldCheck,
  Activity,
} from 'lucide-react';
import { BrowserSessionState, GeoRelay, ScionPath, MeshPeer } from '../types/meshbrowser';
import { georelaysService } from '../services/georelays';
import { scionService } from '../services/scion';
import { bitchatService } from '../services/bitchat';
import { useAuth } from '../contexts/AuthContext';
import {
  listTunnelConfigs,
  createTunnelConfig,
  updateTunnelConfigStatus,
  deleteTunnelConfig,
  type SavedTunnelConfig,
} from '../services/firestoreRepository';
import { NostrCryptoPanel } from './NostrCryptoPanel';
import { AuditLogPanel } from './AuditLogPanel';
import { ResiliencePanel } from './ResiliencePanel';
import { RttSparkline, ScionHopGraph } from './RttSparkline';

interface CloudflarePop {
  popCode: string;
  city: string;
  protocol: 'quic' | 'http2';
  rttMs: number;
  ewmaRttMs?: number;
  rttHistory?: number[];
  circuitState?: 'CLOSED' | 'HALF_OPEN' | 'OPEN';
  activeConnections: number;
  status: 'CONNECTED' | 'STANDBY';
}

interface CloudflareTelemetry {
  daemon: string;
  activeProtocol: string;
  haConnections: number;
  zeroTrustAccess: string;
  warpSplitTunnel: string;
  pops: CloudflarePop[];
}

interface NetworkTopologyViewProps {
  session: BrowserSessionState;
  onUpdateSession: (updater: (prev: BrowserSessionState) => BrowserSessionState) => void;
}

type NetworkTab = 'scion' | 'resilience' | 'georelays' | 'bitchat_mesh' | 'cloudflare' | 'identity' | 'audit';

export const NetworkTopologyView: React.FC<NetworkTopologyViewProps> = ({
  session,
  onUpdateSession,
}) => {
  const { user, signInWithGoogle, savePreferences } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState<NetworkTab>('scion');
  const [scionPaths, setScionPaths] = useState<ScionPath[]>(scionService.scorePaths());
  const [relays, setRelays] = useState<GeoRelay[]>(georelaysService.getRelays());
  const [meshPeers] = useState<MeshPeer[]>(bitchatService.getPeers());
  const [filterKind20000, setFilterKind20000] = useState(false);
  const [isProbing, setIsProbing] = useState(false);

  // Cloudflare Tunnels & Edge state
  const [cfTelemetry, setCfTelemetry] = useState<CloudflareTelemetry | null>(null);
  const [tunnels, setTunnels] = useState<SavedTunnelConfig[]>([]);
  const [tunnelName, setTunnelName] = useState('android-mesh-browser-runixlabs-edge');
  const [tunnelHostname, setTunnelHostname] = useState('edge.runixlabs.network');
  const [serviceTarget, setServiceTarget] = useState('http://127.0.0.1:3000');
  const [tunnelProtocol, setTunnelProtocol] = useState<'quic' | 'http2'>('quic');
  const [edgePop, setEdgePop] = useState('ZRH');
  const [generatedYaml, setGeneratedYaml] = useState('');
  const [generatedTermuxScript, setGeneratedTermuxScript] = useState('');
  const [copiedYaml, setCopiedYaml] = useState(false);
  const [cfStatusMsg, setCfStatusMsg] = useState<string | null>(null);

  const loadCloudflareData = useCallback(async () => {
    try {
      const res = await fetch('/api/cloudflare/telemetry');
      if (res.ok) {
        const data = await res.json();
        setCfTelemetry(data);
      }
      const yamlRes = await fetch('/api/cloudflare/config-yaml', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tunnelName,
          hostname: tunnelHostname,
          serviceTarget,
          protocol: tunnelProtocol,
        }),
      });
      if (yamlRes.ok) {
        const yData = await yamlRes.json();
        setGeneratedYaml(yData.configYaml || '');
        setGeneratedTermuxScript(yData.termuxScript || '');
      }
    } catch {
      // Ignore transient load errors
    }
  }, [tunnelName, tunnelHostname, serviceTarget, tunnelProtocol]);

  const loadUserTunnels = useCallback(async () => {
    if (!user) {
      setTunnels([]);
      return;
    }
    try {
      const items = await listTunnelConfigs(user.uid);
      setTunnels(items);
    } catch {
      // Non-fatal
    }
  }, [user]);

  useEffect(() => {
    scionService.syncFromServer().then(() => setScionPaths(scionService.scorePaths()));
    georelaysService.syncFromServer().then((r) => setRelays([...r]));
  }, []);

  useEffect(() => {
    if (activeSubTab === 'cloudflare') {
      loadCloudflareData();
      loadUserTunnels();
    }
  }, [activeSubTab, loadCloudflareData, loadUserTunnels]);

  const handleToggleCloudflareEgress = () => {
    const nextVal = !session.cloudflareActive;
    onUpdateSession((prev) => ({ ...prev, cloudflareActive: nextVal }));
    if (user) {
      savePreferences({ cloudflareActive: nextVal }).catch(() => {});
    }
  };

  const handleCreateTunnel = async (e: React.FormEvent) => {
    e.preventDefault();
    setCfStatusMsg(null);
    await loadCloudflareData();
    if (!user) {
      setCfStatusMsg('Configuration YAML updated locally. Sign in to save tunnel profiles across sessions.');
      return;
    }
    try {
      await createTunnelConfig(user.uid, {
        name: tunnelName.trim(),
        hostname: tunnelHostname.trim(),
        serviceTarget: serviceTarget.trim(),
        protocol: tunnelProtocol,
        edgePop,
        accessEnabled: true,
      });
      setCfStatusMsg('Tunnel profile saved.');
      await loadUserTunnels();
    } catch {
      setCfStatusMsg('Failed to save tunnel profile.');
    }
  };

  const handleToggleTunnelStatus = async (tunnel: SavedTunnelConfig) => {
    if (!user) return;
    const nextStatus = tunnel.status === 'active' ? 'standby' : 'active';
    try {
      await updateTunnelConfigStatus(user.uid, tunnel.id, nextStatus);
      await loadUserTunnels();
    } catch {}
  };

  const handleDeleteTunnel = async (id: string) => {
    if (!user) return;
    try {
      await deleteTunnelConfig(user.uid, id);
      await loadUserTunnels();
    } catch {}
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedYaml(true);
      setTimeout(() => setCopiedYaml(false), 1800);
    } catch {}
  };

  const handleSelectScionPath = (pathId: string) => {
    scionService.selectPath(pathId);
    setScionPaths(scionService.scorePaths());
  };

  const handleProbeScion = async () => {
    setIsProbing(true);
    scionService.probeBeacons();
    await scionService.syncFromServer();
    setScionPaths(scionService.scorePaths());
    setIsProbing(false);
  };

  const handleSimulateScionFailover = async () => {
    setIsProbing(true);
    try {
      const res = await fetch('/api/scion/simulate-failure', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      if (res.ok) {
        await scionService.syncFromServer();
        setScionPaths(scionService.scorePaths());
      }
    } finally {
      setIsProbing(false);
    }
  };

  const handleProbeRelays = async () => {
    setIsProbing(true);
    georelaysService.probeAllRelays();
    setTimeout(async () => {
      await georelaysService.syncFromServer();
      setRelays([...georelaysService.getRelays()]);
      setIsProbing(false);
    }, 350);
  };

  const handleProbeCloudflare = async () => {
    setIsProbing(true);
    try {
      const res = await fetch('/api/cloudflare/probe', { method: 'POST' });
      if (res.ok) {
        await loadCloudflareData();
      }
    } finally {
      setIsProbing(false);
    }
  };

  const handleTogglePin = (relayId: string) => {
    const r = georelaysService.getRelayById(relayId);
    if (!r) return;
    const newPinned = !r.isPinned;
    georelaysService.pinRelay(relayId, newPinned);

    onUpdateSession((prev) => {
      const updated = newPinned
        ? [...prev.pinnedRelayIds, relayId]
        : prev.pinnedRelayIds.filter((id) => id !== relayId);
      return { ...prev, pinnedRelayIds: updated };
    });

    setRelays([...georelaysService.getRelays()]);
  };

  const filteredRelays = relays.filter((r) => {
    if (filterKind20000 && !r.isKind20000Compatible) return false;
    if (session.geoPrivacyMode === 'pinned_only' && !r.isPinned && !session.pinnedRelayIds.includes(r.id)) {
      return false;
    }
    return true;
  });

  const tabs: Array<{ id: NetworkTab; label: string; icon: React.ReactNode }> = [
    { id: 'scion', label: 'SCION Paths', icon: <Zap className="w-3.5 h-3.5" /> },
    { id: 'resilience', label: 'Resilience & DTN', icon: <Activity className="w-3.5 h-3.5" /> },
    { id: 'georelays', label: 'GeoRelays', icon: <Server className="w-3.5 h-3.5" /> },
    { id: 'bitchat_mesh', label: 'BitChat Mesh', icon: <Radio className="w-3.5 h-3.5" /> },
    { id: 'cloudflare', label: 'Cloudflare Tunnels', icon: <Cloud className="w-3.5 h-3.5" /> },
    { id: 'identity', label: 'Identity & DMs', icon: <KeyRound className="w-3.5 h-3.5" /> },
    { id: 'audit', label: 'Audit Log', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="flex flex-col h-full bg-[#0B0F17] text-slate-300 overflow-y-auto">
      <div className="max-w-6xl w-full mx-auto px-4 md:px-6 py-5 space-y-6">
        {/* Sub-navigation bar */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-3">
          <div className="flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="Network sections">
            {tabs.map((tab) => {
              const isActive = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-sky-500/10 text-sky-400 border border-sky-500/30'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {activeSubTab === 'scion' && (
              <>
                <button
                  onClick={handleSimulateScionFailover}
                  disabled={isProbing}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-amber-300 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <span>Test failover</span>
                </button>
                <button
                  onClick={handleProbeScion}
                  disabled={isProbing}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isProbing ? 'animate-spin text-sky-400' : 'text-slate-400'}`} />
                  <span>Probe paths</span>
                </button>
              </>
            )}

            {activeSubTab === 'georelays' && (
              <button
                onClick={handleProbeRelays}
                disabled={isProbing}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isProbing ? 'animate-spin text-sky-400' : 'text-slate-400'}`} />
                <span>Ping relays</span>
              </button>
            )}

            {activeSubTab === 'cloudflare' && (
              <button
                onClick={handleProbeCloudflare}
                disabled={isProbing}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isProbing ? 'animate-spin text-sky-400' : 'text-slate-400'}`} />
                <span>Probe edge PoPs</span>
              </button>
            )}
          </div>
        </div>

        {/* 1. SCION Paths */}
        {activeSubTab === 'scion' && (
          <div className="space-y-5">
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Path-aware SCION routing</h2>
                <p className="text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                  Select an authenticated path segment across Isolation Domains. Android-Mesh-Browser--Runixlabs tracks smoothed RTT and circuit health, then hands the selected path to HTTP, Nostr, and BitChat traffic.
                </p>
              </div>
              <div className="bg-[#0B0F17] border border-slate-800 rounded-lg px-3.5 py-2.5 text-xs shrink-0">
                <div className="text-slate-500">Local ISD-AS</div>
                <div className="text-slate-100 font-semibold mt-0.5">ISD 17 · Switzerland</div>
                <div className="font-mono text-slate-400 text-[11px]">ff00:0:110 (ETHZ)</div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-medium text-slate-500">
                Authenticated path segments ({scionPaths.length})
              </div>

              <div className="space-y-3">
                {scionPaths.map((path) => (
                  <div
                    key={path.id}
                    onClick={() => handleSelectScionPath(path.id)}
                    className={`p-4 rounded-xl border transition-colors cursor-pointer ${
                      path.selected
                        ? 'bg-sky-500/[0.06] border-sky-500/40'
                        : 'bg-[#111827] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          checked={path.selected}
                          onChange={() => handleSelectScionPath(path.id)}
                          className="accent-sky-400"
                        />
                        <span className="font-mono text-sm font-medium text-slate-100">{path.isdAs}</span>
                        {path.selected && (
                          <span className="text-[11px] font-medium text-sky-400">Active route</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
                        <div>
                          <span className="text-slate-500">RTT </span>
                          <span className="font-mono text-emerald-400 font-medium">{path.ewmaRttMs ?? path.latencyMs}ms</span>
                        </div>
                        <RttSparkline
                          values={path.rttHistory || [path.latencyMs + 3, path.latencyMs - 1, path.ewmaRttMs ?? path.latencyMs]}
                          color={path.circuitState === 'OPEN' ? '#f43f5e' : '#38bdf8'}
                          width={72}
                          height={20}
                        />
                        <div>
                          <span className="text-slate-500">Bandwidth </span>
                          <span className="font-mono text-slate-200">{path.bandwidthMbps} Mbps</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Circuit </span>
                          <span className={`font-medium ${path.circuitState === 'OPEN' ? 'text-rose-400' : 'text-emerald-400'}`}>
                            {path.circuitState === 'OPEN' ? 'Open' : 'Healthy'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-slate-300">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Verified</span>
                        </div>
                      </div>
                    </div>

                    {path.selected && (
                      <div className="mt-3 pt-3 border-t border-slate-800/80">
                        <ScionHopGraph hops={path.hops} circuitState={path.circuitState} />
                      </div>
                    )}

                    <div className="mt-3 pt-3 border-t border-slate-800/80 flex items-center gap-2 flex-wrap text-xs">
                      <span className="text-slate-500">Hops</span>
                      {path.hops.map((hop, hIdx) => (
                        <React.Fragment key={hIdx}>
                          <span className="px-2 py-0.5 rounded-md bg-[#0B0F17] border border-slate-800 font-mono text-slate-300 text-[11px]">
                            {hop}
                          </span>
                          {hIdx < path.hops.length - 1 && (
                            <ArrowRight className="w-3 h-3 text-slate-600" />
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 2. GeoRelays */}
        {activeSubTab === 'georelays' && (
          <div className="space-y-5">
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Geo-aware Nostr relay pool</h2>
                <p className="text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                  Rank public Nostr relays by proximity, health score, and ephemeral Kind 20000 support. Pin preferred relays to limit geographic metadata exposure.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer bg-[#0B0F17] px-3 py-2 rounded-lg border border-slate-800 shrink-0">
                <input
                  type="checkbox"
                  checked={filterKind20000}
                  onChange={(e) => setFilterKind20000(e.target.checked)}
                  className="accent-sky-400"
                />
                <span>Kind 20000 compatible only</span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredRelays.map((relay) => {
                const isPinned = relay.isPinned || session.pinnedRelayIds.includes(relay.id);
                return (
                  <div
                    key={relay.id}
                    className={`p-4 rounded-xl border transition-colors ${
                      isPinned
                        ? 'bg-sky-500/[0.05] border-sky-500/40'
                        : 'bg-[#111827] border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-100 truncate">{relay.name}</div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          {relay.city}, {relay.country}
                        </div>
                      </div>

                      <button
                        onClick={() => handleTogglePin(relay.id)}
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                          isPinned
                            ? 'bg-sky-500/15 text-sky-400 border-sky-500/40'
                            : 'bg-[#0B0F17] text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                        title={isPinned ? 'Unpin relay' : 'Pin relay'}
                        aria-label={isPinned ? `Unpin ${relay.name}` : `Pin ${relay.name}`}
                      >
                        {isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    <div className="mt-3 text-[11px] font-mono text-slate-400 break-all bg-[#0B0F17] px-2.5 py-1.5 rounded-lg border border-slate-800/80">
                      {relay.url}
                    </div>

                    <div className="mt-3 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs tabular-nums">
                      <div>
                        <span className="text-slate-500">RTT </span>
                        <span className={`font-mono font-medium ${relay.rttMs < 30 ? 'text-emerald-400' : relay.rttMs < 100 ? 'text-amber-400' : 'text-slate-400'}`}>
                          {relay.rttMs}ms
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Health </span>
                        <span className="font-mono text-slate-200">{relay.healthScore}%</span>
                      </div>
                      <span className={relay.isKind20000Compatible ? 'text-emerald-400 font-medium' : 'text-slate-500'}>
                        {relay.isKind20000Compatible ? 'Kind 20k' : 'Standard'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. BitChat Mesh */}
        {activeSubTab === 'bitchat_mesh' && (
          <div className="space-y-5">
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">BitChat dual-transport mesh</h2>
                <p className="text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                  Messages try local mesh radios first, fall back to ephemeral Nostr Kind 20000 relays, and finally use the HTTPS REST bridge. Local radio discovery stays opt-in for proximity privacy.
                </p>
              </div>

              <button
                onClick={() => onUpdateSession((prev) => ({ ...prev, localMeshOptIn: !prev.localMeshOptIn }))}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors flex items-center gap-2 cursor-pointer shrink-0 ${
                  session.localMeshOptIn
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-[#0B0F17] text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{session.localMeshOptIn ? 'Local discovery on' : 'Enable local discovery'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className={`p-4 rounded-xl border ${session.localMeshOptIn ? 'bg-emerald-500/[0.05] border-emerald-500/35' : 'bg-[#111827] border-slate-800 opacity-75'}`}>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-100">1. Local mesh</span>
                  <span className={`text-[11px] font-medium ${session.localMeshOptIn ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {session.localMeshOptIn ? 'Active' : 'Opt-in'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  Direct BLE 5.0 and WiFi-Direct hops with no internet transit.
                </p>
                <div className="mt-3 text-[11px] font-mono text-slate-500">
                  &lt;10ms · 1–3 hops · Encrypted
                </div>
              </div>

              <div className="p-4 rounded-xl border bg-[#111827] border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-100">2. Nostr Kind 20000</span>
                  <span className="text-[11px] font-medium text-sky-400">Fallback</span>
                </div>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  Signed transient broadcasts across the active GeoRelay pool with 1-hour expiry.
                </p>
                <div className="mt-3 text-[11px] font-mono text-slate-500">
                  ~45ms · Multi-relay · BIP-340 signed
                </div>
              </div>

              <div className="p-4 rounded-xl border bg-[#111827] border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-100">3. REST bridge</span>
                  <span className="text-[11px] font-medium text-slate-400">Last resort</span>
                </div>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  HTTPS POST fallback when strict firewalls block WebSockets or UDP.
                </p>
                <div className="mt-3 text-[11px] font-mono text-slate-500">
                  ~80ms · HTTP/2 egress
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-medium text-slate-500">
                Nearby BLE &amp; WiFi peers ({session.localMeshOptIn ? meshPeers.length : 0})
              </div>

              {session.localMeshOptIn ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {meshPeers.map((peer) => (
                    <div key={peer.id} className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm text-slate-100">{peer.alias}</span>
                        <span className="text-[11px] font-mono text-sky-400 uppercase">{peer.transport}</span>
                      </div>
                      <div className="text-xs text-slate-400 flex items-center justify-between tabular-nums">
                        <span>RSSI <span className="font-mono text-emerald-400">{peer.rssi} dBm</span></span>
                        <span>Hops <span className="font-mono text-slate-200">{peer.hops}</span></span>
                        <span>Battery <span className="font-mono text-slate-200">{peer.batteryPercent}%</span></span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Channels: {peer.activeChannels.join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center bg-[#111827] border border-dashed border-slate-800 rounded-xl text-xs text-slate-400">
                  Local mesh discovery is paused to protect physical proximity privacy. Click <span className="text-slate-200 font-medium">Enable local discovery</span> above or run <span className="font-mono text-sky-400">mesh on</span> in the terminal.
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. Cloudflare Tunnels */}
        {activeSubTab === 'cloudflare' && (
          <div className="space-y-5">
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">Cloudflare Tunnels &amp; Zero Trust</h2>
                  <p className="text-sm text-slate-400 mt-1 max-w-2xl leading-relaxed">
                    Outbound-only QUIC/HTTP2 tunnels with Access JWT verification and WARP split-tunnel bypass for SCION ISD 17 traffic.
                  </p>
                </div>

                <button
                  onClick={handleToggleCloudflareEgress}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors flex items-center gap-2 cursor-pointer shrink-0 ${
                    session.cloudflareActive
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-[#0B0F17] text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{session.cloudflareActive ? 'Tunnel egress active' : 'Tunnel egress standby'}</span>
                </button>
              </div>

              {cfTelemetry && (
                <div className="pt-4 border-t border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="bg-[#0B0F17] p-3 rounded-lg border border-slate-800">
                    <span className="text-slate-500 block">Daemon</span>
                    <span className="text-slate-100 font-medium font-mono mt-0.5 block">{cfTelemetry.daemon}</span>
                  </div>
                  <div className="bg-[#0B0F17] p-3 rounded-lg border border-slate-800">
                    <span className="text-slate-500 block">HA connections</span>
                    <span className="text-emerald-400 font-medium font-mono mt-0.5 block">{cfTelemetry.haConnections}× QUIC</span>
                  </div>
                  <div className="bg-[#0B0F17] p-3 rounded-lg border border-slate-800">
                    <span className="text-slate-500 block">Zero Trust policy</span>
                    <span className="text-sky-400 font-medium mt-0.5 block">{cfTelemetry.zeroTrustAccess}</span>
                  </div>
                  <div className="bg-[#0B0F17] p-3 rounded-lg border border-slate-800">
                    <span className="text-slate-500 block">WARP split-tunnel</span>
                    <span className="text-slate-200 font-medium mt-0.5 block">{cfTelemetry.warpSplitTunnel}</span>
                  </div>
                </div>
              )}
            </div>

            {cfTelemetry && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {cfTelemetry.pops.map((pop) => (
                  <div
                    key={pop.popCode}
                    className={`p-4 rounded-xl border ${
                      pop.status === 'CONNECTED'
                        ? 'bg-emerald-500/[0.04] border-emerald-500/35'
                        : 'bg-[#111827] border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-100">
                        {pop.popCode} · {pop.city}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          pop.status === 'CONNECTED' ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {pop.status === 'CONNECTED' ? 'Connected' : 'Standby'}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs tabular-nums">
                      <span className="text-slate-500">
                        <span className="font-mono text-sky-400 uppercase">{pop.protocol}</span>
                      </span>
                      <span className="text-slate-500">
                        RTT <span className="font-mono text-emerald-400">{pop.ewmaRttMs ?? pop.rttMs}ms</span>
                      </span>
                      <span className="text-slate-500">
                        Conns <span className="font-mono text-slate-200">{pop.activeConnections}</span>
                      </span>
                    </div>
                    <div className="mt-2.5 flex justify-end">
                      <RttSparkline
                        values={pop.rttHistory || [pop.rttMs + 2, pop.rttMs - 1, pop.ewmaRttMs ?? pop.rttMs]}
                        color={pop.status === 'CONNECTED' ? '#34d399' : '#64748b'}
                        width={120}
                        height={20}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <form
                onSubmit={handleCreateTunnel}
                className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">Ingress profile builder</h3>
                  {!user && (
                    <button
                      type="button"
                      onClick={signInWithGoogle}
                      className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      Sign in to save
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1">Tunnel name</label>
                    <input
                      type="text"
                      value={tunnelName}
                      onChange={(e) => setTunnelName(e.target.value)}
                      className="w-full bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-slate-100 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Public hostname</label>
                    <input
                      type="text"
                      value={tunnelHostname}
                      onChange={(e) => setTunnelHostname(e.target.value)}
                      className="w-full bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Origin service</label>
                    <input
                      type="text"
                      value={serviceTarget}
                      onChange={(e) => setServiceTarget(e.target.value)}
                      className="w-full bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-400 mb-1">Protocol</label>
                      <select
                        value={tunnelProtocol}
                        onChange={(e) => setTunnelProtocol(e.target.value === 'http2' ? 'http2' : 'quic')}
                        className="w-full bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-2 text-slate-100 focus:outline-none"
                      >
                        <option value="quic">QUIC</option>
                        <option value="http2">HTTP/2</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Edge PoP</label>
                      <select
                        value={edgePop}
                        onChange={(e) => setEdgePop(e.target.value)}
                        className="w-full bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-2 text-slate-100 focus:outline-none"
                      >
                        <option value="ZRH">ZRH</option>
                        <option value="FRA">FRA</option>
                        <option value="AMS">AMS</option>
                        <option value="IAD">IAD</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{user ? 'Save & generate YAML' : 'Generate config YAML'}</span>
                  </button>
                  {cfStatusMsg && <span className="text-xs text-emerald-400">{cfStatusMsg}</span>}
                </div>

                {user && tunnels.length > 0 && (
                  <div className="pt-4 border-t border-slate-800 space-y-2">
                    <div className="text-xs font-medium text-slate-500">Saved tunnel profiles</div>
                    {tunnels.map((t) => (
                      <div
                        key={t.id}
                        className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-100 truncate">
                            {t.name} <span className="text-sky-400 font-mono text-[11px]">{t.edgePop} · {t.protocol.toUpperCase()}</span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                            {t.hostname} → {t.serviceTarget}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleTunnelStatus(t)}
                            className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer border ${
                              t.status === 'active'
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                : 'bg-slate-900 border-slate-700 text-slate-400'
                            }`}
                          >
                            {t.status === 'active' ? 'Active' : 'Standby'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTunnel(t.id)}
                            className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            title="Delete tunnel profile"
                            aria-label={`Delete ${t.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </form>

              <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-100">Generated cloudflared config</span>
                  <button
                    type="button"
                    onClick={() => handleCopyText(`${generatedYaml}\n\n${generatedTermuxScript}`)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 hover:border-slate-600 text-xs text-slate-300 transition-colors cursor-pointer"
                  >
                    {copiedYaml ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedYaml ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="text-[11px] font-mono bg-[#0B0F17] border border-slate-800 rounded-lg p-3 overflow-x-auto text-emerald-300 max-h-56">
                  {generatedYaml || '# Loading cloudflared ingress configuration...'}
                </pre>
                <pre className="text-[11px] font-mono bg-[#0B0F17] border border-slate-800 rounded-lg p-3 overflow-x-auto text-sky-300 max-h-40">
                  {generatedTermuxScript || '# Loading Termux ARM64 runit script...'}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* 5. Identity & Encrypted DMs (BIP-340 + NIP-17 + Vault + WebRTC) */}
        {activeSubTab === 'identity' && (
          <NostrCryptoPanel session={session} onUpdateSession={onUpdateSession} />
        )}

        {/* 6. Tamper-Evident Audit Log & Diagnostics */}
        {activeSubTab === 'audit' && <AuditLogPanel />}

        {/* 7. Multi-Network Resilience, Happy Eyeballs & DTN */}
        {activeSubTab === 'resilience' && <ResiliencePanel />}
      </div>
    </div>
  );
};
