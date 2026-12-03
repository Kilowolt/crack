# Structural AI Inspector — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Strict Ownership Isolation**: Every `/inspections/{inspectionId}` document belongs exclusively to `userId == request.auth.uid`. Users can only `get`, `list`, `create`, `update`, or `delete` their own inspection records.
2. **PII Isolation**: `/users/{userId}` holds user email PII and is strictly readable and writable only when `request.auth.uid == userId`. No blanket `isSignedIn()` reads or collection listing on `/users` are permitted.
3. **Verified Identity for Writes**: All write operations (`create`, `update`, `delete`) require `request.auth != null && request.auth.token.email_verified == true`.
4. **Path Variable Hardening**: Every single-document operation validates `{userId}` and `{inspectionId}` against `^[a-zA-Z0-9_\-]+$` with maximum length 128.
5. **Immutable Provenance & Temporal Integrity**: `userId`, `createdAt`, `analyzedAt`, `classification`, `findings`, and AI analysis payloads cannot be forged or retroactively altered on update. `createdAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on create and update.
6. **Action-Based Updates & Terminal State Locking**: Clients may only execute two explicit update actions on an active (`status == 'completed'`) inspection:
   - Update field notes (`affectedKeys().hasOnly(['userNotes', 'updatedAt'])`)
   - Archive inspection (`affectedKeys().hasOnly(['status', 'updatedAt'])`, transitioning `'completed' -> 'archived'`)
   Once `status == 'archived'`, no further updates are permitted.
7. **Volumetric & Array Boundaries**: Every string and array enforces explicit `.size()` caps matching `firebase-blueprint.json` verbatim (`imageThumbnail <= 140000`, `findings.size() <= 20`, `recommendedNextSteps.size() <= 12`, `limitations.size() <= 12`).

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Collection | Malicious Payload / Operation | Expected Result |
|---|---|---|---|---|
| 1 | **Identity Spoofing on Create** | `/inspections/{id}` | `{ userId: "victim-uid", ...validFields }` sent by `attacker-uid` | `PERMISSION_DENIED` |
| 2 | **Unverified Email Write** | `/inspections/{id}` | Valid payload sent with `auth.token.email_verified = false` | `PERMISSION_DENIED` |
| 3 | **Shadow / Ghost Field Injection** | `/inspections/{id}` | Valid create payload plus `{ isAdmin: true }` or `{ verifiedSafe: true }` | `PERMISSION_DENIED` |
| 4 | **PII Cross-User Read** | `/users/victim-uid` | `get` request by `attacker-uid` | `PERMISSION_DENIED` |
| 5 | **Blanket User Enumeration** | `/users` | `list` query by any authenticated user | `PERMISSION_DENIED` |
| 6 | **Unfiltered Inspection Scraping** | `/inspections` | `list` query without `where('userId', '==', auth.uid)` | `PERMISSION_DENIED` |
| 7 | **Path ID Poisoning** | `/inspections/bad$id!...` | Document create/get with invalid characters or >128 char ID | `PERMISSION_DENIED` |
| 8 | **Timestamp Backdating** | `/inspections/{id}` | Create with client-forged `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` | `PERMISSION_DENIED` |
| 9 | **AI Finding Tampering on Update** | `/inspections/{id}` | Owner updates `{ classification: "GREEN", overallAssessment: "Guaranteed safe" }` | `PERMISSION_DENIED` |
| 10 | **Value Poisoning on Allowed Update Field** | `/inspections/{id}` | Owner updates `{ userNotes: 12345, updatedAt: request.time }` or 5,000-char `userNotes` | `PERMISSION_DENIED` |
| 11 | **Terminal State Mutation** | `/inspections/{id}` | Owner tries to update `userNotes` or revert `status` after `status == 'archived'` | `PERMISSION_DENIED` |
| 12 | **Array & Thumbnail Resource Exhaustion** | `/inspections/{id}` | Create with `findings` of length 50 or `imageThumbnail` exceeding 140,000 chars | `PERMISSION_DENIED` |
