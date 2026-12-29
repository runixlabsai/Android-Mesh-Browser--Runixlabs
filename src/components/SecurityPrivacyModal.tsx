import React, { useState } from 'react';
import {
  X,
  ShieldCheck,
  Key,
  Radio,
  Globe2,
  Lock,
  RefreshCw,
  Cloud,
  Plug,
} from 'lucide-react';
import { BrowserSessionState } from '../types/meshbrowser';
import { nostrService } from '../services/nostr';
import { connectNip07Identity, hasNip07Extension } from '../utils/nostrCrypto';
import { useAuth } from '../contexts/AuthContext';

interface SecurityPrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  session: BrowserSessionState;
  onUpdateSession: (updater: (prev: BrowserSessionState) => BrowserSessionState) => void;
}

export const SecurityPrivacyModal: React.FC<SecurityPrivacyModalProps> = ({
  isOpen,
  onClose,
  session,
  onUpdateSession,
}) => {
  const { user, savePreferences } = useAuth();
  const [keyFeedback, setKeyFeedback] = useState<string | null>(null);
  const nip07Available = hasNip07Extension();

  if (!isOpen) return null;

  const updateAndSync = (
    updater: (prev: BrowserSessionState) => BrowserSessionState,
    syncPatch?: Record<string, any>
  ) => {
    onUpdateSession(updater);
    if (user && syncPatch) {
      savePreferences(syncPatch).catch(() => {});
    }
  };

  const handleGenerateEphemeral = () => {
    const fresh = nostrService.generateEphemeralIdentity();
    onUpdateSession((prev) => ({
      ...prev,
      userKeyPair: {
        npub: fresh.npub,
        nsec: fresh.nsec,
        isEphemeral: true,
      },
    }));
    setKeyFeedback('Generated new secp256k1 BIP-340 keypair in memory.');
    setTimeout(() => setKeyFeedback(null), 3500);
  };

  const handleConnectNip07 = async () => {
    try {
      const ext = await connectNip07Identity();
      if (!ext) {
        setKeyFeedback('No NIP-07 extension detected in this browser.');
        return;
      }
      onUpdateSession((prev) => ({
        ...prev,
        userKeyPair: {
          npub: ext.npub,
          nsec: 'managed-by-nip07-extension',
          isEphemeral: false,
        },
      }));
      setKeyFeedback('Connected identity from browser NIP-07 signer.');
    } catch (err: any) {
      setKeyFeedback(err?.message || 'Unable to connect browser signer.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
      <div className="bg-[#0E1420] border border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-5 text-slate-200 max-h-[90vh] overflow-y-auto shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-sky-400 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-50">Privacy &amp; Security</h3>
              <p className="text-xs text-slate-400">
                Manage signing keys, location privacy, local radio access, and tunnel egress.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 1. Identity & BIP-340 Keys */}
        <div className="space-y-3 bg-[#111827] p-4 rounded-lg border border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <Key className="w-4 h-4 text-emerald-400" />
              <span>Nostr Signing Identity</span>
            </div>
            <span className="text-xs text-slate-400">
              {session.userKeyPair.isEphemeral ? 'Ephemeral (RAM only)' : 'External signer'}
            </span>
          </div>

          <div className="bg-[#0B0F17] p-3 rounded-md border border-slate-800/80 text-xs font-mono text-emerald-300 break-all">
            {session.userKeyPair.npub}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateEphemeral}
              className="px-3.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
              <span>Rotate keypair</span>
            </button>

            <button
              type="button"
              onClick={handleConnectNip07}
              className="px-3.5 py-1.5 rounded-md border border-slate-700 hover:border-slate-600 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plug className="w-3.5 h-3.5 text-sky-400" />
              <span>{nip07Available ? 'Connect NIP-07' : 'Check NIP-07 extension'}</span>
            </button>

            {keyFeedback && <span className="text-xs text-emerald-400">{keyFeedback}</span>}
          </div>
        </div>

        {/* 2. Local Mesh Opt-In */}
        <div className="bg-[#111827] p-4 rounded-lg border border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <Radio className="w-4 h-4 text-amber-400" />
              <span>Local Mesh Discovery</span>
            </div>
            <span className={`text-xs ${session.localMeshOptIn ? 'text-amber-400' : 'text-slate-400'}`}>
              {session.localMeshOptIn ? 'Enabled' : 'Disabled'}
            </span>
          </div>
          <label className="flex items-start gap-3 text-xs text-slate-300 cursor-pointer leading-relaxed">
            <input
              type="checkbox"
              checked={session.localMeshOptIn}
              onChange={(e) =>
                updateAndSync(
                  (prev) => ({ ...prev, localMeshOptIn: e.target.checked }),
                  { localMeshOptIn: e.target.checked }
                )
              }
              className="mt-0.5 rounded w-4 h-4 accent-amber-400"
            />
            <span>Allow BLE and Wi-Fi Direct peer discovery (off by default to avoid broadcasting physical proximity).</span>
          </label>
        </div>

        {/* 3. GeoRelay Privacy */}
        <div className="bg-[#111827] p-4 rounded-lg border border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
            <Globe2 className="w-4 h-4 text-violet-400" />
            <span>Relay Location Privacy</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { id: 'coarse', title: 'Coarse region', desc: '~15 km blurred area' },
              { id: 'pinned_only', title: 'Pinned only', desc: 'Zero location shared' },
              { id: 'disabled', title: 'Exact location', desc: 'Direct proximity ranking' },
            ].map((opt) => {
              const active = session.geoPrivacyMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    updateAndSync(
                      (prev) => ({ ...prev, geoPrivacyMode: opt.id as BrowserSessionState['geoPrivacyMode'] }),
                      { geoPrivacyMode: opt.id }
                    )
                  }
                  className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-500/15 border-sky-500/60 text-slate-50'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-medium">{opt.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Tunnel Egress Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="bg-[#111827] p-4 rounded-lg border border-slate-800 flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={session.psiphonActive}
              onChange={(e) =>
                updateAndSync(
                  (prev) => ({ ...prev, psiphonActive: e.target.checked }),
                  { psiphonActive: e.target.checked }
                )
              }
              className="mt-0.5 rounded w-4 h-4 accent-sky-400"
            />
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-medium text-slate-100">
                <Lock className="w-3.5 h-3.5 text-sky-400" />
                <span>Psiphon tunnel</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Route outbound TCP and WebSocket traffic through Psiphon.
              </p>
            </div>
          </label>

          <label className="bg-[#111827] p-4 rounded-lg border border-slate-800 flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={session.cloudflareActive}
              onChange={(e) =>
                updateAndSync(
                  (prev) => ({ ...prev, cloudflareActive: e.target.checked }),
                  { cloudflareActive: e.target.checked }
                )
              }
              className="mt-0.5 rounded w-4 h-4 accent-emerald-400"
            />
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-medium text-slate-100">
                <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                <span>Cloudflare QUIC</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Prefer Cloudflare Argo QUIC tunnel egress when SCION is bypassed.
              </p>
            </div>
          </label>
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
