/**
 * Android-Mesh-Browser--Runixlabs: Android-First Terminal Browser & Multi-Transport Edge Command Center
 */

import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { WifiOff, Loader2, CheckCircle2 } from 'lucide-react';
import { BrowserSessionState, CoordinatorPlan } from './types/meshbrowser';
import { browserEngine } from './services/browser';
import { coordinatorService } from './services/coordinator';
import { HeaderNav, MobileBottomNav, MeshTab } from './components/HeaderNav';
import { TerminalView } from './components/TerminalView';
import { CommandPalette } from './components/CommandPalette';
import { useAuth } from './contexts/AuthContext';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useNetworkProfile } from './hooks/useNetworkProfile';
import { syncLocalDtnBundles } from './utils/dtnStore';
import {
  recordOfflineCommand,
  putOfflineCacheEntry,
  flushOfflineSyncQueue,
  getOfflineCacheStats,
} from './utils/offlineStore';

const CoordinatorInspector = lazy(() =>
  import('./components/CoordinatorInspector').then((m) => ({ default: m.CoordinatorInspector }))
);
const NetworkTopologyView = lazy(() =>
  import('./components/NetworkTopologyView').then((m) => ({ default: m.NetworkTopologyView }))
);
const ArchitectureSpecView = lazy(() =>
  import('./components/ArchitectureSpecView').then((m) => ({ default: m.ArchitectureSpecView }))
);
const TermuxEdgeView = lazy(() =>
  import('./components/TermuxEdgeView').then((m) => ({ default: m.TermuxEdgeView }))
);
const AiAssistantView = lazy(() =>
  import('./components/AiAssistantView').then((m) => ({ default: m.AiAssistantView }))
);
const SecurityPrivacyModal = lazy(() =>
  import('./components/SecurityPrivacyModal').then((m) => ({ default: m.SecurityPrivacyModal }))
);

const ViewLoader: React.FC = () => (
  <div className="flex h-full w-full items-center justify-center bg-[#0B0F17] text-slate-400 text-sm gap-2">
    <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
    <span>Loading view...</span>
  </div>
);

export default function App() {
  const { syncedPrefs } = useAuth();
  const isOnline = useOnlineStatus();
  useNetworkProfile();
  const [session, setSession] = useState<BrowserSessionState>(browserEngine.getState());
  const [activeTab, setActiveTab] = useState<MeshTab>(() => {
    if (typeof window === 'undefined') return 'terminal';
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    const valid: MeshTab[] = ['terminal', 'coordinator', 'network', 'termux', 'ai', 'architecture'];
    return tabParam && valid.includes(tabParam as MeshTab) ? (tabParam as MeshTab) : 'terminal';
  });
  const [lastPlan, setLastPlan] = useState<CoordinatorPlan>(() =>
    coordinatorService.generatePlan(session.currentUri, session)
  );
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [splitView, setSplitView] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const hydratedRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  }, []);

  const handleUpdateSession = (updater: (prev: BrowserSessionState) => BrowserSessionState) => {
    const nextState = browserEngine.updateState(updater);
    setSession(nextState);
    const updatedPlan = coordinatorService.generatePlan(nextState.currentUri, nextState);
    setLastPlan(updatedPlan);
  };

  const handleFlushSyncQueue = useCallback(async () => {
    const [stats, dtnStats] = await Promise.all([
      flushOfflineSyncQueue(),
      syncLocalDtnBundles(),
    ]);
    const after = await getOfflineCacheStats();
    setPendingSyncCount(after.pendingSyncCount);
    if (stats.attempted > 0 || dtnStats.sent > 0) {
      showToast(
        `Synced ${stats.succeeded}/${stats.attempted} action(s)${dtnStats.sent > 0 ? ` · ${dtnStats.sent} DTN bundle(s)` : ''}.`
      );
    }
  }, [showToast]);

  // Global Cmd/Ctrl + K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Auto-flush IndexedDB background sync queue on reconnect & SW sync trigger
  useEffect(() => {
    getOfflineCacheStats().then((s) => setPendingSyncCount(s.pendingSyncCount)).catch(() => {});
    if (isOnline) {
      handleFlushSyncQueue();
    }
  }, [isOnline, handleFlushSyncQueue]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'MESHBROWSER_FLUSH_SYNC_QUEUE') {
        handleFlushSyncQueue();
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [handleFlushSyncQueue]);

  useEffect(() => {
    if (!syncedPrefs) {
      hydratedRef.current = false;
      return;
    }
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      handleUpdateSession((prev) => ({
        ...prev,
        geoPrivacyMode: syncedPrefs.geoPrivacyMode,
        localMeshOptIn: syncedPrefs.localMeshOptIn,
        psiphonActive: syncedPrefs.psiphonActive,
        cloudflareActive: syncedPrefs.cloudflareActive,
      }));
    }
  }, [syncedPrefs]);

  const handleNavigate = async (uri: string) => {
    const result = await browserEngine.navigateToUri(uri);
    setSession(browserEngine.getState());
    if (result.plan) {
      setLastPlan(result.plan);
    }
    if (result.text) {
      putOfflineCacheEntry({
        uri,
        title: uri,
        content: result.text.slice(0, 20000),
        savedAt: Date.now(),
      }).catch(() => {});
    }
  };

  const handleExecuteCommand = async (command: string) => {
    recordOfflineCommand(command, isOnline).catch(() => {});
    const result = await browserEngine.executeCommand(command);
    setSession(browserEngine.getState());
    if (result.plan) {
      setLastPlan(result.plan);
    }
    return result;
  };

  const handleRotateMeshKey = async () => {
    try {
      const res = await fetch('/api/mesh/rotate-key', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        showToast(`Rotated UDP encryption key to epoch ${data.keyEpoch}.`);
      } else {
        showToast(data.error || 'Key rotation failed.');
      }
    } catch {
      showToast('Unable to rotate key while offline.');
    }
  };

  const handleTriggerFailoverCheck = async () => {
    try {
      const res = await fetch('/api/scion/failover-check', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        showToast(
          data.failover?.switched
            ? `Failover switched route to ${data.failover.activePathId}.`
            : 'Active SCION route is healthy.'
        );
      }
    } catch {
      showToast('Failover check unavailable offline.');
    }
  };

  const handleExportDiagnostics = async () => {
    try {
      const res = await fetch('/api/audit/bundle');
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'android-mesh-browser-runixlabs-diagnostics-redacted.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported redacted diagnostic bundle.');
    } catch {
      showToast('Diagnostic export unavailable offline.');
    }
  };

  return (
    <div className="flex flex-col h-[100dvh] w-full bg-[#0B0F17] text-slate-200 font-sans overflow-hidden">
      <HeaderNav
        session={session}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onNavigate={handleNavigate}
        onOpenPrivacyModal={() => setIsPrivacyModalOpen(true)}
        onOpenPalette={() => setIsPaletteOpen(true)}
        splitView={splitView}
        onToggleSplitView={() => setSplitView((v) => !v)}
      />

      <main className="flex-1 min-h-0 relative overflow-hidden bg-[#0B0F17]">
        {splitView ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 h-full w-full divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
            <div className="min-h-0 min-w-0 h-full overflow-hidden">
              <TerminalView
                session={session}
                onExecuteCommand={handleExecuteCommand}
                onNavigate={handleNavigate}
                lastPlan={lastPlan}
              />
            </div>
            <div className="min-h-0 min-w-0 h-full overflow-hidden">
              <Suspense fallback={<ViewLoader />}>
                <NetworkTopologyView
                  session={session}
                  onUpdateSession={handleUpdateSession}
                />
              </Suspense>
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'terminal' && (
              <TerminalView
                session={session}
                onExecuteCommand={handleExecuteCommand}
                onNavigate={handleNavigate}
                lastPlan={lastPlan}
              />
            )}

            <Suspense fallback={<ViewLoader />}>
              {activeTab === 'coordinator' && (
                <CoordinatorInspector
                  plan={lastPlan}
                  session={session}
                  onNavigate={(uri) => {
                    handleNavigate(uri);
                    setActiveTab('terminal');
                  }}
                />
              )}

              {activeTab === 'network' && (
                <NetworkTopologyView
                  session={session}
                  onUpdateSession={handleUpdateSession}
                />
              )}

              {activeTab === 'architecture' && <ArchitectureSpecView />}

              {activeTab === 'termux' && <TermuxEdgeView />}

              {activeTab === 'ai' && <AiAssistantView />}
            </Suspense>
          </>
        )}
      </main>

      <MobileBottomNav
        activeTab={activeTab}
        setActiveTab={(t) => {
          setSplitView(false);
          setActiveTab(t);
        }}
      />

      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        setActiveTab={(t) => {
          setSplitView(false);
          setActiveTab(t);
        }}
        onNavigate={handleNavigate}
        onToggleSplitView={() => setSplitView((v) => !v)}
        splitView={splitView}
        onOpenPrivacyModal={() => setIsPrivacyModalOpen(true)}
        onRotateMeshKey={handleRotateMeshKey}
        onTriggerFailoverCheck={handleTriggerFailoverCheck}
        onFlushSyncQueue={handleFlushSyncQueue}
        onExportDiagnostics={handleExportDiagnostics}
      />

      {isPrivacyModalOpen && (
        <Suspense fallback={null}>
          <SecurityPrivacyModal
            isOpen={isPrivacyModalOpen}
            onClose={() => setIsPrivacyModalOpen(false)}
            session={session}
            onUpdateSession={handleUpdateSession}
          />
        </Suspense>
      )}

      {toast && (
        <div className="fixed bottom-20 md:bottom-16 right-3 sm:right-4 z-50 flex items-center gap-2 rounded-lg bg-[#111827] border border-sky-500/40 px-3.5 py-2 text-xs font-medium text-slate-100 shadow-lg max-w-[calc(100vw-1.5rem)]">
          <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {!isOnline && (
        <div className="fixed bottom-20 md:bottom-16 left-3 sm:left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500/95 px-3.5 py-2 text-xs font-medium text-slate-950 shadow-lg max-w-[calc(100vw-1.5rem)]">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            Offline — Using cached shell{pendingSyncCount > 0 ? ` · ${pendingSyncCount} action${pendingSyncCount === 1 ? '' : 's'} queued` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
