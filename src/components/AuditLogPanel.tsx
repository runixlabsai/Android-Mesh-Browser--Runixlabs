import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, ShieldAlert, Download, RefreshCw } from 'lucide-react';

interface AuditEntry {
  index: number;
  timestamp: string;
  category: string;
  severity: 'info' | 'warn' | 'critical';
  summary: string;
  prevHash: string;
  hash: string;
}

interface AuditIntegrity {
  valid: boolean;
  checkedCount: number;
  brokenAtIndex: number | null;
  headHash: string;
}

export const AuditLogPanel: React.FC = () => {
  const [integrity, setIntegrity] = useState<AuditIntegrity | null>(null);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/audit/log?limit=50');
      if (res.ok) {
        const data = await res.json();
        setIntegrity(data.integrity);
        setEntries(data.entries || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAudit();
  }, [loadAudit]);

  const handleDownloadBundle = async () => {
    const res = await fetch('/api/audit/bundle');
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'meshbrowser-diagnostics-redacted.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            {integrity?.valid !== false ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-400" />
            )}
            <h2 className="text-base font-semibold text-slate-100">Tamper-Evident Security Audit Log</h2>
          </div>
          <p className="text-xs text-slate-400">
            Every key rotation, replay drop, failover promotion, and signature check is linked by SHA-256 hash chaining.
          </p>
          {integrity && (
            <div className="text-[11px] font-mono text-slate-400 pt-1">
              Chain: <span className={integrity.valid ? 'text-emerald-400' : 'text-rose-400'}>{integrity.valid ? 'Verified intact' : `Tampered at #${integrity.brokenAtIndex}`}</span> · {integrity.checkedCount} entries · head {integrity.headHash.slice(0, 12)}…
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={loadAudit}
            disabled={loading}
            className="px-3 py-2 rounded-lg bg-[#0B0F17] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-sky-400' : ''}`} />
            <span>Verify chain</span>
          </button>
          <button
            onClick={handleDownloadBundle}
            className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export bundle</span>
          </button>
        </div>
      </div>

      <div className="bg-[#111827] border border-slate-800 rounded-xl overflow-hidden">
        <div className="divide-y divide-slate-800/80 max-h-[420px] overflow-y-auto">
          {entries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No audit entries recorded yet.</div>
          ) : (
            entries.map((entry) => (
              <div key={entry.index} className="px-4 py-3 flex items-start justify-between gap-4 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-500">#{entry.index}</span>
                    <span
                      className={`font-medium ${
                        entry.severity === 'critical'
                          ? 'text-rose-400'
                          : entry.severity === 'warn'
                          ? 'text-amber-400'
                          : 'text-sky-400'
                      }`}
                    >
                      {entry.category.replace('_', ' ')}
                    </span>
                    <span className="text-slate-200">{entry.summary}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    hash {entry.hash.slice(0, 16)}… ← prev {entry.prevHash.slice(0, 12)}…
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
