import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Terminal,
  GitBranch,
  Network,
  Smartphone,
  Bot,
  BookOpen,
  Shield,
  Columns2,
  KeyRound,
  Download,
  RefreshCw,
  Globe,
  CornerDownLeft,
} from 'lucide-react';
import type { MeshTab } from './HeaderNav';

export interface PaletteAction {
  id: string;
  label: string;
  group: 'Navigate' | 'Actions' | 'Quick Destinations';
  keywords: string;
  icon: React.ReactNode;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  setActiveTab: (tab: MeshTab) => void;
  onNavigate: (uri: string) => void;
  onToggleSplitView: () => void;
  splitView: boolean;
  onOpenPrivacyModal: () => void;
  onRotateMeshKey: () => void;
  onTriggerFailoverCheck: () => void;
  onFlushSyncQueue: () => void;
  onExportDiagnostics: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  setActiveTab,
  onNavigate,
  onToggleSplitView,
  splitView,
  onOpenPrivacyModal,
  onRotateMeshKey,
  onTriggerFailoverCheck,
  onFlushSyncQueue,
  onExportDiagnostics,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const actions = useMemo<PaletteAction[]>(
    () => [
      { id: 'nav-term', label: 'Command Center (Terminal)', group: 'Navigate', keywords: 'terminal command home', icon: <Terminal className="w-4 h-4" />, shortcut: '1', run: () => setActiveTab('terminal') },
      { id: 'nav-coord', label: 'Routing Plan', group: 'Navigate', keywords: 'routing coordinator plan', icon: <GitBranch className="w-4 h-4" />, shortcut: '2', run: () => setActiveTab('coordinator') },
      { id: 'nav-net', label: 'Network & Identity', group: 'Navigate', keywords: 'network scion georelays cloudflare bitchat webrtc dm vault audit', icon: <Network className="w-4 h-4" />, shortcut: '3', run: () => setActiveTab('network') },
      { id: 'nav-edge', label: 'Edge & Key Rotation', group: 'Navigate', keywords: 'termux edge android replay rotation', icon: <Smartphone className="w-4 h-4" />, shortcut: '4', run: () => setActiveTab('termux') },
      { id: 'nav-ai', label: 'Copilot & Live Voice', group: 'Navigate', keywords: 'ai copilot voice chat', icon: <Bot className="w-4 h-4" />, shortcut: '5', run: () => setActiveTab('ai') },
      { id: 'nav-spec', label: 'Architecture Specs', group: 'Navigate', keywords: 'specs docs packages', icon: <BookOpen className="w-4 h-4" />, shortcut: '6', run: () => setActiveTab('architecture') },

      { id: 'act-split', label: splitView ? 'Close Split Workspace' : 'Open Split Workspace (Terminal + Network)', group: 'Actions', keywords: 'split side pane layout', icon: <Columns2 className="w-4 h-4" />, run: onToggleSplitView },
      { id: 'act-rotate', label: 'Rotate UDP Mesh Encryption Key', group: 'Actions', keywords: 'rotate key epoch chacha20 security', icon: <KeyRound className="w-4 h-4" />, run: onRotateMeshKey },
      { id: 'act-failover', label: 'Run SCION Failover Health Check', group: 'Actions', keywords: 'scion failover probe circuit breaker', icon: <RefreshCw className="w-4 h-4" />, run: onTriggerFailoverCheck },
      { id: 'act-sync', label: 'Flush Offline Background Sync Queue', group: 'Actions', keywords: 'offline sync queue flush indexeddb', icon: <RefreshCw className="w-4 h-4" />, run: onFlushSyncQueue },
      { id: 'act-bundle', label: 'Export Redacted Diagnostic Bundle', group: 'Actions', keywords: 'export diagnostics audit bundle json', icon: <Download className="w-4 h-4" />, run: onExportDiagnostics },
      { id: 'act-privacy', label: 'Open Privacy & Key Settings', group: 'Actions', keywords: 'privacy security settings modal', icon: <Shield className="w-4 h-4" />, run: onOpenPrivacyModal },

      { id: 'uri-welcome', label: 'mesh://welcome', group: 'Quick Destinations', keywords: 'welcome home start', icon: <Globe className="w-4 h-4" />, run: () => { onNavigate('mesh://welcome'); setActiveTab('terminal'); } },
      { id: 'uri-general', label: 'bitchat://#general', group: 'Quick Destinations', keywords: 'bitchat chat general channel', icon: <Globe className="w-4 h-4" />, run: () => { onNavigate('bitchat://#general'); setActiveTab('terminal'); } },
      { id: 'uri-ops', label: 'bitchat://#mesh-ops', group: 'Quick Destinations', keywords: 'bitchat ops channel', icon: <Globe className="w-4 h-4" />, run: () => { onNavigate('bitchat://#mesh-ops'); setActiveTab('terminal'); } },
    ],
    [onExportDiagnostics, onFlushSyncQueue, onNavigate, onOpenPrivacyModal, onRotateMeshKey, onToggleSplitView, onTriggerFailoverCheck, setActiveTab, splitView]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % Math.max(1, filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].run();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm pt-[12vh] px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        className="w-full max-w-xl bg-[#111827] border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a view, route action, or mesh URI…"
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <kbd className="text-[11px] font-mono text-slate-500 bg-[#0B0F17] border border-slate-800 rounded px-1.5 py-0.5">
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">No matching commands found.</div>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                    selected
                      ? 'bg-sky-500/15 text-slate-100'
                      : 'text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={selected ? 'text-sky-400' : 'text-slate-500'}>{item.icon}</span>
                    <div className="min-w-0">
                      <div className="font-medium truncate">{item.label}</div>
                      <div className="text-[10px] text-slate-500">{item.group}</div>
                    </div>
                  </div>
                  {selected ? (
                    <CornerDownLeft className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  ) : item.shortcut ? (
                    <span className="text-[10px] font-mono text-slate-500">{item.shortcut}</span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
