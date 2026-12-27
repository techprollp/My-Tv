# Security Specification — KinoVault

## 1. Data Invariants
1. **Identity Integrity**: Users may only create or modify records carrying their own `request.auth.uid` (unless explicitly granted admin privilege via `/admins/{uid}` or verified bootstrap email `craftsnap2026@gmail.com`).
2. **Role Immutability**: Standard users cannot self-assign `admin` or `editor` roles when creating or updating `/users/{userId}`.
3. **PII Isolation**: `/users/{userId}` documents contain user email addresses and are readable only by the owning user or an admin.
4. **Drive Reference Validation**: Every `movie` requires a strict alphanumeric/underscore/hyphen `driveFileId`, valid `mimeType`, bounded `fileSizeBytes`, and bounded `tags` array (`<= 8`).
5. **Visibility Enforcement**: Non-admin list queries on `/movies` are enforced by rule to return only `published` items or items owned by the requesting user.
6. **Temporal Integrity**: `createdAt` is immutable and must equal `request.time` on creation; `updatedAt` must equal `request.time` on update.

## 2. Adversarial "Dirty Dozen" Payloads
1. Unauthenticated read of `/movies` -> `PERMISSION_DENIED`
2. Authenticated non-admin creating `/admins/{uid}` -> `PERMISSION_DENIED`
3. User creating `/users/{uid}` with `role: "admin"` -> `PERMISSION_DENIED`
4. User updating own `/users/{uid}` to change `role` -> `PERMISSION_DENIED`
5. Non-admin reading another user's `/users/{otherUid}` (PII email) -> `PERMISSION_DENIED`
6. Spoofed admin email with `email_verified: false` reading `/users` -> `PERMISSION_DENIED`
7. Shadow field injection (`isSuperAdmin: true`) on `/movies` create -> `PERMISSION_DENIED`
8. Spoofed `uploadedByUid` on `/movies` create -> `PERMISSION_DENIED`
9. Poisoned 1.5KB document ID on `/movies/{id}` -> `PERMISSION_DENIED`
10. Client-forged `createdAt` timestamp on `/movies` create -> `PERMISSION_DENIED`
11. Non-admin modifying `/settings/library` -> `PERMISSION_DENIED`
12. User writing to another user's `/users/{otherUid}/watchProgress/{movieId}` -> `PERMISSION_DENIED`
