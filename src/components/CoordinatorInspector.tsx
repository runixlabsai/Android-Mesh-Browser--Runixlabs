import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  BookmarkPlus,
  Camera,
  Trash2,
  ExternalLink,
} from 'lucide-react';
import { CoordinatorPlan, BrowserSessionState } from '../types/meshbrowser';
import { useAuth } from '../contexts/AuthContext';
import {
  listSavedRoutes,
  createSavedRoute,
  deleteSavedRoute,
  listAuditSnapshots,
  createAuditSnapshot,
  type SavedRouteItem,
  type AuditSnapshotItem,
} from '../services/firestoreRepository';

interface CoordinatorInspectorProps {
  plan: CoordinatorPlan;
  session: BrowserSessionState;
  onNavigate: (uri: string) => void;
}

export const CoordinatorInspector: React.FC<CoordinatorInspectorProps> = ({
  plan,
  onNavigate,
}) => {
  const { user, signInWithGoogle } = useAuth();
  const [savedRoutes, setSavedRoutes] = useState<SavedRouteItem[]>([]);
  const [auditHistory, setAuditHistory] = useState<AuditSnapshotItem[]>([]);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const loadOperatorHistory = useCallback(async () => {
    if (!user) {
      setSavedRoutes([]);
      setAuditHistory([]);
      return;
    }
    try {
      const [routes, audits] = await Promise.all([
        listSavedRoutes(user.uid),
        listAuditSnapshots(user.uid),
      ]);
      setSavedRoutes(routes);
      setAuditHistory(audits);
    } catch {
      setActionFeedback('Unable to load synced history right now.');
      setTimeout(() => setActionFeedback(null), 3000);
    }
  }, [user]);

  useEffect(() => {
    loadOperatorHistory();
  }, [loadOperatorHistory]);

  const handleSaveRoute = async () => {
    if (!user) return;
    try {
      await createSavedRoute(user.uid, {
        uri: plan.targetUri,
        title: `${plan.parsedScheme.toUpperCase()} -> ${plan.targetUri}`.slice(0, 180),
        scheme: plan.parsedScheme,
        preferredTransport: plan.selectedTransport,
      });
      setActionFeedback('Route saved.');
      setTimeout(() => setActionFeedback(null), 2500);
      await loadOperatorHistory();
    } catch {
      setActionFeedback('Failed to save route.');
      setTimeout(() => setActionFeedback(null), 3000);
    }
  };

  const handleSaveSnapshot = async () => {
    if (!user) return;
    try {
      await createAuditSnapshot(user.uid, {
        targetUri: plan.targetUri,
        primaryAgent: plan.primaryAgent,
        selectedTransport: plan.selectedTransport,
        overallScore: plan.overallScore,
      });
      setActionFeedback('Snapshot recorded.');
      setTimeout(() => setActionFeedback(null), 2500);
      await loadOperatorHistory();
    } catch {
      setActionFeedback('Failed to save snapshot.');
      setTimeout(() => setActionFeedback(null), 3000);
    }
  };

  const handleDeleteRoute = async (id: string) => {
    if (!user) return;
    try {
      await deleteSavedRoute(user.uid, id);
      await loadOperatorHistory();
    } catch {
      setActionFeedback('Failed to delete route.');
      setTimeout(() => setActionFeedback(null), 3000);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0B0F17] text-slate-200 p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div>
            <h2 className="text-xl font-semibold text-slate-50 tracking-tight">Routing Plan</h2>
            <p className="text-sm text-slate-400 mt-1">
              How Android-Mesh-Browser--Runixlabs selected the specialist and transport path for the active URI.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={handleSaveRoute}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-sky-400" />
                  <span>Save route</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveSnapshot}
                  className="px-3.5 py-2 rounded-lg border border-slate-700 hover:border-slate-600 text-slate-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Save snapshot</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={signInWithGoogle}
                className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Sign in to save routes
              </button>
            )}
          </div>
        </div>

        {actionFeedback && <p className="text-xs text-emerald-400">{actionFeedback}</p>}

        {/* Active Decision Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800">
            <div className="text-xs text-slate-400">Target URI</div>
            <div className="text-xs font-mono text-slate-100 mt-1.5 break-all">{plan.targetUri}</div>
          </div>
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800">
            <div className="text-xs text-slate-400">Selected specialist</div>
            <div className="text-sm font-semibold text-sky-300 mt-1">{plan.primaryAgent}</div>
          </div>
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800">
            <div className="text-xs text-slate-400">Transport</div>
            <div className="text-sm font-semibold text-emerald-400 mt-1">
              {plan.selectedTransport.replace(/_/g, ' ')}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800">
            <div className="text-xs text-slate-400">Score &amp; fallbacks</div>
            <div className="text-sm font-semibold text-slate-100 tabular-nums mt-1">
              {plan.overallScore}/100 · {plan.fallbackTransportLadder.length} fallback(s)
            </div>
          </div>
        </div>

        {/* Privacy & Safety Checks */}
        <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Safety Checks</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1">
              <div className="text-slate-100 font-medium">Key isolation</div>
              <p className="text-slate-400 leading-relaxed">
                {plan.securityChecks.ephemeralIdentityUsed
                  ? 'Using ephemeral in-memory keys.'
                  : 'Using connected external signer.'}
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-slate-100 font-medium">Local mesh radio</div>
              <p className="text-slate-400 leading-relaxed">
                {plan.securityChecks.localMeshOptInConfirmed
                  ? 'Opted in — proximity discovery active.'
                  : 'Disabled by default for proximity privacy.'}
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-slate-100 font-medium">Location privacy</div>
              <p className="text-slate-400 leading-relaxed capitalize">
                Mode: {plan.securityChecks.geoPrivacyEnforced.replace(/_/g, ' ')}.
              </p>
            </div>
          </div>
        </div>

        {/* Specialist Bids */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">Agent Bids ({plan.bids.length})</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {plan.bids.map((bid, idx) => {
              const isWinner = bid.agentName.includes(plan.primaryAgent.split(' ')[0]);
              return (
                <div
                  key={idx}
                  className={`p-4 rounded-xl border space-y-2.5 ${
                    isWinner
                      ? 'bg-sky-500/8 border-sky-500/50'
                      : 'bg-[#111827] border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-100">{bid.agentName}</span>
                        {isWinner && <span className="text-xs text-sky-400 font-medium">Selected</span>}
                      </div>
                      <span className="text-xs text-slate-400 capitalize">{bid.specialization}</span>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div className={`text-sm font-semibold ${bid.score >= 80 ? 'text-emerald-400' : 'text-slate-200'}`}>
                        {bid.score}/100
                      </div>
                      <div className="text-xs text-slate-400 font-mono">~{bid.estimatedLatencyMs} ms</div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{bid.rationale}</p>
                  {bid.warnings && bid.warnings.length > 0 && (
                    <div className="flex items-start gap-2 text-xs text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>{bid.warnings.join(' ')}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Execution Trace */}
        <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">Decision Trace</h3>
          <div className="divide-y divide-slate-800/70 text-xs">
            {plan.executionTrace.map((item, idx) => (
              <div key={idx} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-slate-100 font-medium">{item.step}</span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400">{item.agent}</span>
                </div>
                <div className="flex items-center gap-3 text-slate-400">
                  <span>{item.detail}</span>
                  <span className="font-mono tabular-nums text-sky-400 shrink-0">{item.durationMs} ms</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Saved Routes & Snapshots */}
        {user && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">Saved Routes ({savedRoutes.length})</h3>
              {savedRoutes.length === 0 ? (
                <p className="text-xs text-slate-400">No saved routes yet. Click “Save route” above to keep one.</p>
              ) : (
                <div className="divide-y divide-slate-800/70 text-xs">
                  {savedRoutes.map((route) => (
                    <div key={route.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-slate-100 font-mono truncate">{route.uri}</div>
                        <div className="text-slate-400 mt-0.5">{route.scheme} · {route.preferredTransport}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onNavigate(route.uri)}
                          className="p-1.5 text-sky-400 hover:text-sky-300 cursor-pointer"
                          title="Open route"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRoute(route.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                          title="Delete route"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">Audit Snapshots ({auditHistory.length})</h3>
              {auditHistory.length === 0 ? (
                <p className="text-xs text-slate-400">No snapshots recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-800/70 text-xs">
                  {auditHistory.map((audit) => (
                    <div key={audit.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-slate-100 font-mono truncate">{audit.targetUri}</div>
                        <div className="text-slate-400 mt-0.5 truncate">{audit.primaryAgent} · {audit.selectedTransport}</div>
                      </div>
                      <span className="font-mono tabular-nums text-emerald-400 font-medium shrink-0">
                        {audit.overallScore}/100
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
