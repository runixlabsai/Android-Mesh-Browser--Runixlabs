import React, { useState, useEffect, useCallback } from 'react';
import {
  Lock,
  Unlock,
  KeyRound,
  Send,
  CheckCircle2,
  AlertCircle,
  Inbox,
  Radio,
  ShieldCheck,
  Fingerprint,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { BrowserSessionState } from '../types/meshbrowser';
import { nostrService } from '../services/nostr';
import {
  connectNip07Identity,
  generateRealEphemeralKeypair,
  hasNip07Extension,
  pubkeyHexToNpub,
  type SignedNostrEvent,
} from '../utils/nostrCrypto';
import {
  clearSealedVault,
  isPasskeySupported,
  loadSealedVaultEnvelope,
  registerVaultPasskey,
  sealSecretToVault,
  unsealSecretFromVault,
  type SealedVaultEnvelope,
} from '../utils/keyVault';
import {
  enqueueOfflineAction,
  listEncryptedDmRecords,
  saveEncryptedDmRecord,
  type EncryptedDmRecord,
} from '../utils/offlineStore';
import { useWebRTCMesh } from '../hooks/useWebRTCMesh';

interface NostrCryptoPanelProps {
  session: BrowserSessionState;
  onUpdateSession: (updater: (prev: BrowserSessionState) => BrowserSessionState) => void;
}

interface InboxMessage {
  id: string;
  senderNpub: string;
  wrapPubkey: string;
  content: string;
  createdAt: number;
  verified: boolean;
}

export const NostrCryptoPanel: React.FC<NostrCryptoPanelProps> = ({
  session,
  onUpdateSession,
}) => {
  const [recipientNpub, setRecipientNpub] = useState(session.userKeyPair.npub);
  const [dmPlaintext, setDmPlaintext] = useState('');
  const [cipherInput, setCipherInput] = useState('');
  const [decryptedOutput, setDecryptedOutput] = useState<string | null>(null);
  const [cryptoError, setCryptoError] = useState<string | null>(null);
  const [publishStatus, setPublishStatus] = useState<string | null>(null);
  const [dmHistory, setDmHistory] = useState<EncryptedDmRecord[]>([]);
  const [inboxMessages, setInboxMessages] = useState<InboxMessage[]>([]);
  const [isPublishing, setIsPublishing] = useState(false);

  // Encrypted WebCrypto Vault state
  const [vaultEnvelope, setVaultEnvelope] = useState<SealedVaultEnvelope | null>(() => loadSealedVaultEnvelope());
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultStatus, setVaultStatus] = useState<string | null>(null);
  const [vaultLocked, setVaultLocked] = useState(false);
  const [passkeyStatus, setPasskeyStatus] = useState<string | null>(null);

  // Live WebRTC P2P Mesh
  const peerId = (session.userKeyPair.npub || 'mesh-peer').slice(0, 18);
  const rtc = useWebRTCMesh(peerId, 'mesh-global');
  const [rtcInput, setRtcInput] = useState('');

  const loadInbox = useCallback(async () => {
    try {
      const pubHex = nostrService.getActivePubkeyHex();
      const qs = pubHex ? `?kind=1059&p=${encodeURIComponent(pubHex)}&limit=25` : '?kind=1059&limit=25';
      const res = await fetch(`/api/nostr/inbox${qs}`);
      if (!res.ok) return;
      const data = await res.json();
      const rawEvents: SignedNostrEvent[] = Array.isArray(data.events) ? data.events : [];
      const unwrapped: InboxMessage[] = [];
      for (const ev of rawEvents) {
        try {
          const dec = nostrService.unwrapGiftWrap(ev);
          unwrapped.push({
            id: ev.id,
            senderNpub: pubkeyHexToNpub(dec.senderPubkey),
            wrapPubkey: dec.wrapPubkey,
            content: dec.rumor.content,
            createdAt: dec.rumor.created_at,
            verified: dec.verified,
          });
        } catch {
          // Skip events not addressed to this key or failing signature verification
        }
      }
      setInboxMessages(unwrapped);
    } catch {}
  }, []);

  useEffect(() => {
    listEncryptedDmRecords(10).then(setDmHistory).catch(() => {});
    loadInbox();
    const sse = new EventSource('/api/events');
    sse.onmessage = (e) => {
      try {
        const parsed = JSON.parse(e.data);
        if (parsed?.type === 'relay_message' && parsed.data?.kind === 1059) {
          loadInbox();
        }
      } catch {}
    };
    return () => sse.close();
  }, [loadInbox]);

  const handleGenerateKeypair = () => {
    setCryptoError(null);
    const kp = generateRealEphemeralKeypair();
    nostrService.setActivePrivateKey(kp.privkeyHex);
    setVaultLocked(false);
    onUpdateSession((prev) => ({
      ...prev,
      userKeyPair: { npub: kp.npub, nsec: kp.nsec, isEphemeral: true },
    }));
    setRecipientNpub(kp.npub);
    setPublishStatus('Generated new BIP-340 identity in memory.');
  };

  const handleConnectNip07 = async () => {
    setCryptoError(null);
    if (!hasNip07Extension()) {
      setCryptoError('No browser Nostr extension (window.nostr) detected.');
      return;
    }
    try {
      const id = await connectNip07Identity();
      if (id) {
        onUpdateSession((prev) => ({
          ...prev,
          userKeyPair: { npub: id.npub, nsec: 'managed-by-nip07', isEphemeral: false },
        }));
        setPublishStatus(`Connected extension identity ${id.npub.slice(0, 14)}…`);
      }
    } catch (err: any) {
      setCryptoError(err?.message || 'Failed to connect NIP-07 extension.');
    }
  };

  const handleSealVault = async () => {
    setVaultStatus(null);
    setCryptoError(null);
    const activePriv = nostrService.getActivePrivkeyHex();
    if (!activePriv) {
      setCryptoError('No active private key in memory to seal.');
      return;
    }
    try {
      const env = await sealSecretToVault(activePriv, vaultPassphrase, session.userKeyPair.npub.slice(0, 14));
      setVaultEnvelope(env);
      setVaultPassphrase('');
      setVaultStatus('Private key sealed with AES-GCM-256 (PBKDF2 120k iterations).');
    } catch (err: any) {
      setCryptoError(err?.message || 'Failed to seal key vault.');
    }
  };

  const handleLockVault = () => {
    nostrService.clearActivePrivateKey();
    setVaultLocked(true);
    setVaultStatus('Vault locked — private key cleared from active memory.');
    onUpdateSession((prev) => ({
      ...prev,
      userKeyPair: { ...prev.userKeyPair, nsec: 'locked-in-vault' },
    }));
  };

  const handleUnlockVault = async () => {
    setVaultStatus(null);
    setCryptoError(null);
    if (!vaultEnvelope) return;
    try {
      const privHex = await unsealSecretFromVault(vaultEnvelope, vaultPassphrase);
      const restored = nostrService.setActivePrivateKey(privHex);
      if (!restored) throw new Error('Vault secret is not a valid secp256k1 key.');
      setVaultLocked(false);
      setVaultPassphrase('');
      onUpdateSession((prev) => ({
        ...prev,
        userKeyPair: { npub: restored.npub, nsec: restored.nsec, isEphemeral: false },
      }));
      setVaultStatus('Vault unlocked and BIP-340 identity restored.');
      loadInbox();
    } catch (err: any) {
      setCryptoError(err?.message || 'Could not unlock vault.');
    }
  };

  const handleClearVault = () => {
    clearSealedVault();
    setVaultEnvelope(null);
    setVaultStatus('Sealed vault removed from local storage.');
  };

  const handleRegisterPasskey = async () => {
    setPasskeyStatus(null);
    try {
      const res = await registerVaultPasskey(session.userKeyPair.npub.slice(0, 16));
      setPasskeyStatus(`Passkey enrolled (${res.credentialIdB64.slice(0, 12)}…)`);
    } catch (err: any) {
      setPasskeyStatus(err?.message || 'Passkey enrollment cancelled.');
    }
  };

  const handleSendNip17GiftWrap = async () => {
    setCryptoError(null);
    setPublishStatus(null);
    if (!dmPlaintext.trim()) {
      setCryptoError('Enter a message to seal and send.');
      return;
    }
    setIsPublishing(true);
    try {
      const giftWrap = nostrService.createGiftWrap(dmPlaintext.trim(), recipientNpub.trim());
      setCipherInput(giftWrap.content);
      await saveEncryptedDmRecord({
        id: giftWrap.id,
        peerPubkey: recipientNpub.trim(),
        ciphertext: giftWrap.content,
        direction: 'outbound',
        createdAt: Date.now(),
      });
      setDmHistory(await listEncryptedDmRecords(10));

      if (!navigator.onLine) {
        await enqueueOfflineAction({
          idempotencyKey: `nip17_${giftWrap.id}`,
          endpoint: '/api/nostr/publish',
          method: 'POST',
          payload: { event: giftWrap },
          label: `NIP-17 DM to ${recipientNpub.trim().slice(0, 12)}…`,
        });
        setPublishStatus('Offline: queued gift-wrapped Kind 1059 DM for automatic sync.');
        setDmPlaintext('');
        return;
      }

      const res = await fetch('/api/nostr/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: giftWrap }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Relay rejected gift wrap');
      setPublishStatus(
        `Sent NIP-17 gift wrap (${giftWrap.id.slice(0, 10)}…) · accepted by ${data.acceptedBy?.length ?? 0} external relays & live inbox.`
      );
      setDmPlaintext('');
      loadInbox();
    } catch (err: any) {
      setCryptoError(err?.message || 'Failed to seal/send NIP-17 DM.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleEncryptLegacyNip44 = async () => {
    setCryptoError(null);
    try {
      const ct = nostrService.encryptDm(dmPlaintext.trim() || 'Hello Android-Mesh-Browser--Runixlabs', recipientNpub.trim());
      setCipherInput(ct);
      setPublishStatus('Encrypted with NIP-44 v2 (ECDH + HKDF + ChaCha20 + HMAC).');
    } catch (err: any) {
      setCryptoError(err?.message || 'NIP-44 encryption failed.');
    }
  };

  const handleDecryptNip44 = () => {
    setCryptoError(null);
    setDecryptedOutput(null);
    try {
      const plain = nostrService.decryptDm(cipherInput.trim(), recipientNpub.trim());
      setDecryptedOutput(plain);
    } catch (err: any) {
      setCryptoError(err?.message || 'Could not decrypt NIP-44 ciphertext.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Identity & Key Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">BIP-340 Identity</h2>
              <p className="text-xs text-slate-400 mt-1">
                Pure client-side secp256k1 signing with optional NIP-07 browser extension connect.
              </p>
            </div>
            <KeyRound className="w-4 h-4 text-sky-400 shrink-0 mt-1" />
          </div>

          <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3 space-y-1 text-xs">
            <div className="text-slate-500">Active public key</div>
            <div className="font-mono text-sky-300 break-all">{session.userKeyPair.npub}</div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleGenerateKeypair}
              className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              Generate identity
            </button>
            <button
              onClick={handleConnectNip07}
              className="px-3 py-2 rounded-lg bg-[#0B0F17] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
            >
              Connect NIP-07
            </button>
            {isPasskeySupported() && (
              <button
                onClick={handleRegisterPasskey}
                className="px-3 py-2 rounded-lg bg-[#0B0F17] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Fingerprint className="w-3.5 h-3.5 text-emerald-400" />
                <span>Enroll passkey</span>
              </button>
            )}
          </div>
          {passkeyStatus && <div className="text-xs text-emerald-400">{passkeyStatus}</div>}
        </div>

        {/* AES-GCM Sealed Key Vault */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Encrypted Key Vault</h2>
              <p className="text-xs text-slate-400 mt-1">
                Seals your active key with WebCrypto AES-GCM-256 (PBKDF2 120,000 rounds).
              </p>
            </div>
            <ShieldCheck className={`w-4 h-4 shrink-0 mt-1 ${vaultLocked ? 'text-amber-400' : 'text-emerald-400'}`} />
          </div>

          <div className="flex gap-2">
            <input
              type="password"
              value={vaultPassphrase}
              onChange={(e) => setVaultPassphrase(e.target.value)}
              placeholder={vaultEnvelope && vaultLocked ? 'Enter passphrase to unlock…' : 'Set vault passphrase (min 6 chars)…'}
              className="flex-1 bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none"
            />
            {vaultEnvelope && vaultLocked ? (
              <button
                onClick={handleUnlockVault}
                className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Unlock</span>
              </button>
            ) : (
              <button
                onClick={handleSealVault}
                className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Seal</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex gap-2">
              {vaultEnvelope && !vaultLocked && (
                <button
                  onClick={handleLockVault}
                  className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 font-medium cursor-pointer"
                >
                  Lock &amp; clear memory
                </button>
              )}
              {vaultEnvelope && (
                <button
                  onClick={handleClearVault}
                  className="px-2.5 py-1 rounded-md bg-[#0B0F17] border border-slate-700 text-slate-400 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete vault</span>
                </button>
              )}
            </div>
            <span className="text-slate-500">
              {vaultEnvelope ? (vaultLocked ? 'Locked' : 'Sealed in storage') : 'In-memory only'}
            </span>
          </div>
          {vaultStatus && <div className="text-xs text-emerald-400">{vaultStatus}</div>}
        </div>
      </div>

      {/* NIP-17 Gift-Wrapped Private DM Composer & Live Inbox */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">NIP-17 Gift-Wrapped DMs</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Hides sender identity and timestamp inside a Kind 1059 ephemeral wrap over NIP-44 v2.
              </p>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Recipient npub or hex pubkey</label>
              <input
                type="text"
                value={recipientNpub}
                onChange={(e) => setRecipientNpub(e.target.value)}
                className="w-full bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 font-mono text-slate-100 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Message</label>
              <textarea
                rows={3}
                value={dmPlaintext}
                onChange={(e) => setDmPlaintext(e.target.value)}
                placeholder="Write a private message (encrypted before leaving your browser)…"
                className="w-full bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-slate-100 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleSendNip17GiftWrap}
                disabled={isPublishing}
                className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send gift-wrapped DM</span>
              </button>
              <button
                onClick={handleEncryptLegacyNip44}
                className="px-3 py-2 rounded-lg bg-[#0B0F17] hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium cursor-pointer"
              >
                NIP-44 encrypt only
              </button>
              <button
                onClick={handleDecryptNip44}
                className="px-3 py-2 rounded-lg bg-[#0B0F17] hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium cursor-pointer"
              >
                Decrypt box below
              </button>
            </div>
            <textarea
              rows={2}
              value={cipherInput}
              onChange={(e) => setCipherInput(e.target.value)}
              placeholder="NIP-44 v2 ciphertext payload…"
              className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-300 focus:outline-none"
            />
            {decryptedOutput !== null && (
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                Decrypted: {decryptedOutput}
              </div>
            )}
          </div>
        </div>

        {/* Live Unwrapped Inbox */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Inbox className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">Private DM Inbox</h3>
            </div>
            <button
              onClick={loadInbox}
              className="px-2.5 py-1 rounded-md bg-[#0B0F17] border border-slate-700 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
          </div>

          <div className="flex-1 min-h-[160px] max-h-64 overflow-y-auto space-y-2">
            {inboxMessages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center p-6 rounded-lg border border-dashed border-slate-800 text-xs text-slate-500">
                No verified Kind 1059 messages for this identity yet. Send one to your own npub to verify end-to-end unwrapping.
              </div>
            ) : (
              inboxMessages.map((msg) => (
                <div key={msg.id} className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sky-300 truncate">{msg.senderNpub.slice(0, 20)}…</span>
                    <span className="text-emerald-400 flex items-center gap-1 shrink-0 text-[11px]">
                      <CheckCircle2 className="w-3 h-3" />
                      Verified
                    </span>
                  </div>
                  <div className="text-slate-100 text-sm">{msg.content}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    Wrap: {msg.wrapPubkey.slice(0, 12)}… · {new Date(msg.createdAt * 1000).toLocaleTimeString()}
                  </div>
                </div>
              ))
            )}
          </div>

          {dmHistory.length > 0 && (
            <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-500">
              {dmHistory.length} encrypted outbound draft{dmHistory.length === 1 ? '' : 's'} cached locally in IndexedDB.
            </div>
          )}
        </div>
      </div>

      {/* Live WebRTC Peer-to-Peer DataChannel Mesh */}
      <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Radio className={`w-4 h-4 ${rtc.status === 'connected' ? 'text-emerald-400' : rtc.status === 'listening' ? 'text-sky-400' : 'text-slate-500'}`} />
              <h3 className="text-sm font-semibold text-slate-100">Live WebRTC Peer Mesh</h3>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Open Android-Mesh-Browser--Runixlabs in two tabs or devices to establish direct browser-to-browser DataChannels via the signaling relay.
            </p>
          </div>
          <button
            onClick={rtc.status === 'idle' ? rtc.connect : rtc.disconnect}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium border cursor-pointer shrink-0 ${
              rtc.status === 'idle'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#0B0F17] border-slate-700 text-slate-200'
            }`}
          >
            {rtc.status === 'idle' ? 'Join peer mesh' : `Leave (${rtc.peers.filter((p) => p.state === 'connected').length} direct)`}
          </button>
        </div>

        {rtc.status !== 'idle' && (
          <div className="space-y-3">
            <div className="max-h-40 overflow-y-auto bg-[#0B0F17] border border-slate-800 rounded-lg p-3 space-y-1.5 text-xs">
              {rtc.messages.length === 0 ? (
                <div className="text-slate-500">Listening on room mesh-global as <span className="font-mono text-slate-300">{peerId}</span>…</div>
              ) : (
                rtc.messages.map((m) => (
                  <div key={m.id} className="flex items-baseline gap-2">
                    <span className="font-mono text-sky-400 shrink-0">{m.fromPeerId.slice(0, 12)}:</span>
                    <span className="text-slate-100 flex-1">{m.text}</span>
                    <span className="text-[10px] font-mono text-slate-500">{m.transport}</span>
                  </div>
                ))
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!rtcInput.trim()) return;
                rtc.sendMessage(rtcInput);
                setRtcInput('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={rtcInput}
                onChange={(e) => setRtcInput(e.target.value)}
                placeholder="Send a live message across connected WebRTC peers…"
                className="flex-1 bg-[#0B0F17] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                Send
              </button>
            </form>
          </div>
        )}
        {rtc.error && <div className="text-xs text-amber-400">{rtc.error}</div>}
      </div>

      {(publishStatus || cryptoError) && (
        <div
          className={`flex items-center gap-2 rounded-xl px-4 py-3 text-xs border ${
            cryptoError
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
          }`}
        >
          {cryptoError ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{cryptoError || publishStatus}</span>
        </div>
      )}
    </div>
  );
};
