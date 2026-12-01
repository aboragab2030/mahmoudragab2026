# Firestore Security Specification (Phase 0)

## Data Invariants
1. Every document in `/users/{userId}` must have `userId == request.auth.uid == data.uid`, a verified email (`request.auth.token.email_verified == true`), and server timestamps (`createdAt == request.time`, `updatedAt == request.time`). `uid` and `createdAt` are immutable after creation.
2. No user can list `/users`, read another user's `/users/{otherId}` PII document, or write privilege/role fields (such as `role` or `isAdmin`) on `/users/{userId}`.
3. Every document in `/staff_bookmarks/{bookmarkId}` must have `ownerId == request.auth.uid` (verified user) on creation, immutable `ownerId` and `createdAt` on updates, bounded string lengths, and terminal `status == 'archived'` lock (only admins can override archived records).
4. List queries on `/staff_bookmarks` must enforce `resource.data.ownerId == request.auth.uid` (or `isAdmin()`), never trusting client-side filters alone.
5. `/admins/{adminId}` is strictly read-only for the matching verified user (`get` only) and cannot be created, updated, deleted, or listed from client SDKs.
6. Every document ID path variable is validated with `isValidId(id)` (`^[a-zA-Z0-9_\\-]+$`, `<= 128` chars), and all unmatched paths fall through to default-deny (`allow read, write: if false;`).

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `/users/u1`**: `auth = null` -> Denied by `isVerifiedUser()`.
2. **Unverified email write on `/users/u1`**: `auth = { uid: 'u1', token: { email_verified: false } }` -> Denied by `email_verified == true`.
3. **Cross-user PII read on `/users/u2` by `u1`**: `auth.uid = 'u1'` -> Denied by `isOwner(userId) || isAdmin()`.
4. **Shadow privilege field on `/users/u1`**: `{ uid: 'u1', email: 'a@b.com', displayName: 'A', role: 'admin', createdAt: SERVER_TIME, updatedAt: SERVER_TIME }` -> Denied by `hasOnly(...)`.
5. **Identity spoofing on `/users/u1` create**: `{ uid: 'u2', ... }` -> Denied by `data.uid == request.auth.uid`.
6. **Client-forged `createdAt` timestamp on `/users/u1` create**: `{ ..., createdAt: '2020-01-01T00:00:00Z' }` -> Denied by `data.createdAt == request.time`.
7. **Mutating immutable `uid` on `/users/u1` update**: `affectedKeys()` includes `uid` -> Denied by `affectedKeys().hasOnly(['displayName', 'email', 'updatedAt'])`.
8. **Blanket list query on `/staff_bookmarks` without owner filter**: `auth.uid = 'u1'`, reading doc owned by `'u2'` -> Denied by `resource.data.ownerId == request.auth.uid`.
9. **Oversized ID poisoning on `/staff_bookmarks/{1500_char_id}`**: Denied by `isValidId(bookmarkId)`.
10. **Oversized string DoS in `note` (`> 500` chars) on `/staff_bookmarks/b1`**: Denied by `data.note.size() <= 500`.
11. **Updating terminal `'archived'` bookmark as non-admin**: `existing().status == 'archived'` -> Denied by terminal state lock.
12. **Client self-promotion on `/admins/u1` create**: Denied by `allow write: if false;`.
