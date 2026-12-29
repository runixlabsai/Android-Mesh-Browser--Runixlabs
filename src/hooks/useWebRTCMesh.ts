import { useState, useEffect, useRef, useCallback } from 'react';

export interface WebRTCMeshMessage {
  id: string;
  fromPeerId: string;
  text: string;
  transport: 'webrtc' | 'signal-relay';
  timestamp: number;
}

export interface WebRTCPeerEntry {
  peerId: string;
  state: RTCPeerConnectionState | 'signaling';
  lastSeen: number;
}

export function useWebRTCMesh(localPeerId: string, room = 'mesh-global') {
  const [status, setStatus] = useState<'idle' | 'listening' | 'connected'>('idle');
  const [peers, setPeers] = useState<WebRTCPeerEntry[]>([]);
  const [messages, setMessages] = useState<WebRTCMeshMessage[]>([]);
  const [error, setError] = useState<string | null>(null);

  const pcMapRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const dcMapRef = useRef<Map<string, RTCDataChannel>>(new Map());
  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const sseRef = useRef<EventSource | null>(null);

  const updatePeerList = useCallback(() => {
    const list: WebRTCPeerEntry[] = [];
    pcMapRef.current.forEach((pc, peerId) => {
      list.push({ peerId, state: pc.connectionState, lastSeen: Date.now() });
    });
    setPeers(list);
    setStatus(list.some((p) => p.state === 'connected') ? 'connected' : sseRef.current ? 'listening' : 'idle');
  }, []);

  const appendMessage = useCallback((msg: WebRTCMeshMessage) => {
    if (seenMsgIdsRef.current.has(msg.id)) return;
    seenMsgIdsRef.current.add(msg.id);
    setMessages((prev) => [...prev.slice(-49), msg]);
  }, []);

  const postSignal = useCallback(
    async (toPeerId: string, signalType: string, payload: unknown) => {
      try {
        await fetch('/api/mesh/signal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            room,
            fromPeerId: localPeerId,
            toPeerId,
            signalType,
            payload,
          }),
        });
      } catch (err: any) {
        setError(err?.message || 'Signaling relay unreachable.');
      }
    },
    [localPeerId, room]
  );

  const bindDataChannel = useCallback(
    (peerId: string, dc: RTCDataChannel) => {
      dcMapRef.current.set(peerId, dc);
      dc.onopen = () => updatePeerList();
      dc.onclose = () => updatePeerList();
      dc.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data));
          if (parsed && parsed.id && parsed.text) {
            appendMessage({
              id: parsed.id,
              fromPeerId: peerId,
              text: String(parsed.text).slice(0, 2000),
              transport: 'webrtc',
              timestamp: Number(parsed.timestamp) || Date.now(),
            });
          }
        } catch {}
      };
    },
    [appendMessage, updatePeerList]
  );

  const ensurePeerConnection = useCallback(
    (remotePeerId: string, initiator: boolean): RTCPeerConnection => {
      const existing = pcMapRef.current.get(remotePeerId);
      if (existing && existing.connectionState !== 'closed' && existing.connectionState !== 'failed') {
        return existing;
      }

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      pcMapRef.current.set(remotePeerId, pc);

      pc.onconnectionstatechange = () => updatePeerList();
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          postSignal(remotePeerId, 'ice', e.candidate.toJSON());
        }
      };
      pc.ondatachannel = (e) => {
        bindDataChannel(remotePeerId, e.channel);
      };

      if (initiator) {
        const dc = pc.createDataChannel('meshbrowser-bitchat', { ordered: true });
        bindDataChannel(remotePeerId, dc);
      }

      updatePeerList();
      return pc;
    },
    [bindDataChannel, postSignal, updatePeerList]
  );

  const handleSignal = useCallback(
    async (env: {
      room?: string;
      fromPeerId?: string;
      toPeerId?: string;
      signalType?: string;
      payload?: any;
    }) => {
      if (!env || env.room !== room) return;
      if (!env.fromPeerId || env.fromPeerId === localPeerId) return;
      if (env.toPeerId && env.toPeerId !== '*' && env.toPeerId !== localPeerId) return;

      try {
        if (env.signalType === 'announce') {
          if (localPeerId > env.fromPeerId) {
            const pc = ensurePeerConnection(env.fromPeerId, true);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await postSignal(env.fromPeerId, 'offer', offer);
          }
        } else if (env.signalType === 'offer') {
          const pc = ensurePeerConnection(env.fromPeerId, false);
          await pc.setRemoteDescription(new RTCSessionDescription(env.payload));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await postSignal(env.fromPeerId, 'answer', answer);
        } else if (env.signalType === 'answer') {
          const pc = pcMapRef.current.get(env.fromPeerId);
          if (pc && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(env.payload));
          }
        } else if (env.signalType === 'ice') {
          const pc = pcMapRef.current.get(env.fromPeerId);
          if (pc && env.payload) {
            await pc.addIceCandidate(new RTCIceCandidate(env.payload));
          }
        } else if (env.signalType === 'chat' && env.payload?.id && env.payload?.text) {
          appendMessage({
            id: env.payload.id,
            fromPeerId: env.fromPeerId,
            text: String(env.payload.text).slice(0, 2000),
            transport: 'signal-relay',
            timestamp: Number(env.payload.timestamp) || Date.now(),
          });
        }
      } catch (err: any) {
        setError(err?.message || 'WebRTC signaling error');
      }
    },
    [appendMessage, ensurePeerConnection, localPeerId, postSignal, room]
  );

  const connect = useCallback(() => {
    if (sseRef.current) return;
    setError(null);
    const sse = new EventSource('/api/events');
    sseRef.current = sse;
    setStatus('listening');

    sse.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        if (parsed?.type === 'webrtc_signal' && parsed.data) {
          handleSignal(parsed.data);
        }
      } catch {}
    };
    sse.onerror = () => {
      setError('Signaling stream interrupted; retrying automatically.');
    };

    postSignal('*', 'announce', { ts: Date.now() });
  }, [handleSignal, postSignal]);

  const disconnect = useCallback(() => {
    sseRef.current?.close();
    sseRef.current = null;
    dcMapRef.current.forEach((dc) => {
      try {
        dc.close();
      } catch {}
    });
    dcMapRef.current.clear();
    pcMapRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {}
    });
    pcMapRef.current.clear();
    setPeers([]);
    setStatus('idle');
  }, []);

  const sendMessage = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const msg = {
        id: `dc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        text: clean,
        timestamp: Date.now(),
      };
      appendMessage({
        id: msg.id,
        fromPeerId: localPeerId,
        text: clean,
        transport: dcMapRef.current.size > 0 ? 'webrtc' : 'signal-relay',
        timestamp: msg.timestamp,
      });

      let sentDirect = false;
      dcMapRef.current.forEach((dc) => {
        if (dc.readyState === 'open') {
          dc.send(JSON.stringify(msg));
          sentDirect = true;
        }
      });
      if (!sentDirect) {
        await postSignal('*', 'chat', msg);
      }
    },
    [appendMessage, localPeerId, postSignal]
  );

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  return {
    status,
    peers,
    messages,
    error,
    connect,
    disconnect,
    sendMessage,
  };
}
