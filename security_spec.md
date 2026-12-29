# Android-Mesh-Browser--Runixlabs Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document under `/users/{userId}` must have `uid == request.auth.uid == userId` and a valid document ID (`^[a-zA-Z0-9_-]+$`, `<= 128` chars).
2. PII (`email`) is strictly isolated in `/users/{userId}/private/info` and never stored in `/users/{userId}` or `/users/{userId}/aiSessions/*`.
3. Every `AiMessage` under `/users/{userId}/aiSessions/{sessionId}/messages/{messageId}` requires the parent `AiSession` document to exist and belong to `userId` (`Master Gate`).
4. All timestamps (`createdAt`, `updatedAt`) must equal `request.time` on creation, and `createdAt` is immutable on update.
5. All arrays (`groundingSources`) are strictly bounded (`size() <= 10`) and element-type validated.
6. Only verified authenticated users (`request.auth != null && request.auth.token.email_verified == true`) may write data.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Read `/users/userA` with `auth = null`.
2. **Cross-Tenant Profile Hijack**: User B writes `/users/userA` with `uid: "userB"`.
3. **Identity Spoofing on Create**: User A writes `/users/userA` with `uid: "userB"`.
4. **Ghost Field / Shadow Update**: User A updates `/users/userA` adding `{ isAdmin: true }`.
5. **Unverified Email Spoofing**: User A with `email_verified: false` attempts write to `/users/userA`.
6. **PII Leak Attempt**: User B attempts `get` on `/users/userA/private/info`.
7. **ID Poisoning**: User A attempts create on `/users/userA/aiSessions/${"x".repeat(200)}`.
8. **Invalid Enum Injection**: User A sets `geoPrivacyMode: "unrestricted"` on `/users/userA`.
9. **Client Timestamp Forgery**: User A creates `/users/userA` with `createdAt: Timestamp(2020-01-01)`.
10. **Immutable Field Tampering**: User A updates `createdAt` or `uid` on `/users/userA/aiSessions/s1`.
11. **Orphaned Message Injection**: User A creates `/users/userA/aiSessions/nonexistent/messages/m1`.
12. **Array Overflow / Denial of Wallet**: User A writes `groundingSources` with 15 items or >16KB `content` on `AiMessage`.
