import React, { useState, useRef, useEffect } from 'react';
import {
  Trash2,
  RefreshCw,
  Sparkles,
  ChevronUp,
  ChevronDown,
  History,
  SlidersHorizontal,
} from 'lucide-react';
import { BrowserSessionState, CoordinatorPlan } from '../types/meshbrowser';
import {
  CommandAutoComplete,
  computeCommandSuggestions,
  computeInlineGhostSuffix,
  computeSessionQuickSuggestions,
} from './CommandAutoComplete';
import { AnsiText } from '../utils/ansiParser';
import { getOfflineCacheStats } from '../utils/offlineStore';

const CMD_HISTORY_STORAGE_KEY = 'meshbrowser_terminal_cmd_history_v1';
const MAX_CMD_HISTORY = 100;

interface TerminalViewProps {
  session: BrowserSessionState;
  onExecuteCommand: (cmd: string) => Promise<{ text: string; plan?: CoordinatorPlan; isError?: boolean }>;
  onNavigate: (uri: string) => void;
  lastPlan?: CoordinatorPlan;
}

interface TerminalLog {
  id: string;
  type: 'input' | 'output' | 'system';
  content: string;
  timestamp: string;
  isError?: boolean;
}

interface LiveSseMetrics {
  connected: boolean;
  activePeers: number;
  packetsSent: number;
  encryptionActive: boolean;
  keyEpoch: number;
  replayRejected: number;
  scionRttMs: number;
  scionIsdAs: string;
  pendingOutbox: number;
  powerMode: string;
}

export const TerminalView: React.FC<TerminalViewProps> = ({
  session,
  onExecuteCommand,
  onNavigate,
  lastPlan,
}) => {
  const [logs, setLogs] = useState<TerminalLog[]>([
    {
      id: 'log-initial-nav',
      type: 'output',
      content: `\x1b[1;36m[Android-Mesh-Browser--Runixlabs]\x1b[0m https://scion-architecture.net/overview.html
\x1b[90mAgent:\x1b[0m Web Specialist  ·  \x1b[90mTransport:\x1b[0m \x1b[32mSCION Multipath\x1b[0m  ·  \x1b[90mPath:\x1b[0m \x1b[34m17-ffaa:1:1\x1b[0m
──────────────────────────────────────────────────────────────────────────
\x1b[1;32mSCION: Path-Aware Internet Architecture\x1b[0m

SCION separates routing into trusted Isolation Domains (ISDs) so packets follow cryptographically verified paths across multiple ISPs.
  • Type \x1b[36mhelp\x1b[0m for all commands, or click any shortcut on the left.
  • Press \x1b[36mTab\x1b[0m to autocomplete commands and URIs, or \x1b[36m↑/↓\x1b[0m for history.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [inputVal, setInputVal] = useState('');
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [cmdHistory, setCmdHistory] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(CMD_HISTORY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((item): item is string => typeof item === 'string').slice(0, MAX_CMD_HISTORY);
        }
      }
    } catch {}
    return [];
  });
  const [isExecuting, setIsExecuting] = useState(false);
  const [showDetailsDrawer, setShowDetailsDrawer] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [dropdownIndex, setDropdownIndex] = useState(0);
  const [hasNavigatedDropdown, setHasNavigatedDropdown] = useState(false);
  const [offlineCacheCount, setOfflineCacheCount] = useState(0);

  const [liveSse, setLiveSse] = useState<LiveSseMetrics>({
    connected: false,
    activePeers: 2,
    packetsSent: 0,
    encryptionActive: true,
    keyEpoch: 1,
    replayRejected: 0,
    scionRttMs: 14,
    scionIsdAs: 'ISD-17',
    pendingOutbox: 0,
    powerMode: 'NORMAL',
  });

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const draftInputRef = useRef<string>('');

  const activeSuggestions = computeCommandSuggestions(inputVal, session).slice(0, 7);
  const inlineGhostSuffix = computeInlineGhostSuffix(inputVal, activeSuggestions);
  const sessionQuickSuggestions = computeSessionQuickSuggestions(session);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  useEffect(() => {
    getOfflineCacheStats().then((s) => setOfflineCacheCount(s.cacheCount + s.commandCount)).catch(() => {});
  }, [logs.length]);

  useEffect(() => {
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/events');
      es.onopen = () => {
        setLiveSse((prev) => ({ ...prev, connected: true }));
      };
      es.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          if (payload.type === 'heartbeat' && payload.data) {
            const d = payload.data;
            setLiveSse({
              connected: true,
              activePeers: d.udp?.activePeerCount ?? 2,
              packetsSent: d.udp?.totalPacketsSent ?? 0,
              encryptionActive: Boolean(d.udp?.encryptionActive),
              keyEpoch: d.udp?.keyEpoch ?? 1,
              replayRejected: d.udp?.totalReplayRejected ?? 0,
              scionRttMs: d.scion?.activeRttMs ?? 14,
              scionIsdAs: d.scion?.localIsdAs || 'ISD-17',
              pendingOutbox: d.sqlite?.pendingOutboxCount ?? 0,
              powerMode: d.hardware?.powerMode || 'NORMAL',
            });
          } else if (payload.type === 'encryption_toggled') {
            setLiveSse((prev) => ({
              ...prev,
              encryptionActive: Boolean(payload.data?.encryptionActive),
              keyEpoch: payload.data?.keyEpoch ?? prev.keyEpoch,
            }));
          } else if (payload.type === 'key_rotated') {
            setLiveSse((prev) => ({
              ...prev,
              keyEpoch: payload.data?.keyEpoch ?? prev.keyEpoch + 1,
            }));
          } else if (payload.type === 'replay_rejected') {
            setLiveSse((prev) => ({
              ...prev,
              replayRejected: prev.replayRejected + 1,
            }));
          } else if (payload.type === 'scion_probed' && payload.data?.ewmaRttMs) {
            setLiveSse((prev) => ({
              ...prev,
              scionRttMs: payload.data.ewmaRttMs,
            }));
          }
        } catch {}
      };
      es.onerror = () => {
        setLiveSse((prev) => ({ ...prev, connected: false }));
      };
    } catch {}
    return () => {
      es?.close();
    };
  }, []);

  const placeCursorAtEnd = (length: number) => {
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.setSelectionRange(length, length);
      }
    });
  };

  const stepHistory = (direction: 'up' | 'down') => {
    if (direction === 'up') {
      if (cmdHistory.length === 0) return;
      if (historyIndex === -1) {
        draftInputRef.current = inputVal;
      }
      const nextIdx = Math.min(historyIndex + 1, cmdHistory.length - 1);
      const nextCmd = cmdHistory[nextIdx];
      setHistoryIndex(nextIdx);
      setInputVal(nextCmd);
      setIsDropdownOpen(false);
      setHasNavigatedDropdown(false);
      placeCursorAtEnd(nextCmd.length);
      return;
    }

    if (historyIndex === -1) return;
    if (historyIndex === 0) {
      const restored = draftInputRef.current;
      setHistoryIndex(-1);
      setInputVal(restored);
      setIsDropdownOpen(false);
      setHasNavigatedDropdown(false);
      placeCursorAtEnd(restored.length);
      return;
    }

    const nextIdx = historyIndex - 1;
    const nextCmd = cmdHistory[nextIdx];
    setHistoryIndex(nextIdx);
    setInputVal(nextCmd);
    setIsDropdownOpen(false);
    setHasNavigatedDropdown(false);
    placeCursorAtEnd(nextCmd.length);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputVal(val);
    draftInputRef.current = val;
    setHistoryIndex(-1);
    if (!isDropdownOpen && val.length > 0) {
      setIsDropdownOpen(true);
    }
    setDropdownIndex(0);
    setHasNavigatedDropdown(false);
  };

  const handleAutoCompleteSelect = (completedText: string, shouldExecuteImmediately = false) => {
    if (shouldExecuteImmediately) {
      setIsDropdownOpen(false);
      setHasNavigatedDropdown(false);
      handleExecute(completedText);
    } else {
      const needsSpace = !completedText.endsWith(' ');
      const nextVal = completedText + (needsSpace ? ' ' : '');
      setInputVal(nextVal);
      setIsDropdownOpen(true);
      setHasNavigatedDropdown(false);
      setDropdownIndex(0);
      placeCursorAtEnd(nextVal.length);
    }
  };

  const handleExecute = async (commandToRun?: string) => {
    const command = (commandToRun !== undefined ? commandToRun : inputVal).trim();
    if (!command || isExecuting) return;

    setIsDropdownOpen(false);
    setHasNavigatedDropdown(false);
    setIsExecuting(true);
    setInputVal('');
    draftInputRef.current = '';
    setCmdHistory((prev) => {
      const deduped = prev[0] === command ? prev.slice(1) : prev;
      const next = [command, ...deduped].slice(0, MAX_CMD_HISTORY);
      try {
        localStorage.setItem(CMD_HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
    setHistoryIndex(-1);

    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setLogs((prev) => [
      ...prev,
      {
        id: `in-${Date.now()}`,
        type: 'input',
        content: command,
        timestamp: timeStr,
      },
    ]);

    try {
      const result = await onExecuteCommand(command);
      if (result.text === '__CLEAR__') {
        setLogs([]);
      } else if (result.text) {
        setLogs((prev) => [
          ...prev,
          {
            id: `out-${Date.now()}`,
            type: 'output',
            content: result.text,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            isError: result.isError,
          },
        ]);
      }
    } catch (err) {
      setLogs((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          type: 'output',
          content: `\x1b[31mError: ${err instanceof Error ? err.message : String(err)}\x1b[0m`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          isError: true,
        },
      ]);
    } finally {
      setIsExecuting(false);
      const isFinePointer =
        typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;
      if (isFinePointer) {
        setTimeout(() => inputRef.current?.focus(), 50);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault();
      stepHistory('up');
      return;
    }
    if (e.altKey && e.key === 'ArrowDown') {
      e.preventDefault();
      stepHistory('down');
      return;
    }

    if (
      e.key === 'ArrowRight' &&
      inlineGhostSuffix &&
      inputRef.current &&
      inputRef.current.selectionStart === inputVal.length
    ) {
      e.preventDefault();
      const completed = `${inputVal}${inlineGhostSuffix}`;
      setInputVal(completed);
      draftInputRef.current = completed;
      placeCursorAtEnd(completed.length);
      return;
    }

    if (e.key === 'Tab' && activeSuggestions.length > 0) {
      e.preventDefault();
      const targetIdx = isDropdownOpen ? dropdownIndex : 0;
      const selected = activeSuggestions[targetIdx];
      if (selected) {
        handleAutoCompleteSelect(selected.text, false);
      }
      return;
    }

    if (isDropdownOpen && activeSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHasNavigatedDropdown(true);
        setDropdownIndex((prev) => (prev + 1) % activeSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHasNavigatedDropdown(true);
        setDropdownIndex((prev) => (prev - 1 + activeSuggestions.length) % activeSuggestions.length);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsDropdownOpen(false);
        setHasNavigatedDropdown(false);
        return;
      }
      if (e.key === 'Enter' && hasNavigatedDropdown) {
        e.preventDefault();
        const selected = activeSuggestions[dropdownIndex];
        if (selected) {
          const isComplete = !selected.displayText.includes('<') && !selected.displayText.includes('[');
          handleAutoCompleteSelect(selected.text, isComplete);
          return;
        }
      }
    }

    if (e.key === 'Enter') {
      handleExecute();
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'p')) {
      e.preventDefault();
      stepHistory('up');
    } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'n')) {
      e.preventDefault();
      stepHistory('down');
    }
  };

  const topBids = (lastPlan?.bids || [])
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return (
    <div className="flex h-full w-full bg-[#0B0F17] text-slate-200 overflow-hidden">
      {/* Clean Quick Rail Sidebar */}
      <aside className="w-60 border-r border-slate-800/80 bg-[#0E1420] p-4 hidden md:flex flex-col justify-between shrink-0 overflow-y-auto">
        <div className="space-y-6">
          {/* Quick Actions */}
          <div className="space-y-2">
            <h2 className="text-xs font-semibold text-slate-400 px-2">Quick Actions</h2>
            <div className="space-y-0.5 text-sm">
              {[
                { label: 'Inspect routing plan', cmd: 'coordinator plan' },
                { label: 'List SCION paths', cmd: 'scion paths' },
                { label: 'Check GeoRelays', cmd: 'relays' },
                { label: session.localMeshOptIn ? 'Pause local mesh' : 'Enable local mesh', cmd: session.localMeshOptIn ? 'mesh off' : 'mesh on' },
                { label: 'Flush outbox queue', cmd: 'outbox flush' },
                { label: 'Show all commands', cmd: 'help' },
              ].map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => handleExecute(action.cmd)}
                  className="w-full text-left px-2.5 py-1.5 rounded-md text-slate-300 hover:text-slate-50 hover:bg-slate-800/70 transition-colors cursor-pointer text-[13px]"
                >
                  {action.label}
                </button>
              ))}
            </div>
          </div>

          {/* Pinned Places */}
          <div className="space-y-2">
            <h2 className="text-xs font-semibold text-slate-400 px-2">Pinned Places</h2>
            <div className="space-y-0.5 text-xs font-mono">
              {[
                { label: 'SCION Architecture', uri: 'https://scion-architecture.net/overview.html' },
                { label: 'bitchat:#mesh-berlin', uri: 'bitchat:#mesh-berlin' },
                { label: 'nostr:npub1meshbrowser', uri: 'nostr:npub1meshbrowser777x' },
                { label: 'bitchat:#global', uri: 'bitchat:#global' },
              ].map((item) => {
                const isActive = session.currentUri === item.uri;
                return (
                  <button
                    key={item.uri}
                    type="button"
                    onClick={() => onNavigate(item.uri)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-md truncate transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-sky-500/15 text-sky-300 font-medium'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Quiet Live State Summary */}
        <div className="pt-4 mt-6 border-t border-slate-800/80 space-y-2 text-xs text-slate-400 px-2">
          <div className="flex items-center justify-between">
            <span>Stream</span>
            <span className={liveSse.connected ? 'text-emerald-400 font-medium' : 'text-amber-400'}>
              {liveSse.connected ? 'Connected' : 'Connecting'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Encryption</span>
            <span className={liveSse.encryptionActive ? 'text-emerald-400 font-medium' : 'text-amber-400'}>
              {liveSse.encryptionActive ? `AEAD · E${liveSse.keyEpoch}` : 'Off'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Offline Cache</span>
            <span className="font-mono tabular-nums text-slate-300">{offlineCacheCount} items</span>
          </div>
        </div>
      </aside>

      {/* Main Command Center Pane */}
      <section className="flex-1 flex flex-col bg-[#0B0F17] relative min-w-0">
        {/* Minimal Session Context Bar */}
        <div className="px-4 sm:px-6 h-10 bg-[#0E1420]/60 border-b border-slate-800/70 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0 text-slate-400">
            <span className="font-medium text-slate-200 shrink-0">Session</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-300 truncate">{session.currentUri}</span>
          </div>

          <button
            type="button"
            onClick={() => handleExecute('clear')}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
            title="Clear output"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>

        {/* Readable Output Stream */}
        <div
          className="flex-1 px-3 sm:px-6 py-4 sm:py-5 overflow-y-auto font-mono text-[13px] leading-relaxed selection:bg-sky-500/25 selection:text-white"
        >
          <div className="max-w-5xl space-y-5">
            {logs.map((log) => (
              <div key={log.id}>
                {log.type === 'input' && (
                  <div className="flex items-center gap-2.5 text-slate-100 pb-1">
                    <span className="text-sky-400 font-semibold select-none">&gt;</span>
                    <span className="font-medium">{log.content}</span>
                    <span className="text-[11px] text-slate-500 tabular-nums ml-auto shrink-0">
                      {log.timestamp}
                    </span>
                  </div>
                )}

                {log.type === 'output' && (
                  <div
                    className={`rounded-lg px-4 py-3.5 border ${
                      log.isError
                        ? 'bg-rose-950/20 border-rose-500/30 text-rose-200'
                        : 'bg-[#111827]/75 border-slate-800/80 text-slate-200'
                    }`}
                  >
                    <div className="whitespace-pre-wrap break-words">
                      <AnsiText text={log.content} />
                    </div>
                  </div>
                )}

                {log.type === 'system' && (
                  <div className="text-slate-400 text-xs whitespace-pre-wrap px-1">
                    <AnsiText text={log.content} />
                  </div>
                )}
              </div>
            ))}

            {isExecuting && (
              <div className="flex items-center gap-2 text-xs text-sky-400 px-1">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Evaluating route and running command...</span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Optional Expandable Routing Breakdown Drawer */}
        {showDetailsDrawer && (
          <div className="border-t border-slate-800 bg-[#0E1420] px-4 sm:px-6 py-3 shrink-0">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-200">
                Active Routing Bids · {lastPlan?.selectedTransport || 'scion_multipath'}
              </span>
              <span className="text-xs text-slate-400 tabular-nums">
                Replay blocked: {liveSse.replayRejected} · Outbox: {liveSse.pendingOutbox}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {topBids.map((bid, idx) => (
                <div
                  key={bid.agentName}
                  className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    idx === 0
                      ? 'bg-sky-500/10 border-sky-500/40 text-slate-100'
                      : 'bg-[#111827] border-slate-800 text-slate-300'
                  }`}
                >
                  <span className="truncate font-medium">{bid.agentName}</span>
                  <span className="font-mono tabular-nums text-slate-400 shrink-0">
                    {bid.score} · {bid.estimatedLatencyMs}ms
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Compact Single-Row Status Strip */}
        <div className="px-4 sm:px-6 h-9 border-t border-slate-800/80 bg-[#0E1420] flex items-center justify-between gap-4 text-xs text-slate-400 shrink-0 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0 tabular-nums">
            <span className="text-slate-200 font-medium">
              {lastPlan?.selectedTransport?.replace(/_/g, ' ') || 'SCION multipath'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{liveSse.scionIsdAs}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-emerald-400">{liveSse.scionRttMs} ms</span>
            <span aria-hidden="true">·</span>
            <span>{liveSse.activePeers} peers</span>
            {liveSse.pendingOutbox > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400">{liveSse.pendingOutbox} queued</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Epoch {liveSse.keyEpoch}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowDetailsDrawer((v) => !v)}
            className="flex items-center gap-1.5 text-slate-300 hover:text-sky-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{showDetailsDrawer ? 'Hide details' : 'Routing details'}</span>
          </button>
        </div>

        {/* Friendly Contextual Suggestions Strip */}
        <div className="px-4 sm:px-6 py-1.5 bg-[#0B0F17] border-t border-slate-800/50 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          <span className="text-xs text-slate-500 shrink-0 mr-1">Suggested:</span>
          {sessionQuickSuggestions.map((s) => (
            <button
              key={s.command}
              type="button"
              onClick={() => handleExecute(s.command)}
              title={s.reason}
              className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-xs font-mono text-slate-300 hover:text-slate-50 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Prompt Input Footer */}
        <footer className="min-h-[56px] py-1.5 bg-[#0E1420] border-t border-slate-800/80 flex items-center px-3 sm:px-6 gap-2 sm:gap-3 z-20 relative shrink-0">
          <CommandAutoComplete
            inputVal={inputVal}
            session={session}
            selectedIndex={dropdownIndex}
            isOpen={isDropdownOpen}
            onClose={() => setIsDropdownOpen(false)}
            onSelect={handleAutoCompleteSelect}
          />

          <button
            id="terminal-autocomplete-toggle-btn"
            type="button"
            onClick={() => {
              setIsDropdownOpen((prev) => !prev);
              inputRef.current?.focus();
            }}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
              isDropdownOpen
                ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white hover:border-slate-600'
            }`}
            title="Show command and URI suggestions"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Commands</span>
          </button>

          <span className="text-sky-400 font-mono text-sm font-semibold shrink-0 select-none">&gt;</span>

          <div className="flex-1 flex items-center relative min-w-0">
            {inlineGhostSuffix && (
              <div
                aria-hidden="true"
                className="absolute inset-0 flex items-center pointer-events-none font-mono text-sm whitespace-pre overflow-hidden"
              >
                <span className="text-transparent">{inputVal}</span>
                <span className="text-slate-600">{inlineGhostSuffix}</span>
              </div>
            )}

            <input
              ref={inputRef}
              id="terminal-cli-input"
              type="text"
              enterKeyHint="send"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={inputVal}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onFocus={() => {
                if (inputVal.length > 0) setIsDropdownOpen(true);
              }}
              disabled={isExecuting}
              className="w-full bg-transparent border-none outline-none font-mono text-base sm:text-sm text-slate-100 placeholder-slate-500 focus:ring-0 focus:outline-none relative z-10 min-h-[40px]"
              placeholder="Command, URL, or /msg"
            />
          </div>

          {cmdHistory.length > 0 && (
            <div className="flex items-center gap-0.5 text-xs text-slate-400 shrink-0 tabular-nums">
              <History className="w-3.5 h-3.5 mr-1 text-slate-500" />
              <span className={historyIndex >= 0 ? 'text-sky-400 font-medium mr-1' : 'mr-1'}>
                {historyIndex >= 0 ? `${historyIndex + 1}/${cmdHistory.length}` : `${cmdHistory.length}`}
              </span>
              <button
                id="terminal-history-prev-btn"
                type="button"
                onClick={() => stepHistory('up')}
                disabled={historyIndex >= cmdHistory.length - 1}
                className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                title="Previous command"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button
                id="terminal-history-next-btn"
                type="button"
                onClick={() => stepHistory('down')}
                disabled={historyIndex === -1}
                className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                title="Next command"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => handleExecute()}
            disabled={isExecuting || !inputVal.trim()}
            className="inline-flex items-center justify-center px-3.5 min-h-[38px] sm:min-h-[34px] rounded-md bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            Run
          </button>
        </footer>
      </section>
    </div>
  );
};
