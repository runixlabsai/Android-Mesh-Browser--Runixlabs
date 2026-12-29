import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  GenerateContentResponse,
  FunctionDeclaration,
  Type,
} from '@google/genai';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { meshDb } from './db.js';
import { udpMesh } from './udpMesh.js';
import { standaloneScion } from './scionEngine.js';
import {
  generateCloudflaredConfigYaml,
  getCloudflareSystemTelemetry,
  probeCloudflarePops,
} from './cloudflareTunnel.js';

export type GeminiModelTier = 'fast' | 'general' | 'complex' | 'deep_reasoning';
export type GeminiSystemRole = 'architect' | 'security_auditor' | 'termux_ops' | 'general';

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ROLE_INSTRUCTIONS: Record<GeminiSystemRole, string> = {
  architect:
    'You are the Android-Mesh-Browser--Runixlabs Principal Systems Architect. You specialize in terminal-first browsers, SCION path-aware ISD-AS routing, Nostr NIP-19/Kind 20000 relays, BitChat dual-transport ladders (Local Mesh BLE/UDP -> Nostr Kind 20000 -> REST bridge), Cloudflare Tunnels (cloudflared QUIC/HTTP2 ingress & Zero Trust), and modular Go package boundaries. When users ask about live telemetry, paths, relays, messages, or Cloudflare PoPs, invoke the provided diagnostic tools to inspect real runtime state. Be precise, technical, and concise.',
  security_auditor:
    'You are the Android-Mesh-Browser--Runixlabs Security & Privacy Auditor. You evaluate key isolation (ephemeral secp256k1 in RAM), ChaCha20-Poly1305 AEAD frame encryption, GeoRelay coarse binning vs. pinned-only privacy, Cloudflare Access policies, Psiphon circumvention tunnels, and Firestore/SQL Zero-Trust invariants. Use diagnostic tools when checking current encryption, relay pins, or tunnel state.',
  termux_ops:
    'You are the Android-Mesh-Browser--Runixlabs Termux & Edge Ops Engineer targeting ARM64 devices (Snapdragon 8 Gen 2, Samsung DeX). You optimize embedded SQLite WAL + 256MB mmap + FTS5, runit service supervision, termux-wake-lock lifecycle management, UDP subnet broadcasting on port 37428, thermal/battery governors, and bare-metal cloudflared ARM64 daemons. Use diagnostic tools to inspect live hardware & SQLite metrics.',
  general:
    'You are the Android-Mesh-Browser--Runixlabs Assistant embedded inside a terminal-first decentralized browser. Give clear, accurate, concise answers tailored to networking, web intelligence, and Android-Mesh-Browser--Runixlabs workflows. Use diagnostic tools whenever helpful.',
};

export interface ChatTurnInput {
  role: 'user' | 'model';
  content: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ExecutedToolLog {
  name: string;
  summary: string;
}

// Safe read/probe diagnostic tools exposed to Gemini Function Calling
const MESH_DIAGNOSTIC_TOOLS: FunctionDeclaration[] = [
  {
    name: 'getSystemStatus',
    description:
      'Retrieve live Android-Mesh-Browser--Runixlabs server telemetry including SQLite WAL/FTS5 metrics, pending outbox queue count, ChaCha20-Poly1305 UDP mesh packet stats, active peer count, and hardware/battery thermal governor state.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'probeScionPaths',
    description:
      'Probe and score standalone SCION ISD-AS multi-paths, returning live EWMA RTT latency, bandwidth, hop counts, and circuit-breaker state.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'pingGeoRelays',
    description:
      'List and optionally ping GeoRelay Nostr endpoints in SQLite storage to check RTT latency, Kind 20000 compatibility, and pinned status.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind20000Only: {
          type: Type.BOOLEAN,
          description: 'Filter to relays supporting ephemeral Kind 20000 BitChat broadcasts.',
        },
      },
    },
  },
  {
    name: 'searchLocalMessages',
    description:
      'Execute a SQLite FTS5 full-text search across stored BitChat messages and GeoRelays.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Keyword or phrase to search in FTS5 tables.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'getCloudflarePopTelemetry',
    description:
      'Inspect live Cloudflare Tunnel (cloudflared) Anycast PoP EWMA latencies, QUIC/HTTP2 connection counts, and Zero Trust Access status.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'generateCloudflaredYaml',
    description:
      'Generate a complete cloudflared config.yml ingress file for a given hostname and protocol.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        hostname: {
          type: Type.STRING,
          description: 'Public tunnel hostname (e.g. edge.meshbrowser.network)',
        },
        protocol: {
          type: Type.STRING,
          description: 'Transport protocol: quic or http2',
        },
      },
      required: ['hostname'],
    },
  },
];

async function executeDiagnosticTool(name: string, args: Record<string, any> = {}): Promise<{
  output: Record<string, any>;
  summary: string;
}> {
  switch (name) {
    case 'getSystemStatus': {
      const dbMetrics = meshDb.getSystemMetrics();
      const udpTelemetry = udpMesh.getTelemetry();
      const scionTelemetry = standaloneScion.getTelemetry();
      const hardware = meshDb.getHardwareTelemetry();
      return {
        output: {
          sqlite: dbMetrics,
          udpBroadcaster: udpTelemetry,
          scionEngine: scionTelemetry,
          hardware: {
            powerMode: hardware.powerMode,
            batteryPercent: hardware.batteryPercent,
            throttlingActive: hardware.throttlingActive,
            telemetrySource: hardware.telemetrySource,
          },
        },
        summary: `SQLite FTS5=${dbMetrics.fts5Active}, Outbox=${dbMetrics.pendingOutboxCount}, UDP Enc=${udpTelemetry.encryptionActive}, Power=${hardware.powerMode}`,
      };
    }

    case 'probeScionPaths': {
      const probe = standaloneScion.probeBeacons();
      const paths = standaloneScion.getPaths();
      return {
        output: { probe, paths },
        summary: `Probed ${paths.length} SCION paths; active=${probe.bestEwmaRttMs}ms EWMA`,
      };
    }

    case 'pingGeoRelays': {
      let relays = meshDb.getRelays();
      if (args.kind20000Only) {
        relays = relays.filter((r) => r.isKind20000Compatible);
      }
      return {
        output: { count: relays.length, relays },
        summary: `Inspected ${relays.length} GeoRelays (top: ${relays[0]?.name || 'none'} @ ${relays[0]?.rttMs || 0}ms)`,
      };
    }

    case 'searchLocalMessages': {
      const q = String(args.query || '').trim();
      const results = meshDb.searchDatabase(q);
      return {
        output: results,
        summary: `SQLite ${results.engine} query "${q}" -> ${results.totalHits} hit(s)`,
      };
    }

    case 'getCloudflarePopTelemetry': {
      probeCloudflarePops();
      const cf = getCloudflareSystemTelemetry();
      return {
        output: cf,
        summary: `Inspected ${cf.pops.length} Cloudflare PoPs (top: ${cf.pops[0]?.popCode} @ ${cf.pops[0]?.ewmaRttMs}ms)`,
      };
    }

    case 'generateCloudflaredYaml': {
      const yaml = generateCloudflaredConfigYaml({
        tunnelName: 'meshbrowser-dex-edge',
        tunnelUuid: '9b4e18f2-4c21-4d9a-a2f0-meshbrowser01',
        hostname: String(args.hostname || 'edge.meshbrowser.network'),
        serviceTarget: 'http://127.0.0.1:3000',
        protocol: args.protocol === 'http2' ? 'http2' : 'quic',
        accessPolicy: 'ZeroTrust-JWT',
      });
      return {
        output: { configYaml: yaml },
        summary: `Generated cloudflared config.yml for ${args.hostname || 'edge.meshbrowser.network'}`,
      };
    }

    default:
      return {
        output: { error: `Unknown tool: ${name}` },
        summary: `Unknown tool ${name}`,
      };
  }
}

function resolveModelAndThinking(
  tier: GeminiModelTier,
  useSearchGrounding: boolean
): { model: string; thinkingLevel?: ThinkingLevel } {
  if (useSearchGrounding) {
    return {
      model: 'gemini-4-hydrogen',
      thinkingLevel: tier === 'deep_reasoning' ? ThinkingLevel.XHIGH : ThinkingLevel.HIGH,
    };
  }

  switch (tier) {
    case 'fast':
      return { model: 'gemini-3.1-flash-lite' };
    case 'complex':
      return { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.HIGH };
    case 'deep_reasoning':
      return { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.XHIGH };
    case 'general':
    default:
      return { model: 'gemini-4-hydrogen' };
  }
}

function buildToolsConfig(useSearchGrounding: boolean): {
  tools: any[];
  toolConfig?: Record<string, any>;
} {
  if (useSearchGrounding) {
    return {
      tools: [{ googleSearch: {} }, { functionDeclarations: MESH_DIAGNOSTIC_TOOLS }],
      toolConfig: { includeServerSideToolInvocations: true },
    };
  }
  return {
    tools: [{ functionDeclarations: MESH_DIAGNOSTIC_TOOLS }],
  };
}

function extractGroundingSources(response: GenerateContentResponse): GroundingSource[] {
  const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  return groundingChunks
    .filter((chunk: any) => chunk?.web?.uri)
    .slice(0, 10)
    .map((chunk: any) => ({
      title: chunk.web.title || chunk.web.uri,
      uri: chunk.web.uri,
    }));
}

export async function runMultiTurnChat(params: {
  history: ChatTurnInput[];
  message: string;
  modelTier: GeminiModelTier;
  systemRole: GeminiSystemRole;
  useSearchGrounding: boolean;
}): Promise<{
  text: string;
  modelUsed: string;
  groundingSources: GroundingSource[];
  toolsExecuted: ExecutedToolLog[];
}> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }

  const { model, thinkingLevel } = resolveModelAndThinking(
    params.modelTier,
    params.useSearchGrounding
  );

  const systemInstruction = ROLE_INSTRUCTIONS[params.systemRole] || ROLE_INSTRUCTIONS.general;
  const { tools, toolConfig } = buildToolsConfig(params.useSearchGrounding);

  const config: Record<string, any> = {
    systemInstruction,
    tools,
  };
  if (toolConfig) config.toolConfig = toolConfig;
  if (thinkingLevel) config.thinkingConfig = { thinkingLevel };

  const formattedHistory = (params.history || [])
    .filter((h) => h.content && h.content.trim().length > 0)
    .slice(-20)
    .map((h) => ({
      role: h.role,
      parts: [{ text: h.content }],
    }));

  const chat = ai.chats.create({
    model,
    config,
    history: formattedHistory,
  });

  const toolsExecuted: ExecutedToolLog[] = [];
  let response: GenerateContentResponse = await chat.sendMessage({
    message: params.message,
  });

  for (let round = 0; round < 2; round++) {
    const calls = response.functionCalls;
    if (!calls || calls.length === 0) break;

    const responseParts: any[] = [];
    for (const call of calls) {
      const result = await executeDiagnosticTool(call.name || '', (call.args as Record<string, any>) || {});
      toolsExecuted.push({ name: call.name || 'tool', summary: result.summary });
      responseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: result.output,
        },
      });
    }

    response = await chat.sendMessage({ message: responseParts });
  }

  return {
    text: response.text || '',
    modelUsed: model,
    groundingSources: extractGroundingSources(response),
    toolsExecuted,
  };
}

export async function runStreamingChat(
  params: {
    history: ChatTurnInput[];
    message: string;
    modelTier: GeminiModelTier;
    systemRole: GeminiSystemRole;
    useSearchGrounding: boolean;
  },
  callbacks: {
    onToken: (delta: string) => void;
    onTool: (tool: ExecutedToolLog) => void;
  }
): Promise<{
  text: string;
  modelUsed: string;
  groundingSources: GroundingSource[];
  toolsExecuted: ExecutedToolLog[];
}> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }

  const { model, thinkingLevel } = resolveModelAndThinking(
    params.modelTier,
    params.useSearchGrounding
  );

  const systemInstruction = ROLE_INSTRUCTIONS[params.systemRole] || ROLE_INSTRUCTIONS.general;
  const { tools, toolConfig } = buildToolsConfig(params.useSearchGrounding);

  const config: Record<string, any> = {
    systemInstruction,
    tools,
  };
  if (toolConfig) config.toolConfig = toolConfig;
  if (thinkingLevel) config.thinkingConfig = { thinkingLevel };

  const formattedHistory = (params.history || [])
    .filter((h) => h.content && h.content.trim().length > 0)
    .slice(-20)
    .map((h) => ({
      role: h.role,
      parts: [{ text: h.content }],
    }));

  const chat = ai.chats.create({
    model,
    config,
    history: formattedHistory,
  });

  let fullText = '';
  const allSources = new Map<string, GroundingSource>();
  const toolsExecuted: ExecutedToolLog[] = [];

  const streamRound = async (msgInput: any): Promise<any[]> => {
    const pendingCalls: any[] = [];
    const stream = await chat.sendMessageStream({ message: msgInput });
    for await (const chunk of stream) {
      const c = chunk as GenerateContentResponse;
      if (c.text) {
        fullText += c.text;
        callbacks.onToken(c.text);
      }
      if (c.functionCalls && c.functionCalls.length > 0) {
        pendingCalls.push(...c.functionCalls);
      }
      for (const src of extractGroundingSources(c)) {
        allSources.set(src.uri, src);
      }
    }
    return pendingCalls;
  };

  let pendingCalls = await streamRound(params.message);

  for (let round = 0; round < 2 && pendingCalls.length > 0; round++) {
    const responseParts: any[] = [];
    for (const call of pendingCalls) {
      const result = await executeDiagnosticTool(call.name || '', (call.args as Record<string, any>) || {});
      const logEntry = { name: call.name || 'tool', summary: result.summary };
      toolsExecuted.push(logEntry);
      callbacks.onTool(logEntry);
      responseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: result.output,
        },
      });
    }
    pendingCalls = await streamRound(responseParts);
  }

  return {
    text: fullText,
    modelUsed: model,
    groundingSources: Array.from(allSources.values()).slice(0, 10),
    toolsExecuted,
  };
}

export async function runSearchGroundedQuery(query: string): Promise<{
  text: string;
  modelUsed: string;
  groundingSources: GroundingSource[];
}> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: query,
    config: {
      systemInstruction:
        'You are the Android-Mesh-Browser--Runixlabs Live Web Grounding Specialist. Answer using up-to-date Google Search results and summarize cleanly for terminal reading.',
      tools: [{ googleSearch: {} }],
    },
  });

  return {
    text: response.text || '',
    modelUsed: 'gemini-4-hydrogen',
    groundingSources: extractGroundingSources(response),
  };
}

export function attachLiveVoiceWebSocket(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/live' });

  wss.on('connection', async (clientWs: WebSocket) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        })
      );
      clientWs.close();
      return;
    }

    let liveSession: any = null;

    try {
      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction:
            'You are Android-Mesh-Browser--Runixlabs Voice Co-Pilot. Speak concisely and clearly about SCION path-aware routing, Nostr relays, BitChat mesh transport, Cloudflare Tunnels, and Termux edge operations.',
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ status: 'connected' }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;

            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ inputTranscript: content.inputTranscription.text })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ outputTranscript: content.outputTranscription.text })
              );
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err: any) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  error: err?.message || 'Live API session error',
                })
              );
            }
          },
          onclose: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ status: 'closed' }));
            }
          },
        },
      });
    } catch (err: any) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            error: err?.message || 'Failed to connect to Gemini Live API.',
          })
        );
      }
      clientWs.close();
      return;
    }

    clientWs.on('message', (data) => {
      if (!liveSession) return;
      try {
        const parsed = JSON.parse(data.toString());
        if (parsed.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (parsed.text) {
          liveSession.sendRealtimeInput({
            text: String(parsed.text),
          });
        }
      } catch {
        // Ignore malformed client frame
      }
    });

    clientWs.on('close', () => {
      try {
        liveSession?.close();
      } catch {}
      liveSession = null;
    });
  });
}
