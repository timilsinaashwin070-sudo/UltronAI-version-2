# Security Specification: Jarvis Android Assistant

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`reminders`, `contacts`, `deviceState`, `messages`) is strictly owned by `{userId}` (`request.auth.uid == userId` and `request.auth.token.email_verified == true`).
2. `ownerId` is immutable after creation (`incoming().ownerId == existing().ownerId`) and must equal `request.auth.uid`.
3. Every subcollection document (`reminders`, `contacts`, `deviceState`, `messages`) requires the parent `/users/{userId}` document to exist on create.
4. `createdAt` is immutable and must equal `request.time` on create; `updatedAt` must equal `request.time` on create and update.
5. Every string field has strict `.size()` bounds and enum/regex checks matching `firebase-blueprint.json`; `brightness` and `volume` are bounded integers `0..100`.
6. No client-delegated list queries: `allow list` validates `isOwner(userId) && resource.data.ownerId == request.auth.uid`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/uid1`.
2. Unverified email user attempting to create `/users/uid1`.
3. Cross-user read/list on `/users/uid2/contacts` by `uid1`.
4. Shadow field injection (`isAdmin: true` or `extra: "junk"`) on `/users/uid1/reminders/r1`.
5. Identity spoofing (`ownerId: "uid2"`) while creating `/users/uid1/contacts/c1`.
6. Oversized document ID (>128 chars or containing `/`, `.`, `$`) on `/users/uid1/reminders/...`.
7. Oversized `title` (>200 chars) on reminder create or update.
8. Invalid phone regex (`"abc<script>"`) on contact create.
9. Out-of-range integer (`brightness: 999`) on `deviceState` update.
10. Client-forged timestamp (`createdAt` != `request.time`) on message create.
11. Mutating immutable `ownerId` or `createdAt` during an update.
12. Deleting `/users/uid1/deviceState/current` or attempting arbitrary root collection access `/unknown/doc`.
