import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  RefreshCw,
  BatteryCharging,
  KeyRound,
  Package,
  Trash2,
  Send,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { useNetworkProfile } from '../hooks/useNetworkProfile';
import {
  enqueueDtnBundle,
  listLocalDtnBundles,
  pruneLocalDtnBundles,
  syncLocalDtnBundles,
  type ClientDtnBundle,
} from '../utils/dtnStore';
import {
  getDeviceKeyInfo,
  getOrCreateDeviceKey,
  signWithDeviceKey,
  type DeviceKeyInfo,
} from '../utils/deviceKeystore';

interface LadderEntry {
  id: string;
  label: string;
  status: 'healthy' | 'degraded' | 'blocked' | 'standby';
  ewmaRttMs: number;
  consecutiveFailures: number;
  lastError: string | null;
}

interface ResilienceSnapshot {
  networkState: {
    online: boolean;
    connectionType: string;
    effectiveType: string;
    downlinkMbps: number | null;
    rttMs: number | null;
    saveData: boolean;
    captivePortalDetected: boolean;
    batteryPercent: number | null;
    charging: boolean | null;
    source: string;
  };
  governor: {
    mode: string;
    probeIntervalMs: number;
    multipathFanout: number;
    allowBackgroundProbes: boolean;
    reason: string;
  };
  ladder: LadderEntry[];
  recommendedTransport: string;
  dtn: {
    totalBundles: number;
    pendingBundles: number;
    criticalBundles: number;
    maxCapacity: number;
  };
}

export const ResiliencePanel: React.FC = () => {
  const clientProfile = useNetworkProfile();
  const [snapshot, setSnapshot] = useState<ResilienceSnapshot | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [probeSummary, setProbeSummary] = useState<string | null>(null);
  const [localBundles, setLocalBundles] = useState<ClientDtnBundle[]>([]);
  const [bundleInput, setBundleInput] = useState('');
  const [bundlePriority, setBundlePriority] = useState<'critical' | 'normal' | 'bulk'>('normal');
  const [dtnStatus, setDtnStatus] = useState<string | null>(null);
  const [deviceKey, setDeviceKey] = useState<DeviceKeyInfo | null>(null);
  const [keyStatus, setKeyStatus] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    try {
      const [res, local, key] = await Promise.all([
        fetch('/api/network/resilience'),
        listLocalDtnBundles(),
        getDeviceKeyInfo(),
      ]);
      if (res.ok) {
        setSnapshot(await res.json());
      }
      setLocalBundles(local);
      setDeviceKey(key);
    } catch {
      const local = await listLocalDtnBundles();
      setLocalBundles(local);
    }
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const handleRunProbe = async () => {
    setIsProbing(true);
    setProbeSummary(null);
    try {
      const res = await fetch('/api/network/probe', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.snapshot) {
        setSnapshot(data.snapshot);
        if (data.raceResult) {
          setProbeSummary(
            `Winner: ${data.raceResult.winnerLabel} (${data.raceResult.elapsedMs} ms) · Aborted ${data.raceResult.abortedCandidates.length} slower path(s)${data.captivePortalSuspected ? ' · Captive portal suspected' : ''}`
          );
        } else {
          setProbeSummary('All multipath probes failed; switched recommendation toward fallback/DTN.');
        }
      }
    } catch {
      setProbeSummary('Probe unavailable while offline — DTN outbox mode active.');
    } finally {
      setIsProbing(false);
    }
  };

  const handleEnqueueBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundleInput.trim()) return;
    const { bundle, deduplicated } = await enqueueDtnBundle({
      payload: bundleInput.trim(),
      channel: 'android-edge',
      priority: bundlePriority,
      ttlSeconds: 3600,
    });
    setBundleInput('');
    setDtnStatus(
      deduplicated
        ? `Deduplicated existing bundle ${bundle.id.slice(0, 10)}…`
        : `Queued SHA-256 bundle ${bundle.id.slice(0, 10)}… (${bundle.priority})`
    );
    await refreshData();
  };

  const handleSyncDtn = async () => {
    const res = await syncLocalDtnBundles();
    setDtnStatus(`Synced ${res.sent} new, ${res.deduplicated} deduped, ${res.failed} pending/failed.`);
    await refreshData();
  };

  const handlePruneDtn = async () => {
    const localRemoved = await pruneLocalDtnBundles();
    let serverRemoved = 0;
    try {
      const res = await fetch('/api/dtn/prune', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        serverRemoved = data.removed || 0;
      }
    } catch {}
    setDtnStatus(`Pruned ${localRemoved} local and ${serverRemoved} server expired bundle(s).`);
    await refreshData();
  };

  const handleInitDeviceKey = async () => {
    try {
      const info = await getOrCreateDeviceKey();
      const test = await signWithDeviceKey(`runixlabs-attestation-${Date.now()}`);
      setDeviceKey(info);
      setKeyStatus(
        test.verified
          ? `Non-extractable key verified (${info.extractable ? 'extractable' : 'hardware-locked handle'}).`
          : 'Signature verification failed.'
      );
    } catch (err: any) {
      setKeyStatus(err?.message || 'Unable to generate device key.');
    }
  };

  const statusColor = (status: LadderEntry['status']) => {
    if (status === 'healthy') return 'text-emerald-400';
    if (status === 'degraded') return 'text-amber-400';
    if (status === 'blocked') return 'text-rose-400';
    return 'text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Multi-Network Resilience &amp; DTN
          </h2>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Adaptive transport ladder with hysteresis, Happy Eyeballs multipath racing, Power Governor, non-extractable device keystore, and SHA-256 DTN bundle queue.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRunProbe}
          disabled={isProbing}
          className="flex items-center justify-center gap-2 px-3.5 min-h-[38px] rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isProbing ? 'animate-spin' : ''}`} />
          <span>{isProbing ? 'Probing…' : 'Run multipath probe'}</span>
        </button>
      </div>

      {probeSummary && (
        <div className="px-4 py-2.5 rounded-lg bg-[#111827] border border-sky-500/40 text-xs text-sky-200 font-mono">
          {probeSummary}
        </div>
      )}

      {/* Live Radio & Power Governor Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            <span>Link Profile</span>
          </div>
          <div className="text-sm font-semibold text-slate-100 capitalize">
            {clientProfile.online ? `${clientProfile.connectionType} · ${clientProfile.effectiveType}` : 'Offline'}
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            {clientProfile.rttMs !== null ? `${clientProfile.rttMs} ms` : 'RTT n/a'}
            {clientProfile.downlinkMbps !== null ? ` · ${clientProfile.downlinkMbps} Mbps` : ''}
            {clientProfile.saveData ? ' · Save-Data' : ''}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <BatteryCharging className="w-3.5 h-3.5 text-sky-400" />
            <span>Power Governor</span>
          </div>
          <div className="text-sm font-semibold text-sky-300 uppercase">
            {snapshot?.governor.mode || clientProfile.powerMode}
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            Fanout {snapshot?.governor.multipathFanout ?? 3} · Probe {Math.round((snapshot?.governor.probeIntervalMs ?? 20000) / 1000)}s
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span>Recommended Route</span>
          </div>
          <div className="text-xs font-mono font-semibold text-emerald-400 truncate">
            {snapshot?.recommendedTransport || 'scion_multipath'}
          </div>
          <div className="text-[11px] text-slate-400">
            {snapshot?.networkState.captivePortalDetected ? 'Captive portal detected' : 'No portal hijack detected'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Package className="w-3.5 h-3.5 text-amber-400" />
            <span>DTN Bundle Queue</span>
          </div>
          <div className="text-sm font-semibold text-slate-100 tabular-nums">
            {localBundles.length} local · {snapshot?.dtn.totalBundles ?? 0} edge
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {snapshot?.dtn.criticalBundles ?? 0} critical priority
          </div>
        </div>
      </div>

      {/* Adaptive Transport Ladder */}
      <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">Adaptive Transport Ladder (Hysteresis-Ranked)</h3>
        <div className="divide-y divide-slate-800/70 text-xs">
          {(snapshot?.ladder || []).map((t, idx) => (
            <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-slate-500 w-5 shrink-0">#{idx + 1}</span>
                <div className="min-w-0">
                  <div className="text-slate-100 font-medium truncate">{t.label}</div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">{t.id}</div>
                </div>
              </div>
              <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                <span className="text-slate-400">{t.ewmaRttMs} ms</span>
                <span className={`uppercase text-[11px] font-semibold ${statusColor(t.status)}`}>
                  {t.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* DTN Store-and-Forward & Device Keystore */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">DTN Bundle Queue</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSyncDtn}
                className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
              >
                Sync now
              </button>
              <button
                type="button"
                onClick={handlePruneDtn}
                className="p-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-rose-400 cursor-pointer"
                title="Prune expired bundles"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <form onSubmit={handleEnqueueBundle} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={bundleInput}
              onChange={(e) => setBundleInput(e.target.value)}
              placeholder="Queue signed payload for delayed delivery…"
              className="flex-1 h-9 px-3 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-sky-500 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
            />
            <select
              value={bundlePriority}
              onChange={(e) => setBundlePriority(e.target.value as 'critical' | 'normal' | 'bulk')}
              className="h-9 px-2.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-200 focus:outline-none"
            >
              <option value="critical">Critical</option>
              <option value="normal">Normal</option>
              <option value="bulk">Bulk</option>
            </select>
            <button
              type="submit"
              className="h-9 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Queue</span>
            </button>
          </form>

          {dtnStatus && <p className="text-[11px] font-mono text-emerald-400">{dtnStatus}</p>}

          <div className="divide-y divide-slate-800/70 text-xs max-h-48 overflow-y-auto">
            {localBundles.length === 0 ? (
              <p className="text-slate-500 py-2">No active DTN bundles queued locally.</p>
            ) : (
              localBundles.map((b) => (
                <div key={b.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-slate-200 truncate">{b.payload}</div>
                    <div className="text-[10px] font-mono text-slate-500">
                      sha256:{b.id.slice(0, 12)} · {b.priority} · hops {b.hops}/{b.maxHops}
                    </div>
                  </div>
                  <span className={`text-[10px] font-mono shrink-0 ${b.synced ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {b.synced ? 'synced' : 'pending'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">Device Keystore (Non-Extractable)</h3>
            </div>
            <button
              type="button"
              onClick={handleInitDeviceKey}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 font-medium cursor-pointer"
            >
              {deviceKey ? 'Verify signature' : 'Generate key'}
            </button>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Uses Web Crypto ECDSA P-256 with <code className="text-slate-300">extractable: false</code> persisted inside IndexedDB so raw private key bytes are never exposed to script execution.
          </p>
          {deviceKey ? (
            <div className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-1.5 text-xs font-mono">
              <div className="flex items-center gap-1.5 text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{deviceKey.algorithm} · extractable={String(deviceKey.extractable)}</span>
              </div>
              <div className="text-slate-300 break-all">fp: {deviceKey.fingerprint}</div>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-500">
              No device signing key initialized yet.
            </div>
          )}
          {keyStatus && <p className="text-[11px] font-mono text-sky-300">{keyStatus}</p>}
          <div className="text-[11px] text-slate-500 pt-1">
            Termux companion bridge: <code className="text-slate-300">bash termux/android-net-bridge.sh</code>
          </div>
        </div>
      </div>
    </div>
  );
};
