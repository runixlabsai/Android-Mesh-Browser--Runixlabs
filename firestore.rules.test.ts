/**
 * Payload-First Security TDD Spec for Android-Mesh-Browser--Runixlabs Firestore Rules
 * Verifies the "Dirty Dozen" attack payloads against the Eight Pillars.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  authUid: string | null;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read',
    path: '/users/userA',
    operation: 'get',
    authUid: null,
    emailVerified: false,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-Tenant Profile Hijack',
    path: '/users/userA',
    operation: 'create',
    authUid: 'userB',
    emailVerified: true,
    payload: { uid: 'userB', displayName: 'Attacker' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Identity Spoofing',
    path: '/users/userA',
    operation: 'create',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userB', displayName: 'Spoof' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Update Ghost Field',
    path: '/users/userA',
    operation: 'update',
    authUid: 'userA',
    emailVerified: true,
    payload: { isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unverified Email Write',
    path: '/users/userA',
    operation: 'create',
    authUid: 'userA',
    emailVerified: false,
    payload: { uid: 'userA', displayName: 'Unverified' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-User PII Read',
    path: '/users/userA/private/info',
    operation: 'get',
    authUid: 'userB',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Path ID Poisoning',
    path: `/users/userA/aiSessions/${'a'.repeat(200)}`,
    operation: 'create',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA', title: 'Long ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Invalid Enum Injection',
    path: '/users/userA',
    operation: 'update',
    authUid: 'userA',
    emailVerified: true,
    payload: { geoPrivacyMode: 'invalid_mode' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    path: '/users/userA',
    operation: 'create',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immortal CreatedAt Tampering',
    path: '/users/userA/aiSessions/session1',
    operation: 'update',
    authUid: 'userA',
    emailVerified: true,
    payload: { createdAt: '2021-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Orphaned Message Injection',
    path: '/users/userA/aiSessions/missing_session/messages/m1',
    operation: 'create',
    authUid: 'userA',
    emailVerified: true,
    payload: { uid: 'userA', sessionId: 'missing_session', role: 'user', content: 'orphan' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Array Overflow & Oversized Content',
    path: '/users/userA/aiSessions/session1/messages/m1',
    operation: 'create',
    authUid: 'userA',
    emailVerified: true,
    payload: {
      uid: 'userA',
      sessionId: 'session1',
      role: 'user',
      content: 'x'.repeat(20000),
      groundingSources: Array.from({ length: 15 }, (_, i) => `src-${i}`),
    },
    expected: 'PERMISSION_DENIED',
  },
];
