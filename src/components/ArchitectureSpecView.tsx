import React, { useState } from 'react';
import { Copy, Check, ChevronRight } from 'lucide-react';

interface PackageSpec {
  pkgName: string;
  role: string;
  description: string;
  upstreamRef: string;
  goFiles: string[];
  interfaces: string;
}

const PACKAGE_SPECS: PackageSpec[] = [
  {
    pkgName: 'cmd/meshbrowser',
    role: 'Terminal Entry Point & REPL',
    description: 'Drives the asynchronous terminal event loop, intercepts keyboard signals, and requests routing plans before rendering.',
    upstreamRef: 'Standard Go CLI / golang.org/x/term',
    goFiles: ['main.go', 'repl.go', 'prompt.go'],
    interfaces: `package main

type NavigationLoop interface {
    Run(ctx context.Context) error
    Dispatch(rawLine string) (*browser.RenderResult, error)
}`,
  },
  {
    pkgName: 'meshbrowser/browser',
    role: 'Session State & Sanitizer',
    description: 'Maintains tabless history, bookmarks, MIME sniffing, and converts HTML/Markdown payloads into readable terminal text.',
    upstreamRef: 'Readability & MIME parsers',
    goFiles: ['session.go', 'history.go', 'bookmarks.go', 'sanitizer.go'],
    interfaces: `package browser

type Session struct {
    CurrentURI   string
    History      []HistoryEntry
    Bookmarks    []Bookmark
    PrivacyMode  PrivacyLevel
}`,
  },
  {
    pkgName: 'meshbrowser/agent',
    role: 'Multi-Agent Coordinator',
    description: 'Deterministic coordinator evaluating capability bids from Web, SCION, Nostr, BitChat, GeoRelays, and Render specialists.',
    upstreamRef: 'Deterministic capability scoring',
    goFiles: ['coordinator.go', 'agent.go', 'bid.go', 'plan.go'],
    interfaces: `package agent

type Specialist interface {
    Name() string
    Capabilities() []string
    EvaluateBid(ctx context.Context, uri *url.URL) (*Bid, error)
}`,
  },
  {
    pkgName: 'meshbrowser/netstack',
    role: 'HTTP(S), Psiphon & SCION Egress',
    description: 'Standard transport dialer with connection pooling, SSRF safeguards, Psiphon SOCKS5 integration, and SCION path headers.',
    upstreamRef: 'net/http + Psiphon tunnel core',
    goFiles: ['dialer.go', 'psiphon.go', 'pool.go', 'policy.go'],
    interfaces: `package netstack

type Dialer interface {
    DialContext(ctx context.Context, network, addr string) (net.Conn, error)
    SetPsiphonTunnel(active bool)
    AttachScionPath(path *scion.PathDescriptor)
}`,
  },
  {
    pkgName: 'meshbrowser/nostr',
    role: 'NIP-01/19/44 & Relay Pool',
    description: 'Decodes NIP-19 entities, verifies BIP-340 Schnorr signatures, encrypts NIP-44 v2 DMs, and queries geo-biased relays.',
    upstreamRef: 'go-nostr / BIP-340 / NIP-44',
    goFiles: ['nip19.go', 'nip44.go', 'pool.go', 'event.go'],
    interfaces: `package nostr

type Resolver interface {
    ResolveURI(ctx context.Context, uri string) (*EventEnvelope, error)
    QueryPool(ctx context.Context, filter Filter, relays []string) (<-chan *Event, error)
    PublishKind20000(ctx context.Context, evt *Event) error
}`,
  },
  {
    pkgName: 'meshbrowser/bitchat',
    role: 'Dual-Transport Mesh & Fallback',
    description: 'Handles IRC-style slash commands, BLE/Wi-Fi Direct discovery, replay-guarded UDP AEAD frames, and Kind 20000 fallback.',
    upstreamRef: 'BitChat dual-transport spec',
    goFiles: ['commands.go', 'mesh_adapter.go', 'ladder.go', 'replay.go'],
    interfaces: `package bitchat

type TransportLadder interface {
    Send(ctx context.Context, msg *ChatMessage) (*DeliveryReceipt, error)
    ScanLocalPeers(ctx context.Context) ([]Peer, error)
    SetMeshOptIn(enabled bool)
}`,
  },
  {
    pkgName: 'meshbrowser/georelays',
    role: 'Relay Discovery & Geo Privacy',
    description: 'Ranks public Nostr relays by proximity, health pings, and Kind 20000 support with coarse binning or manual pinning.',
    upstreamRef: 'GeoRelays pipeline',
    goFiles: ['loader.go', 'scorer.go', 'privacy.go', 'health.go'],
    interfaces: `package georelays

type DiscoveryPool interface {
    LoadRelayDataset(r io.Reader) error
    GetBiasedRelays(privacy PrivacyLevel, requireKind20000 bool) ([]Relay, error)
    PinRelay(relayID string, pinned bool)
}`,
  },
  {
    pkgName: 'meshbrowser/scion',
    role: 'SCION Path-Aware Specialist',
    description: 'Scores cryptographically authenticated ISD-AS path segments with EWMA RTT tracking and circuit breakers.',
    upstreamRef: 'scionproto/scion',
    goFiles: ['sciond_adapter.go', 'path_eval.go', 'topology.go'],
    interfaces: `package scion

type PathSpecialist interface {
    QueryPaths(ctx context.Context, dstISDAS string) ([]PathSegment, error)
    ScoreMultipath(paths []PathSegment) (*PathDescriptor, error)
    ValidateHopFields(p *PathSegment) bool
}`,
  },
];

export const ArchitectureSpecView: React.FC = () => {
  const [selectedPkg, setSelectedPkg] = useState<PackageSpec>(PACKAGE_SPECS[2]);
  const [copied, setCopied] = useState(false);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(selectedPkg.interfaces);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0B0F17] text-slate-200 p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="border-b border-slate-800/80 pb-5">
          <h2 className="text-xl font-semibold text-slate-50 tracking-tight">Package Architecture</h2>
          <p className="text-sm text-slate-400 mt-1 max-w-3xl">
            Eight decoupled package boundaries separating protocol semantics from routing specialists under a deterministic coordinator.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-1">
            {PACKAGE_SPECS.map((pkg) => {
              const active = selectedPkg.pkgName === pkg.pkgName;
              return (
                <button
                  key={pkg.pkgName}
                  type="button"
                  onClick={() => setSelectedPkg(pkg)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    active
                      ? 'bg-sky-500/12 border-sky-500/40 text-slate-50'
                      : 'bg-transparent border-transparent hover:bg-[#111827] text-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-medium truncate">{pkg.pkgName}</div>
                    <div className="text-xs text-slate-400 truncate mt-0.5">{pkg.role}</div>
                  </div>
                  <ChevronRight className={`w-4 h-4 shrink-0 ${active ? 'text-sky-400' : 'text-slate-600'}`} />
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 p-6 rounded-xl bg-[#111827] border border-slate-800 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
              <div>
                <h3 className="text-base font-mono font-semibold text-slate-50">{selectedPkg.pkgName}</h3>
                <p className="text-sm text-sky-400 mt-0.5">{selectedPkg.role}</p>
              </div>
              <div className="text-xs text-slate-400">Ref: {selectedPkg.upstreamRef}</div>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">{selectedPkg.description}</p>

            <div className="text-xs text-slate-400 flex items-center flex-wrap gap-2">
              <span>Files:</span>
              <span className="font-mono text-slate-200">{selectedPkg.goFiles.join(' · ')}</span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Interface contract</span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <pre className="p-4 rounded-lg bg-[#0B0F17] text-xs font-mono text-slate-200 overflow-x-auto border border-slate-800 leading-relaxed">
                <code>{selectedPkg.interfaces}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
