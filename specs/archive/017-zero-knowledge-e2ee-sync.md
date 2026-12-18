---
id: "017"
title: "Free Zero-Knowledge E2EE Sync (BYO Storage) & Ed25519 Signed Catalog Manifest"
status: implemented
lane: full
created: "2026-12-18"
updated: "2026-12-18"
pr: ""
---

# Spec 017: Free Zero-Knowledge E2EE Sync (BYO Storage) & Ed25519 Signed Catalog Manifest

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/DESIGN.md` / `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** Users running Abrogare across multiple personal devices (e.g., a home NAS + laptop) currently rely on manual encrypted backup export/import, and future broker catalog updates require rebuilding the full application image instead of verifying lightweight cryptographically signed catalog manifests.
- **Outcome:** A 100% free, zero-dependency, zero-knowledge E2EE sync subsystem supporting Bring-Your-Own storage (**Local Synced Folder** for Syncthing/iCloud/SMB, **WebDAV** for Nextcloud/Synology/Fastmail, and **S3-Compatible** with pure-TS AWS SigV4 for R2/B2/MinIO/S3) plus an **Ed25519 Signed Catalog Update Manifest** verifier — keeping Abrogare strictly local-first with zero central PII server, zero accounts, and zero paid sync tiers.

## Non-Goals

- Operating a hosted Abrogare cloud sync server or user account system.
- Adding third-party cloud SDKs (`@aws-sdk/*`, WebDAV client packages) or paid sync subscriptions.
- Packaging the native Tauri 2 Rust binary shell in this PR (Rust/Cargo desktop packaging remains a separate follow-up slice once the pure-TS sync and signed-manifest core lands).

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns) — untouched
- [x] Zero real PII or secrets in synced envelope headers, HTTP URLs, logs, `.runs.jsonl`, or API responses (ciphertexts contain opaque AES-256-GCM payloads only; sync credentials stay inside the encrypted vault and are returned masked as booleans only)
- [x] Layering preserved (`packages/core/src/sync/*` holds crypto, merge, transports, and signed-catalog logic; `apps/web` exposes thin authenticated HTTP routes + Settings UI)
- [x] Network egress governance preserved (`packages/core/src/sync/sync-transports.ts` added explicitly to `ALLOWED_NETWORK_EGRESS_FILES` in `architecture-harness.test.ts`; zero telemetry/analytics)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved (`https://` required for remote WebDAV/S3 endpoints in production; loopback-only test override gated explicitly)

## Acceptance Criteria

- **AC-1:** WHEN a household snapshot is sealed with `sealSyncEnvelope()` and opened with `openSyncEnvelope()`, THE SYSTEM SHALL encrypt the payload using AES-256-GCM with OWASP scrypt (`N=32768, r=8, p=1`), bind envelope metadata (`format`, `deviceId`, `revision`, `parentRevision`, `updatedAt`) as GCM Additional Authenticated Data (AAD), emit zero plaintext PII or broker names outside the ciphertext, and fail closed on wrong passphrase or tampered ciphertext/AAD/revision headers.
- **AC-2:** WHEN two devices modify a household concurrently (divergent revisions), THE SYSTEM SHALL detect the conflict before overwriting remote state and, when `mergeHouseholds(local, remote)` is invoked, deterministically union people, relationships, removal records, match decisions, former names, custom brokers, and exclusions without data loss.
- **AC-3:** WHEN syncing against the **Folder** transport (`FolderSyncTransport`), THE SYSTEM SHALL write encrypted envelopes atomically (`0o600` temp file + `fsync` + `rename`), reject path traversal filenames, and round-trip cleanly across push and pull.
- **AC-4:** WHEN syncing against **WebDAV** (`WebDavSyncTransport`) or **S3-Compatible** (`S3SyncTransport` using pure-TS AWS SigV4 `AWS4-HMAC-SHA256`), THE SYSTEM SHALL reject non-`https://` URLs (unless explicitly enabled for loopback tests) and credential-bearing URLs, sign S3 requests with valid SigV4 `Authorization` & `x-amz-content-sha256` headers, and push/pull encrypted envelopes cleanly against real local HTTP test servers.
- **AC-5:** WHEN verifying a broker catalog manifest via `verifySignedCatalogManifest()`, THE SYSTEM SHALL verify the Ed25519 signature over canonical JSON, validate the payload SHA-256 digest and trusted key ID, and fail closed on tampered payloads, untrusted keys, invalid signatures, or version rollbacks (`manifest.version < currentVersion`).
- **AC-6:** WHEN Web UI users configure BYO sync in **Settings** (`PUT /api/settings`, `POST /api/sync/test`, `POST /api/sync/push`, `POST /api/sync/pull`), THE SYSTEM SHALL persist sync credentials exclusively inside the encrypted household vault, never echo raw sync passwords or S3 secret keys in `GET /api/settings` or sync responses, and complete push/pull/conflict-merge flows cleanly through authenticated HTTPS API endpoints with PII-free responses.

## Boundaries & Failure Modes

- **Pre-conditions:** Vault is unlocked (passphrase in RAM) for Web UI sync push/pull; configured sync backend is reachable.
- **Post-conditions:** Remote storage holds strictly opaque AES-256-GCM ciphertext (`abrogare-sync-v1`); local vault updates atomically only after authenticated decryption and `HouseholdSchema.parse()` validation succeed.
- **Failure / undefined cases:** Wrong sync passphrase throws authenticated GCM failure without touching local vault; remote revision > expected `parentRevision` returns structured conflict (`status: "conflict"`) rather than overwriting remote data; untrusted or downgraded catalog manifests throw immediately.

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `packages/core/src/sync/e2ee-envelope.ts` — `sealSyncEnvelope`, `openSyncEnvelope`, `mergeHouseholds`, revision & AAD authentication
  - `packages/core/src/sync/sync-transports.ts` — `FolderSyncTransport`, `WebDavSyncTransport`, `S3SyncTransport` (pure-TS SigV4), `SyncEngine` (`push`, `pull`, `testConnection`), URL/SSRF safety guards
  - `packages/core/src/sync/signed-catalog.ts` — `canonicalizeJson`, `signCatalogManifest`, `verifySignedCatalogManifest` (Node `node:crypto` Ed25519 + anti-rollback)
  - `packages/core/src/sync/index.ts` & `packages/core/src/index.ts` — clean exports
  - `packages/core/src/people/types.ts` & `packages/core/src/people/settings.ts` — vault-stored `SyncSettingsSchema` & masked `EffectiveSyncSettings`
  - `packages/core/src/architecture-harness.test.ts` — allowlist `packages/core/src/sync/sync-transports.ts` in `ALLOWED_NETWORK_EGRESS_FILES`
  - `apps/web/src/server.ts`, `apps/web/public/index.html`, `apps/web/public/app.js` — `/api/sync/{test,push,pull}` endpoints + Settings UI card (zero `innerHTML`)
  - `packages/core/src/sync/sync.test.ts` & `apps/web/src/sync-api.test.ts` — comprehensive tests covering `AC-1..AC-6`
  - `docs/ROADMAP.md` & `docs/DESIGN.md` — document Spec 017 BYO E2EE sync & Ed25519 signed catalog verification
- **Ordered TDD slices:**
  1. Write failing `packages/core/src/sync/sync.test.ts` covering `AC-1..AC-5` (confirm RED).
  2. Implement `packages/core/src/sync/*`, `types.ts`, `settings.ts`, and `architecture-harness.test.ts` allowlist (confirm GREEN).
  3. Write failing `apps/web/src/sync-api.test.ts` covering `AC-6` (confirm RED), then implement Web API routes & Settings UI card (confirm GREEN).
  4. Archive spec to `specs/archive/017-zero-knowledge-e2ee-sync.md`, sync docs, run full `npm run verify`, push branch, and open PR.

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/sync/sync.test.ts` | Live scrypt + AES-256-GCM AAD seal/open + tamper/wrong-passphrase/PII-leak negative tests |
| AC-2 | `packages/core/src/sync/sync.test.ts` | Divergent two-device conflict detection + deterministic `mergeHouseholds()` union tests |
| AC-3 | `packages/core/src/sync/sync.test.ts` | Real filesystem atomic `FolderSyncTransport` push/pull + path-traversal rejection |
| AC-4 | `packages/core/src/sync/sync.test.ts` | Real local HTTP WebDAV & S3 SigV4 verifier servers + non-HTTPS/credential-URL rejection |
| AC-5 | `packages/core/src/sync/sync.test.ts` | Live `node:crypto` Ed25519 keypair sign/verify + tamper/untrusted-key/anti-rollback tests |
| AC-6 | `apps/web/src/sync-api.test.ts` | Real HTTPS Hono server end-to-end settings masking + push/pull/conflict-merge + PII-free response check |
