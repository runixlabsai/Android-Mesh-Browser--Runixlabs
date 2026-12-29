import React, { useState, useEffect, useRef } from 'react';
import {
  Bot,
  Send,
  Mic,
  MicOff,
  Search,
  Sparkles,
  Plus,
  Trash2,
  ExternalLink,
  Volume2,
  Shield,
  Loader2,
  Globe,
} from 'lucide-react';
import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';

type SystemRole = 'architect' | 'security_auditor' | 'termux_ops' | 'general';
type ModelTier = 'general' | 'deep_reasoning' | 'fast';

interface GroundingSource {
  title: string;
  uri: string;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  content: string;
  modelUsed: string;
  groundingSources: GroundingSource[];
}

interface AiSessionItem {
  id: string;
  title: string;
  model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
  systemRole: SystemRole;
  useSearchGrounding: boolean;
}

interface VoiceTurn {
  id: string;
  speaker: 'operator' | 'copilot' | 'system';
  text: string;
}

function float32ToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export const AiAssistantView: React.FC = () => {
  const { user, signInWithGoogle, syncedPrefs } = useAuth();

  // Chat state
  const [sessions, setSessions] = useState<AiSessionItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingTools, setStreamingTools] = useState<Array<{ name: string; summary: string }>>([]);
  const [chatError, setChatError] = useState<string | null>(null);

  const [systemRole, setSystemRole] = useState<SystemRole>('architect');
  const [modelTier, setModelTier] = useState<ModelTier>(
    syncedPrefs?.preferredModel === 'gemini-3.1-flash-lite' ? 'fast' : 'general'
  );
  const [useSearchGrounding, setUseSearchGrounding] = useState(true);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Voice Live API state
  const [voiceState, setVoiceState] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceTurns, setVoiceTurns] = useState<VoiceTurn[]>([]);
  const [liveInputPartial, setLiveInputPartial] = useState('');
  const [liveOutputPartial, setLiveOutputPartial] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  useEffect(() => {
    if (syncedPrefs?.preferredModel === 'gemini-3.1-flash-lite') {
      setModelTier((prev) => (prev === 'deep_reasoning' ? prev : 'fast'));
    }
  }, [syncedPrefs?.preferredModel]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending, streamingText]);

  // Subscribe to Firestore AiSessions when authenticated
  useEffect(() => {
    if (!user) {
      setSessions([]);
      setActiveSessionId(null);
      return;
    }

    const sessionsPath = `users/${user.uid}/aiSessions`;
    const q = query(
      collection(db, 'users', user.uid, 'aiSessions'),
      where('uid', '==', user.uid),
      orderBy('updatedAt', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: AiSessionItem[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'Untitled Thread'),
            model: data.model === 'gemini-3.1-flash-lite' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen',
            systemRole: (data.systemRole as SystemRole) || 'architect',
            useSearchGrounding: Boolean(data.useSearchGrounding),
          };
        });
        setSessions(list);
        if (list.length > 0 && !activeSessionId) {
          setActiveSessionId(list[0].id);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, sessionsPath);
      }
    );

    return () => unsubscribe();
  }, [user, activeSessionId]);

  // Subscribe to messages for active Firestore session
  useEffect(() => {
    if (!user || !activeSessionId) return;

    const messagesPath = `users/${user.uid}/aiSessions/${activeSessionId}/messages`;
    const q = query(
      collection(db, 'users', user.uid, 'aiSessions', activeSessionId, 'messages'),
      where('uid', '==', user.uid),
      orderBy('createdAt', 'asc')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const loaded: ChatMessageItem[] = snapshot.docs.map((d) => {
          const data = d.data();
          const rawSources: string[] = Array.isArray(data.groundingSources) ? data.groundingSources : [];
          const parsedSources: GroundingSource[] = rawSources
            .map((entry) => {
              const sepIdx = String(entry).lastIndexOf('|');
              if (sepIdx === -1) return null;
              return {
                title: String(entry).slice(0, sepIdx),
                uri: String(entry).slice(sepIdx + 1),
              };
            })
            .filter((x): x is GroundingSource => Boolean(x && x.uri));

          return {
            id: d.id,
            role: data.role === 'model' ? 'model' : 'user',
            content: String(data.content || ''),
            modelUsed: String(data.modelUsed || 'gemini-4-hydrogen'),
            groundingSources: parsedSources,
          };
        });
        setMessages(loaded);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, messagesPath);
      }
    );

    return () => unsubscribe();
  }, [user, activeSessionId]);

  // Cleanup voice hardware on unmount
  useEffect(() => {
    return () => {
      stopVoiceSession();
    };
  }, []);

  const selectedModelForBlueprint = (): 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite' =>
    modelTier === 'fast' && !useSearchGrounding ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  const createNewSession = async (firstPrompt?: string): Promise<string | null> => {
    if (!user) {
      setActiveSessionId(null);
      setMessages([]);
      return null;
    }

    const sessionId = `sess_${Date.now()}`;
    const sessionPath = `users/${user.uid}/aiSessions/${sessionId}`;
    const title = (firstPrompt || 'New Conversation').trim().slice(0, 120) || 'New Conversation';

    try {
      await setDoc(doc(db, 'users', user.uid, 'aiSessions', sessionId), {
        uid: user.uid,
        title,
        model: selectedModelForBlueprint(),
        systemRole,
        useSearchGrounding,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveSessionId(sessionId);
      return sessionId;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, sessionPath);
    }
  };

  const handleDeleteSession = async (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) return;
    const sessionPath = `users/${user.uid}/aiSessions/${sessionId}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'aiSessions', sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([]);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, sessionPath);
    }
  };

  const handleSelectSession = (s: AiSessionItem) => {
    setActiveSessionId(s.id);
    setSystemRole(s.systemRole);
    setUseSearchGrounding(s.useSearchGrounding);
    setModelTier(s.model === 'gemini-3.1-flash-lite' ? 'fast' : 'general');
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || isSending) return;

    setChatError(null);
    setIsSending(true);
    setStreamingText('');
    setStreamingTools([]);
    setInput('');

    const priorHistory = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const modelName = selectedModelForBlueprint();
    let targetSessionId = activeSessionId;

    try {
      if (user) {
        if (!targetSessionId) {
          targetSessionId = await createNewSession(prompt);
        }
        if (targetSessionId) {
          const userMsgPath = `users/${user.uid}/aiSessions/${targetSessionId}/messages`;
          try {
            await addDoc(
              collection(db, 'users', user.uid, 'aiSessions', targetSessionId, 'messages'),
              {
                uid: user.uid,
                sessionId: targetSessionId,
                role: 'user',
                content: prompt.slice(0, 16000),
                modelUsed: modelName,
                groundingSources: [],
                createdAt: serverTimestamp(),
              }
            );
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, userMsgPath);
          }
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `local-u-${Date.now()}`,
            role: 'user',
            content: prompt,
            modelUsed: modelName,
            groundingSources: [],
          },
        ]);
      }

      const res = await fetch('/api/ai/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: priorHistory,
          message: prompt,
          modelTier,
          systemRole,
          useSearchGrounding,
        }),
      });

      if (!res.ok || !res.body) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || 'Failed to start response stream');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedStreamText = '';
      let finalPayload: {
        text?: string;
        modelUsed?: string;
        groundingSources?: GroundingSource[];
      } | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          const evt = JSON.parse(jsonStr);
          if (evt.type === 'token' && evt.delta) {
            accumulatedStreamText += evt.delta;
            setStreamingText((prev) => prev + evt.delta);
          } else if (evt.type === 'tool' && evt.tool) {
            setStreamingTools((prev) => [...prev, evt.tool]);
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Streaming failed.');
          } else if (evt.type === 'done') {
            finalPayload = evt;
          }
        }
      }

      const replyText = String(finalPayload?.text || accumulatedStreamText || '').slice(0, 16000) || '(Empty response)';
      const modelUsed = String(finalPayload?.modelUsed || modelName).slice(0, 64);
      const sources: GroundingSource[] = Array.isArray(finalPayload?.groundingSources)
        ? finalPayload.groundingSources.slice(0, 10)
        : [];

      if (user && targetSessionId) {
        const serializedSources = sources
          .map((s) => `${s.title}|${s.uri}`.slice(0, 512))
          .slice(0, 10);

        const modelMsgPath = `users/${user.uid}/aiSessions/${targetSessionId}/messages`;
        try {
          await addDoc(
            collection(db, 'users', user.uid, 'aiSessions', targetSessionId, 'messages'),
            {
              uid: user.uid,
              sessionId: targetSessionId,
              role: 'model',
              content: replyText,
              modelUsed,
              groundingSources: serializedSources,
              createdAt: serverTimestamp(),
            }
          );

          await updateDoc(doc(db, 'users', user.uid, 'aiSessions', targetSessionId), {
            model: modelName,
            systemRole,
            useSearchGrounding,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, modelMsgPath);
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `local-m-${Date.now()}`,
            role: 'model',
            content: replyText,
            modelUsed,
            groundingSources: sources,
          },
        ]);
      }
    } catch (err: any) {
      setChatError(err?.message || 'Unable to contact assistant.');
    } finally {
      setStreamingText('');
      setIsSending(false);
    }
  };

  // Live Voice Controls
  const stopVoiceSession = () => {
    try {
      processorRef.current?.disconnect();
      processorRef.current = null;
    } catch {}
    try {
      captureCtxRef.current?.close();
      captureCtxRef.current = null;
    } catch {}
    try {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    } catch {}
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {}
    });
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    try {
      playbackCtxRef.current?.close();
      playbackCtxRef.current = null;
    } catch {}
    try {
      wsRef.current?.close();
      wsRef.current = null;
    } catch {}
    setVoiceState('idle');
  };

  const playPcmChunk = (base64Pcm: string) => {
    const ctx = playbackCtxRef.current;
    if (!ctx) return;

    const float32 = base64PcmToFloat32(base64Pcm);
    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
    };
  };

  const startVoiceSession = async () => {
    if (voiceState !== 'idle') {
      stopVoiceSession();
      return;
    }

    setVoiceError(null);
    setVoiceState('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      micStreamRef.current = stream;

      const captureCtx = new AudioContext({ sampleRate: 16000 });
      captureCtxRef.current = captureCtx;

      const playbackCtx = new AudioContext({ sampleRate: 24000 });
      playbackCtxRef.current = playbackCtx;
      nextStartTimeRef.current = 0;

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProtocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.error) {
            setVoiceError(payload.error);
            stopVoiceSession();
            return;
          }
          if (payload.status === 'connected') {
            setVoiceState('live');
            setVoiceTurns((prev) => [
              ...prev,
              { id: `sys-${Date.now()}`, speaker: 'system', text: 'Voice link connected (16kHz PCM).' },
            ]);
          }
          if (payload.inputTranscript) {
            setLiveInputPartial((prev) => `${prev}${payload.inputTranscript}`);
          }
          if (payload.outputTranscript) {
            setLiveOutputPartial((prev) => `${prev}${payload.outputTranscript}`);
          }
          if (payload.audio) {
            playPcmChunk(payload.audio);
          }
          if (payload.interrupted) {
            activeSourcesRef.current.forEach((src) => {
              try {
                src.stop();
              } catch {}
            });
            activeSourcesRef.current.clear();
            nextStartTimeRef.current = 0;
          }
          if (payload.turnComplete) {
            setLiveInputPartial((inText) => {
              if (inText.trim()) {
                setVoiceTurns((prev) => [
                  ...prev,
                  { id: `op-${Date.now()}`, speaker: 'operator', text: inText.trim() },
                ]);
              }
              return '';
            });
            setLiveOutputPartial((outText) => {
              if (outText.trim()) {
                setVoiceTurns((prev) => [
                  ...prev,
                  { id: `ai-${Date.now() + 1}`, speaker: 'copilot', text: outText.trim() },
                ]);
              }
              return '';
            });
          }
          if (payload.status === 'closed') {
            stopVoiceSession();
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onerror = () => {
        setVoiceError('WebSocket connection error on /ws/live.');
        stopVoiceSession();
      };

      ws.onclose = () => {
        if (voiceState !== 'idle') {
          stopVoiceSession();
        }
      };

      const sourceNode = captureCtx.createMediaStreamSource(stream);
      const processor = captureCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (audioEvent) => {
        const socket = wsRef.current;
        if (!socket || socket.readyState !== WebSocket.OPEN) return;
        const floatSamples = audioEvent.inputBuffer.getChannelData(0);
        const pcmBase64 = float32ToInt16Base64(floatSamples);
        socket.send(JSON.stringify({ audio: pcmBase64 }));
      };

      sourceNode.connect(processor);
      processor.connect(captureCtx.destination);
    } catch (err: any) {
      setVoiceError(err?.message || 'Microphone access or audio context initialization failed.');
      stopVoiceSession();
    }
  };

  return (
    <div className="flex flex-col lg:flex-row h-full bg-[#0B0F17] text-slate-300 overflow-hidden">
      {/* Left Sidebar: Live Voice & Threads */}
      <aside className="w-full lg:w-80 border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#0D131F] flex flex-col min-h-0 max-h-[38vh] lg:max-h-none">
        {/* Voice Co-Pilot Card */}
        <div className="p-4 border-b border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Volume2 className="w-4 h-4 text-sky-400" />
              <span>Voice Co-Pilot</span>
            </div>
            <span
              className={`text-[11px] font-medium ${
                voiceState === 'live'
                  ? 'text-emerald-400'
                  : voiceState === 'connecting'
                  ? 'text-amber-400'
                  : 'text-slate-500'
              }`}
            >
              {voiceState === 'live' ? 'Live' : voiceState === 'connecting' ? 'Connecting' : 'Ready'}
            </span>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Speak directly to ask about routes, relays, and diagnostics using low-latency voice streaming.
          </p>

          <button
            id="btn-voice-toggle"
            onClick={startVoiceSession}
            className={`w-full py-2 px-3 rounded-lg text-xs font-medium border flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              voiceState === 'live'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/20'
                : 'bg-[#111827] hover:bg-slate-800 border-slate-700 text-slate-100'
            }`}
          >
            {voiceState === 'connecting' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Connecting…</span>
              </>
            ) : voiceState === 'live' ? (
              <>
                <MicOff className="w-3.5 h-3.5" />
                <span>End voice session</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 text-sky-400" />
                <span>Start voice session</span>
              </>
            )}
          </button>

          {voiceError && (
            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 p-2.5 rounded-lg">
              {voiceError}
            </div>
          )}

          {(voiceTurns.length > 0 || liveInputPartial || liveOutputPartial) && (
            <div className="max-h-32 overflow-y-auto space-y-1.5 bg-[#0B0F17] p-2.5 rounded-lg border border-slate-800 text-xs">
              {voiceTurns.slice(-4).map((t) => (
                <div key={t.id}>
                  <span
                    className={
                      t.speaker === 'operator'
                        ? 'text-sky-400 font-medium'
                        : t.speaker === 'copilot'
                        ? 'text-emerald-400 font-medium'
                        : 'text-slate-500'
                    }
                  >
                    {t.speaker === 'operator' ? 'You' : t.speaker === 'copilot' ? 'Copilot' : 'System'}:{' '}
                  </span>
                  <span className="text-slate-200">{t.text}</span>
                </div>
              ))}
              {liveInputPartial && <div className="text-sky-300">You: {liveInputPartial}</div>}
              {liveOutputPartial && <div className="text-emerald-300">Copilot: {liveOutputPartial}</div>}
            </div>
          )}
        </div>

        {/* Thread History */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-400">Saved threads</span>
          <button
            onClick={() => createNewSession()}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {!user ? (
            <div className="p-3.5 rounded-xl bg-[#111827] border border-slate-800 text-xs space-y-2.5">
              <p className="text-slate-400 leading-relaxed">
                Sign in to save and sync your conversation threads across sessions.
              </p>
              <button
                onClick={signInWithGoogle}
                className="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold transition-colors cursor-pointer"
              >
                Sign in to sync threads
              </button>
            </div>
          ) : sessions.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">
              No saved threads yet. Start a message or click New.
            </div>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => handleSelectSession(s)}
                className={`p-2.5 rounded-lg border text-xs cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                  activeSessionId === s.id
                    ? 'bg-sky-500/10 border-sky-500/35 text-slate-100'
                    : 'bg-transparent border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{s.title}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {s.systemRole.replace('_', ' ')} · {s.useSearchGrounding ? 'Web search' : s.model}
                  </div>
                </div>
                <button
                  onClick={(e) => handleDeleteSession(s.id, e)}
                  className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                  title="Delete thread"
                  aria-label={`Delete ${s.title}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Area */}
      <section className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Toolbar */}
        <div className="px-4 md:px-6 py-3 bg-[#0D131F] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">Copilot</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5 bg-[#111827] border border-slate-700 rounded-lg px-2.5 py-1.5">
              <Shield className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={systemRole}
                onChange={(e) => setSystemRole(e.target.value as SystemRole)}
                className="bg-transparent text-slate-200 focus:outline-none cursor-pointer"
                aria-label="Assistant role"
              >
                <option value="architect" className="bg-[#111827]">Systems Architect</option>
                <option value="security_auditor" className="bg-[#111827]">Security Auditor</option>
                <option value="termux_ops" className="bg-[#111827]">Termux ARM64 Ops</option>
                <option value="general" className="bg-[#111827]">General Co-Pilot</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-[#111827] border border-slate-700 rounded-lg px-2.5 py-1.5">
              <Sparkles className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={modelTier}
                onChange={(e) => setModelTier(e.target.value as ModelTier)}
                className="bg-transparent text-slate-200 focus:outline-none cursor-pointer"
                aria-label="Model tier"
              >
                <option value="general" className="bg-[#111827]">Balanced</option>
                <option value="deep_reasoning" className="bg-[#111827]">Deep Thinking</option>
                <option value="fast" className="bg-[#111827]">Fast</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setUseSearchGrounding((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium transition-colors cursor-pointer ${
                useSearchGrounding
                  ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                  : 'bg-[#111827] border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>Web search {useSearchGrounding ? 'on' : 'off'}</span>
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 md:px-6 py-5 space-y-4">
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto mt-6 bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">Ask about your mesh network</h3>
                <p className="text-sm text-slate-400 mt-1 leading-relaxed">
                  Explore SCION paths, BitChat relays, Cloudflare Tunnels, and live technical references with cited web results.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {[
                  'Compare SCION path-aware routing vs Cloudflare Tunnel QUIC egress for Termux edge nodes',
                  'Search latest Nostr NIP-44 v2 and Kind 20000 ephemeral relay specifications',
                  'Review ChaCha20-Poly1305 replay protection and HKDF epoch key rotation',
                  'Design a hybrid Cloudflare Access + SCION split-tunnel configuration',
                ].map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setInput(sample)}
                    className="p-3 text-left rounded-lg bg-[#0B0F17] border border-slate-800 hover:border-sky-500/40 text-slate-300 hover:text-slate-100 transition-colors cursor-pointer leading-relaxed"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`max-w-3xl rounded-xl p-4 border ${
                  msg.role === 'user'
                    ? 'ml-auto bg-sky-500/10 border-sky-500/30 text-slate-100'
                    : 'mr-auto bg-[#111827] border-slate-800 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-4 mb-2 text-xs">
                  <span className={`font-medium ${msg.role === 'user' ? 'text-sky-300' : 'text-slate-400'}`}>
                    {msg.role === 'user' ? 'You' : `Copilot · ${msg.modelUsed}`}
                  </span>
                  {msg.groundingSources.length > 0 && (
                    <span className="text-emerald-400 flex items-center gap-1 text-[11px]">
                      <Globe className="w-3 h-3" />
                      <span>{msg.groundingSources.length} sources</span>
                    </span>
                  )}
                </div>

                <div className="text-sm whitespace-pre-wrap leading-relaxed text-slate-100">
                  {msg.content}
                </div>

                {msg.groundingSources.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-800 space-y-2">
                    <div className="text-[11px] text-slate-500 font-medium">Cited sources</div>
                    <div className="flex flex-wrap gap-2">
                      {msg.groundingSources.map((src, sIdx) => (
                        <a
                          key={sIdx}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B0F17] border border-slate-800 hover:border-sky-500/40 text-xs text-sky-400 hover:text-sky-300 transition-colors"
                        >
                          <span className="max-w-[220px] truncate">{src.title}</span>
                          <ExternalLink className="w-3 h-3 flex-shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}

          {isSending && (
            <div className="max-w-3xl mr-auto bg-[#111827] border border-sky-500/35 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs text-sky-400 font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Thinking{useSearchGrounding ? ' & checking live sources' : ''}…</span>
              </div>
              {streamingTools.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {streamingTools.map((t, idx) => (
                    <span
                      key={idx}
                      className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[#0B0F17] border border-slate-700 text-slate-300"
                    >
                      {t.name}: {t.summary}
                    </span>
                  ))}
                </div>
              )}
              {streamingText ? (
                <div className="text-sm whitespace-pre-wrap leading-relaxed text-slate-100">
                  {streamingText}
                </div>
              ) : (
                <div className="text-xs text-slate-500">Running diagnostic checks…</div>
              )}
            </div>
          )}

          {chatError && (
            <div className="max-w-2xl bg-rose-500/10 border border-rose-500/30 rounded-xl p-3.5 text-xs text-rose-300">
              {chatError}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <form
          onSubmit={handleSendMessage}
          className="px-4 md:px-6 py-3.5 bg-[#0D131F] border-t border-slate-800 flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about SCION, Cloudflare Tunnels, Nostr, Termux, or web research…"
            className="flex-1 bg-[#111827] border border-slate-700 focus:border-sky-500 rounded-lg px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSending || !input.trim()}
            className="px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </section>
    </div>
  );
};
