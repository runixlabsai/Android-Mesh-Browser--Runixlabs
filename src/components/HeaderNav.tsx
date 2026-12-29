import React from 'react';
import {
  Compass,
  ArrowRight,
  Shield,
  LogIn,
  LogOut,
  Search,
  Columns2,
  Terminal,
  Route,
  Network,
  Cpu,
  Bot,
  BookOpen,
} from 'lucide-react';
import { BrowserSessionState, ProtocolScheme } from '../types/meshbrowser';
import { useAuth } from '../contexts/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';

export type MeshTab = 'terminal' | 'coordinator' | 'network' | 'termux' | 'ai' | 'architecture';

interface HeaderNavProps {
  session: BrowserSessionState;
  activeTab: MeshTab;
  setActiveTab: (tab: MeshTab) => void;
  onNavigate: (uri: string) => void;
  onOpenPrivacyModal: () => void;
  onOpenPalette?: () => void;
  splitView?: boolean;
  onToggleSplitView?: () => void;
}

const NAV_ITEMS: Array<{ id: MeshTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'terminal', label: 'Command', icon: Terminal },
  { id: 'coordinator', label: 'Routing', icon: Route },
  { id: 'network', label: 'Network', icon: Network },
  { id: 'termux', label: 'Edge', icon: Cpu },
  { id: 'ai', label: 'Copilot', icon: Bot },
  { id: 'architecture', label: 'Specs', icon: BookOpen },
];

export const HeaderNav: React.FC<HeaderNavProps> = ({
  session,
  activeTab,
  setActiveTab,
  onNavigate,
  onOpenPrivacyModal,
  onOpenPalette,
  splitView = false,
  onToggleSplitView,
}) => {
  const { user, signInWithGoogle, signOut, authError } = useAuth();
  const [urlInput, setUrlInput] = React.useState(session.currentUri);

  React.useEffect(() => {
    setUrlInput(session.currentUri);
  }, [session.currentUri]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (urlInput.trim()) {
      onNavigate(urlInput.trim());
      if (activeTab !== 'terminal') {
        setActiveTab('terminal');
      }
    }
  };

  const currentScheme: ProtocolScheme = urlInput.startsWith('https:')
    ? 'https'
    : urlInput.startsWith('http:')
      ? 'http'
      : urlInput.startsWith('nostr:')
        ? 'nostr'
        : urlInput.startsWith('bitchat:')
          ? 'bitchat'
          : 'internal';

  const schemeLabel =
    currentScheme === 'https' || currentScheme === 'http'
      ? 'Web'
      : currentScheme === 'nostr'
        ? 'Nostr'
        : currentScheme === 'bitchat'
          ? 'BitChat'
          : 'Local';

  const schemeColor =
    currentScheme === 'https' || currentScheme === 'http'
      ? 'text-emerald-400'
      : currentScheme === 'nostr'
        ? 'text-violet-400'
        : currentScheme === 'bitchat'
          ? 'text-amber-400'
          : 'text-sky-400';

  return (
    <header className="bg-[#0E1420] border-b border-slate-800/80 select-none shrink-0 safe-pt">
      {/* Zone 1–3 Top Bar Contract */}
      <div className="px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-6">
        {/* Zone 1: Brand wordmark (adaptive for Android portrait widths) */}
        <button
          type="button"
          onClick={() => setActiveTab('terminal')}
          title="Android-Mesh-Browser--Runixlabs"
          aria-label="Android-Mesh-Browser--Runixlabs"
          className="text-sm sm:text-base font-semibold tracking-tight text-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded min-h-[40px] flex items-center"
        >
          <span className="xl:hidden">Mesh Browser</span>
          <span className="hidden xl:inline">Android-Mesh-Browser--Runixlabs</span>
        </button>

        {/* Zone 2: Desktop typographic navigation links (mobile uses bottom nav bar) */}
        <nav className="hidden md:flex items-center gap-4 lg:gap-5 overflow-x-auto no-scrollbar min-w-0">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                id={`tab-${item.id}`}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative px-2 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded ${
                  isActive
                    ? 'text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute left-2 right-2 -bottom-[11px] h-[2px] bg-sky-400 rounded-full" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Compact action cluster */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenPalette && (
            <button
              id="btn-command-palette"
              type="button"
              onClick={onOpenPalette}
              className="flex items-center gap-1.5 px-2.5 min-h-[36px] sm:min-h-[34px] rounded-md border border-slate-700/80 hover:border-slate-600 bg-slate-900/60 text-slate-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Open Command Palette (Ctrl/Cmd + K)"
              aria-label="Open Command Palette"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline font-mono text-[11px] text-slate-400">⌘K</span>
            </button>
          )}

          {onToggleSplitView && (
            <button
              id="btn-split-view"
              type="button"
              onClick={onToggleSplitView}
              className={`hidden md:flex items-center justify-center p-1.5 min-h-[34px] min-w-[34px] rounded-md border transition-colors shrink-0 cursor-pointer ${
                splitView
                  ? 'bg-sky-500/15 border-sky-500/40 text-sky-400'
                  : 'border-slate-700/80 hover:border-slate-600 bg-slate-900/60 text-slate-400 hover:text-slate-200'
              }`}
              title={splitView ? 'Close Split Workspace' : 'Split Terminal & Network side by side'}
              aria-label="Toggle split workspace"
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>
          )}

          <PWAInstallButton />

          <button
            id="btn-privacy-settings"
            type="button"
            onClick={onOpenPrivacyModal}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[36px] sm:min-h-[34px] rounded-md border border-slate-700/80 hover:border-slate-600 bg-slate-900/60 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Privacy, keys, and routing preferences"
            aria-label="Privacy settings"
          >
            <Shield className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Privacy</span>
          </button>

          {user ? (
            <div className="flex items-center gap-1.5 pl-1.5 sm:pl-2 border-l border-slate-800">
              <span className="hidden lg:inline text-xs font-medium text-slate-300 max-w-[110px] truncate">
                {user.displayName || 'Account'}
              </span>
              <button
                type="button"
                onClick={signOut}
                className="p-2 sm:p-1.5 min-h-[36px] min-w-[36px] sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800/70 transition-colors cursor-pointer"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              id="btn-google-signin"
              type="button"
              onClick={signInWithGoogle}
              title={authError || 'Sign in with Google to sync saved routes, tunnels, and chats'}
              className="flex items-center gap-1.5 px-3 min-h-[36px] sm:min-h-[34px] rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </div>

      {/* Unified Address & Quick-Jump Bar */}
      <div className="px-3 sm:px-6 py-2 bg-[#0B0F17] border-t border-slate-800/60 flex items-center gap-2 sm:gap-3">
        <form onSubmit={handleSubmit} className="flex-1 flex items-center gap-2 min-w-0">
          <div className="flex-1 flex items-center bg-[#111827] border border-slate-800 focus-within:border-sky-500/80 rounded-lg px-3 h-10 sm:h-9 transition-colors min-w-0">
            <Compass className="w-4 h-4 text-slate-500 mr-2 shrink-0" />
            <input
              id="address-bar-input"
              type="url"
              inputMode="url"
              enterKeyHint="go"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="URL, nostr:npub1..., or bitchat:#room"
              className="w-full bg-transparent text-base sm:text-xs font-mono text-slate-100 placeholder-slate-500 focus:outline-none min-w-0"
            />
            <span className={`ml-2 text-xs font-medium shrink-0 ${schemeColor}`}>
              {schemeLabel}
            </span>
          </div>

          <button
            id="btn-navigate-go"
            type="submit"
            className="h-10 sm:h-9 px-3.5 sm:px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="hidden sm:inline">Open</span>
            <ArrowRight className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </button>
        </form>

        <div className="hidden lg:flex items-center gap-4 text-xs text-slate-400 shrink-0 pl-2">
          <button
            type="button"
            onClick={() => {
              onNavigate('https://scion-architecture.net/overview.html');
              setActiveTab('terminal');
            }}
            className="hover:text-sky-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            SCION Overview
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('nostr:npub1meshbrowser777x');
              setActiveTab('terminal');
            }}
            className="hover:text-violet-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Nostr Profile
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('bitchat:#mesh-berlin');
              setActiveTab('terminal');
            }}
            className="hover:text-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            BitChat Room
          </button>
        </div>
      </div>
    </header>
  );
};

interface MobileBottomNavProps {
  activeTab: MeshTab;
  setActiveTab: (tab: MeshTab) => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ activeTab, setActiveTab }) => (
  <nav
    aria-label="Primary mobile navigation"
    className="md:hidden shrink-0 bg-[#0E1420] border-t border-slate-800/80 safe-pb z-30"
  >
    <div className="grid grid-cols-6 h-14">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        return (
          <button
            key={item.id}
            id={`mobile-tab-${item.id}`}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
              isActive ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {isActive && (
              <span className="absolute top-0 left-3 right-3 h-[2px] bg-sky-400 rounded-b-full" />
            )}
            <Icon className="w-4 h-4 shrink-0" />
            <span className="truncate max-w-full px-0.5">{item.label}</span>
          </button>
        );
      })}
    </div>
  </nav>
);
