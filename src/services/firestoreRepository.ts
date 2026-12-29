import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  documentId,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

export interface SavedRouteItem {
  id: string;
  uri: string;
  title: string;
  scheme: string;
  preferredTransport: string;
}

export interface AuditSnapshotItem {
  id: string;
  targetUri: string;
  primaryAgent: string;
  selectedTransport: string;
  overallScore: number;
}

export interface SavedTunnelConfig {
  id: string;
  name: string;
  tunnelUuid: string;
  hostname: string;
  serviceTarget: string;
  protocol: 'quic' | 'http2';
  edgePop: string;
  accessEnabled: boolean;
  status: 'active' | 'standby' | 'configured';
}

function generateDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function listSavedRoutes(uid: string): Promise<SavedRouteItem[]> {
  const path = `users/${uid}/savedRoutes`;
  try {
    const q = query(
      collection(db, 'users', uid, 'savedRoutes'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uri: String(data.uri || ''),
        title: String(data.title || ''),
        scheme: String(data.scheme || 'https'),
        preferredTransport: String(data.preferredTransport || 'scion_multipath'),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createSavedRoute(
  uid: string,
  input: { uri: string; title: string; scheme: string; preferredTransport: string }
): Promise<SavedRouteItem> {
  const id = generateDocId('rt');
  const path = `users/${uid}/savedRoutes/${id}`;
  const clean = {
    uid,
    uri: input.uri.trim().slice(0, 512) || 'internal://home',
    title: input.title.trim().slice(0, 200) || 'Saved route',
    scheme: input.scheme.trim().slice(0, 32) || 'https',
    preferredTransport: input.preferredTransport.trim().slice(0, 64) || 'scion_multipath',
  };
  try {
    await setDoc(doc(db, 'users', uid, 'savedRoutes', id), {
      ...clean,
      createdAt: serverTimestamp(),
    });
    return { id, uri: clean.uri, title: clean.title, scheme: clean.scheme, preferredTransport: clean.preferredTransport };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSavedRoute(uid: string, routeId: string): Promise<void> {
  const path = `users/${uid}/savedRoutes/${routeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedRoutes', routeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listAuditSnapshots(uid: string): Promise<AuditSnapshotItem[]> {
  const path = `users/${uid}/auditSnapshots`;
  try {
    const q = query(
      collection(db, 'users', uid, 'auditSnapshots'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        targetUri: String(data.targetUri || ''),
        primaryAgent: String(data.primaryAgent || ''),
        selectedTransport: String(data.selectedTransport || ''),
        overallScore: Math.max(0, Math.min(100, Math.round(Number(data.overallScore) || 0))),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAuditSnapshot(
  uid: string,
  input: {
    targetUri: string;
    primaryAgent: string;
    selectedTransport: string;
    overallScore: number;
  }
): Promise<AuditSnapshotItem> {
  const id = generateDocId('aud');
  const path = `users/${uid}/auditSnapshots/${id}`;
  const clean = {
    uid,
    targetUri: input.targetUri.trim().slice(0, 512) || 'internal://home',
    primaryAgent: input.primaryAgent.trim().slice(0, 128) || 'Coordinator',
    selectedTransport: input.selectedTransport.trim().slice(0, 64) || 'scion_multipath',
    overallScore: Math.max(0, Math.min(100, Math.round(Number(input.overallScore) || 0))),
  };
  try {
    await setDoc(doc(db, 'users', uid, 'auditSnapshots', id), {
      ...clean,
      createdAt: serverTimestamp(),
    });
    return {
      id,
      targetUri: clean.targetUri,
      primaryAgent: clean.primaryAgent,
      selectedTransport: clean.selectedTransport,
      overallScore: clean.overallScore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listTunnelConfigs(uid: string): Promise<SavedTunnelConfig[]> {
  const path = `users/${uid}/tunnelConfigs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'tunnelConfigs'),
      where('uid', '==', uid),
      orderBy('updatedAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        tunnelUuid: String(data.tunnelUuid || ''),
        hostname: String(data.hostname || ''),
        serviceTarget: String(data.serviceTarget || 'http://127.0.0.1:3000'),
        protocol: data.protocol === 'http2' ? 'http2' : 'quic',
        edgePop: String(data.edgePop || 'ZRH'),
        accessEnabled: Boolean(data.accessEnabled),
        status:
          data.status === 'active' || data.status === 'standby' || data.status === 'configured'
            ? data.status
            : 'configured',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createTunnelConfig(
  uid: string,
  input: {
    name: string;
    tunnelUuid?: string;
    hostname: string;
    serviceTarget: string;
    protocol: 'quic' | 'http2';
    edgePop: string;
    accessEnabled: boolean;
  }
): Promise<SavedTunnelConfig> {
  const id = generateDocId('tun');
  const path = `users/${uid}/tunnelConfigs/${id}`;
  const tunnelUuid =
    input.tunnelUuid?.trim().slice(0, 128) ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : generateDocId('uuid'));
  const clean = {
    uid,
    name: input.name.trim().slice(0, 120) || 'android-edge-tunnel',
    tunnelUuid,
    hostname: input.hostname.trim().slice(0, 255) || 'edge.meshbrowser.network',
    serviceTarget: input.serviceTarget.trim().slice(0, 255) || 'http://127.0.0.1:3000',
    protocol: input.protocol === 'http2' ? ('http2' as const) : ('quic' as const),
    edgePop: input.edgePop.trim().slice(0, 16) || 'ZRH',
    accessEnabled: Boolean(input.accessEnabled),
    status: 'active' as const,
  };
  try {
    await setDoc(doc(db, 'users', uid, 'tunnelConfigs', id), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      name: clean.name,
      tunnelUuid: clean.tunnelUuid,
      hostname: clean.hostname,
      serviceTarget: clean.serviceTarget,
      protocol: clean.protocol,
      edgePop: clean.edgePop,
      accessEnabled: clean.accessEnabled,
      status: clean.status,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTunnelConfigStatus(
  uid: string,
  tunnelId: string,
  status: 'active' | 'standby' | 'configured'
): Promise<void> {
  const path = `users/${uid}/tunnelConfigs/${tunnelId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'tunnelConfigs', tunnelId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTunnelConfig(uid: string, tunnelId: string): Promise<void> {
  const path = `users/${uid}/tunnelConfigs/${tunnelId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'tunnelConfigs', tunnelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
