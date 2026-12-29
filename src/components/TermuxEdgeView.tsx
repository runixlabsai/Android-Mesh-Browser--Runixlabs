import React, { useState, useEffect } from 'react';
import {
  Database,
  Radio,
  Zap,
  Copy,
  Check,
  RefreshCw,
  Download,
  Send,
  ShieldCheck,
  Cpu,
} from 'lucide-react';
import { TermuxSystemStatus } from '../types/meshbrowser';

export const TermuxEdgeView: React.FC = () => {
  const [status, setStatus] = useState<TermuxSystemStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeArtifact, setActiveArtifact] = useState<'setup' | 'runit' | 'sql'>('setup');
  const [artifactContent, setArtifactContent] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [testMessage, setTestMessage] = useState('');
  const [testResult, setTestResult] = useState<any>(null);
  const [isSending, setIsSending] = useState(false);
  const [isFlushingOutbox, setIsFlushingOutbox] = useState(false);
  const [isRotatingKey, setIsRotatingKey] = useState(false);
  const [rotationMessage, setRotationMessage] = useState<string | null>(null);

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/system/status');
      if (res.ok) {
        const data = await res.json();
        setStatus(data);
      }
    } catch {
      // Retain existing view state if offline
    } finally {
      setIsLoading(false);
    }
  };

  const fetchArtifact = async (type: 'setup' | 'runit' | 'sql') => {
    setActiveArtifact(type);
    try {
      const endpoint =
        type === 'setup'
          ? '/api/termux/setup-script'
          : type === 'runit'
            ? '/api/termux/runit-service'
            : '/api/termux/migrations';
      const res = await fetch(endpoint);
      if (res.ok) {
        const text = await res.text();
        setArtifactContent(text);
        return;
      }
    } catch {}
    setArtifactContent(`# Offline — unable to load ${type} script right now.`);
  };

  useEffect(() => {
    fetchStatus();
    fetchArtifact('setup');

    const es = new EventSource('/api/events');
    es.onmessage = (evt) => {
      try {
        const payload = JSON.parse(evt.data);
        if (payload.type === 'heartbeat' && payload.data) {
          setStatus((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              sqlite: { ...prev.sqlite, ...(payload.data.sqlite || {}) },
              udpBroadcaster: { ...prev.udpBroadcaster, ...(payload.data.udp || {}) },
              scionEngine: { ...prev.scionEngine, ...(payload.data.scion || {}) },
              hardware: { ...prev.hardware, ...(payload.data.hardware || {}) } as any,
            };
          });
        } else if (
          payload.type === 'udp_packet' ||
          payload.type === 'outbox_flushed' ||
          payload.type === 'encryption_toggled' ||
          payload.type === 'key_rotated' ||
          payload.type === 'replay_rejected' ||
          payload.type === 'scion_probed'
        ) {
          fetchStatus();
        }
      } catch {}
    };

    return () => {
      es.close();
    };
  }, []);

  const handleToggleEncryption = async () => {
    const nextEnabled = !status?.udpBroadcaster?.encryptionActive;
    try {
      await fetch('/api/mesh/encryption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      await fetchStatus();
    } catch {}
  };

  const handleRotateKey = async () => {
    setIsRotatingKey(true);
    setRotationMessage(null);
    try {
      const res = await fetch('/api/mesh/rotate-key', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setRotationMessage(`Rotated to epoch ${data.keyEpoch}. Previous epoch stays valid briefly for in-flight packets.`);
        await fetchStatus();
      }
    } finally {
      setIsRotatingKey(false);
    }
  };

  const handleFlushOutbox = async () => {
    setIsFlushingOutbox(true);
    try {
      await fetch('/api/bitchat/flush-outbox', { method: 'POST' });
      await fetchStatus();
    } finally {
      setIsFlushingOutbox(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(artifactContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSendUdpTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testMessage.trim()) return;
    setIsSending(true);
    try {
      const res = await fetch('/api/bitchat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'general',
          sender: 'TabS9-DeX-Operator',
          senderPubkey: 'npub1termuxs9snapdragon8gen2edge0001',
          content: testMessage.trim(),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setTestResult(data);
        setTestMessage('');
        fetchStatus();
      }
    } catch (err: any) {
      setTestResult({ error: err.message });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0B0F17] text-slate-200 p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Page Heading */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div>
            <h2 className="text-xl font-semibold text-slate-50 tracking-tight">Edge Runtime &amp; Mesh Security</h2>
            <p className="text-sm text-slate-400 mt-1">
              Manage local storage, encrypted UDP mesh frames, replay protection, and Termux deployment scripts.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchStatus}
            className="self-start sm:self-auto flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-sky-400' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* 4 Summary Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Power governor</span>
              <Cpu className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-base font-semibold text-slate-50 tabular-nums">
              {status?.hardware?.powerMode || 'NORMAL'} · {status?.hardware?.batteryPercent ?? 88}%
            </div>
            <div className="text-xs text-slate-400 tabular-nums">
              {status?.hardware?.processRssMb ?? 0} MB RSS · Load {status?.hardware?.systemLoadAvg1m ?? 0}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Local database</span>
              <Database className="w-4 h-4 text-violet-400" />
            </div>
            <div className="text-base font-semibold text-slate-50 tabular-nums">
              {status?.sqlite.messageCount ?? 0} messages
            </div>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="tabular-nums">Outbox: {status?.sqlite.pendingOutboxCount ?? 0}</span>
              <button
                type="button"
                onClick={handleFlushOutbox}
                disabled={isFlushingOutbox}
                className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
              >
                {isFlushingOutbox ? 'Flushing...' : 'Flush'}
              </button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>UDP mesh encryption</span>
              <Radio className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-base font-semibold text-slate-50">
              {status?.udpBroadcaster.encryptionActive ? 'ChaCha20-Poly1305' : 'Cleartext'}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="tabular-nums">Epoch {status?.udpBroadcaster.keyEpoch ?? 1} · {status?.udpBroadcaster.activePeerCount ?? 0} peers</span>
              <button
                type="button"
                onClick={handleToggleEncryption}
                className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
              >
                {status?.udpBroadcaster.encryptionActive ? 'Disable' : 'Enable'}
              </button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>SCION egress</span>
              <Zap className="w-4 h-4 text-sky-400" />
            </div>
            <div className="text-base font-semibold text-slate-50 font-mono tabular-nums">
              {status?.scionEngine.activeRttMs ?? 14} ms
            </div>
            <div className="text-xs text-slate-400">
              Circuit: {status?.scionEngine.circuitState || 'CLOSED'}
            </div>
          </div>
        </div>

        {/* Replay Protection & Key Rotation Panel */}
        <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Replay Protection &amp; Key Rotation</h3>
                <p className="text-xs text-slate-400">
                  Sliding {status?.udpBroadcaster.replayWindowSize ?? 64}-slot sequence window, nonce uniqueness tracking, and epoch-bound AEAD associated data.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRotateKey}
              disabled={isRotatingKey}
              className="self-start sm:self-auto px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {isRotatingKey ? 'Rotating...' : 'Rotate mesh key'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800/80 text-xs">
            <div>
              <span className="text-slate-400 block">Encrypted / Decrypted</span>
              <span className="text-slate-100 font-mono font-medium tabular-nums mt-0.5 block">
                {status?.udpBroadcaster.totalEncryptedPackets ?? 0} / {status?.udpBroadcaster.totalDecryptedPackets ?? 0}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Replay blocked</span>
              <span className="text-emerald-400 font-mono font-medium tabular-nums mt-0.5 block">
                {status?.udpBroadcaster.totalReplayRejected ?? 0}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Nonce collisions</span>
              <span className="text-slate-100 font-mono font-medium tabular-nums mt-0.5 block">
                {status?.udpBroadcaster.totalNonceCollisions ?? 0}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Clock skew window</span>
              <span className="text-slate-100 font-mono font-medium tabular-nums mt-0.5 block">
                ±{Math.round((status?.udpBroadcaster.maxClockSkewMs ?? 120000) / 1000)}s
              </span>
            </div>
          </div>

          {rotationMessage && (
            <p className="text-xs text-emerald-400">{rotationMessage}</p>
          )}
        </div>

        {/* Two-column: POSIX Paths + Broadcast Test */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">Termux File Locations</h3>
            <dl className="divide-y divide-slate-800/70 text-xs">
              {[
                { label: 'PREFIX', value: status?.posixPaths.prefix },
                { label: 'HOME', value: status?.posixPaths.home },
                { label: 'Service dir', value: status?.posixPaths.serviceDir },
                { label: 'SQLite database', value: status?.sqlite.dbPath },
              ].map((row) => (
                <div key={row.label} className="py-2.5 flex flex-col gap-0.5">
                  <dt className="text-slate-400">{row.label}</dt>
                  <dd className="font-mono text-slate-200 break-all">{row.value || '—'}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Send Local Broadcast Test</h3>
              <p className="text-xs text-slate-400 mt-1">
                Sends a sequenced, encrypted packet across local subnet port 37428 with automatic deduplication.
              </p>
            </div>

            <form onSubmit={handleSendUdpTest} className="flex items-center gap-2">
              <input
                type="text"
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                placeholder="Test message (e.g. ping-node-01)"
                className="flex-1 bg-[#0B0F17] border border-slate-700/80 focus:border-sky-500 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSending || !testMessage.trim()}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 text-sky-400" />
                <span>Send</span>
              </button>
            </form>

            {testResult && (
              <div className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs space-y-1 font-mono">
                <div className="text-emerald-400">
                  Sent via {testResult.transport} (seq {testResult.packet?.seq ?? '—'})
                </div>
                <div className="text-slate-400 truncate">Key: {testResult.idempotencyKey}</div>
              </div>
            )}
          </div>
        </div>

        {/* Deployment Scripts */}
        <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-100">Termux Deployment Scripts</h3>
            <div className="flex items-center gap-1 bg-[#0B0F17] p-1 rounded-lg border border-slate-800">
              {[
                { id: 'setup' as const, label: 'setup-termux.sh' },
                { id: 'runit' as const, label: 'runit/run' },
                { id: 'sql' as const, label: 'schema.sql' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => fetchArtifact(t.id)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    activeArtifact === t.id
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <a
              href={
                activeArtifact === 'setup'
                  ? '/api/termux/setup-script'
                  : activeArtifact === 'runit'
                    ? '/api/termux/runit-service'
                    : '/api/termux/migrations'
              }
              download
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700 hover:border-slate-600 text-slate-200 text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </a>
          </div>

          <pre className="p-4 rounded-lg bg-[#0B0F17] text-xs font-mono text-slate-300 overflow-x-auto border border-slate-800 max-h-80 leading-relaxed">
            <code>{artifactContent}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
