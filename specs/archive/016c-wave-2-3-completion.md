---
id: "016c"
title: "Wave 2 & 3 Full-Loop Completion: IMAPS Confirmation Links, Encrypted Proof Bundles, Complete Privacy Shield, & Mock-Broker E2E"
status: implemented
lane: full
created: "2026-12-18"
updated: "2026-12-18"
pr: ""
---

# Spec 016c: Wave 2 & 3 Full-Loop Completion

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/VISION.md`, `docs/ROADMAP.md`, and `docs/COMPETITIVE_BENCHMARK.md`.

## Problem & Outcome

- **Problem:** Specs `015`, `016`, and `016b` built most of Waves 2 and 3, but left four concrete end-to-end gaps: (1) IMAPS confirmation-link extraction and domain-bound verification are not wired into `syncBrokerRepliesViaImap()`, `InAppScheduler`, or the Web UI; (2) encrypted before/after Playwright screenshot proofs (`evidence-proof.ts`) have no persistent encrypted proof store, scan-time capture hook, API viewer route, or UI viewer; (3) the Wave 3 Privacy Shield catalog omits search-engine/Maps de-indexing, biometric opt-outs, direct-mail/ad-network opt-outs, Healthcare NPI, state Address Confidentiality Programs, and minor/incapacitated-adult credit freeze letters; and (4) there is no local mock-broker full-loop E2E test proving scan → before-proof → submission → IMAPS confirmation → `verified_gone` after-proof → `reappeared` without touching real brokers with synthetic PII.
- **Outcome:** Waves 2 and 3 are wired 100% end-to-end across `packages/core` and `apps/web`, proven by unit, route, real-Chromium UI E2E, and local mock-broker full-loop tests, with canonical docs synced accurately.

## Non-Goals

- Submitting synthetic PII to real third-party data brokers (live Issues `#8` and `#7` remain opportunistic verification milestones for consenting real listings).
- Automated form submission against Google, Bing, PimEyes, FaceCheck, credit bureaus, or government portals (Privacy Shield modules remain guided official HTTPS checklists + local letter generation).
- Desktop Tauri packaging or cloud E2EE sync (deferred to Spec `017`).

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved

## Acceptance Criteria

- **AC-1:** WHEN `syncBrokerRepliesViaImap()` processes an unseen broker reply with a `ConfirmationLinkTrustPolicy`, THE SYSTEM SHALL extract only domain-trusted `https://` confirmation links into vault-only `emailRequest.pendingConfirmationUrl` (`confirmationLinkStatus: "pending"`), SHALL reject phishing/non-HTTPS/SSRF links, SHALL keep automatic link clicking disabled by default (`confirmLinksAutomatically: false`), and WHEN the user explicitly clicks 1-click verify (`POST /api/people/:id/brokers/:brokerId/confirm-link/execute`) OR opts into `confirmLinksAutomatically: true` in Settings / `InAppScheduler`, THE SYSTEM SHALL verify both pre-navigation and post-redirect domains before marking `confirmationLinkStatus: "confirmed"`.
- **AC-2:** WHEN `runBrokersForPerson()` runs with an `EncryptedProofStore` enabled on a live Playwright page, THE SYSTEM SHALL encrypt captured `before_removal`, `after_verified_gone`, and `reappearance_proof` PNG screenshots via AES-256-GCM + `(personId, brokerId, kind)` AAD using a vault-only `proofKey` (never written plaintext to disk and never exposed in API responses), SHALL persist `proofSha256` on `verification`, and `GET /api/people/:id/brokers/:brokerId/proofs` + `GET /api/people/:id/brokers/:brokerId/proofs/:kind` SHALL fail closed with `423` while locked and serve decrypted bytes with `Content-Security-Policy: default-src 'none'`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`.
- **AC-3:** WHEN a household queries `GET /api/privacy-shield`, THE SYSTEM SHALL expose the complete clean-room Wave 3 catalog of 22 official HTTPS-only modules across credit/banking freezes, search-engine/Maps de-indexing, biometric face-search opt-outs (with explicit ID-redaction caution notes), direct-mail/ad-network opt-outs (with honest `"free"` vs. `"nominal_fee"` cost tagging), specialty bureaus, government portals, and special-circumstance protections (Healthcare NPI, state ACP, minor/incapacitated-adult credit freeze), AND `generateProtectedConsumerFreezeLetter()` / `GET /api/people/:id/minor-freeze-letter` SHALL generate a federal `15 U.S.C. § 1681c-1(j)` freeze letter locally for `minor_child` / `authorized_adult` profiles while failing closed on `self` profiles or invalid bureau names.
- **AC-4:** WHEN the broker Review modal and Settings modal render in `apps/web`, THE SYSTEM SHALL build all new confirmation-link, proof-viewer, cascade-status, and Privacy Shield caution/letter DOM nodes strictly without `innerHTML`/`outerHTML`/`insertAdjacentHTML`, SHALL display accurate cascade sibling counts from `updatedBrokerIds` and `plan.familyName`, and SHALL expose opt-in `confirmLinksAutomatically`, 1-click confirmation-link execution, encrypted proof preview, and Privacy Shield category grouping.
- **AC-5:** WHEN the local mock-broker full-loop E2E test runs against a local HTTP server and isolated temporary encrypted vault with Playwright Chromium, THE SYSTEM SHALL verify the complete lifecycle end-to-end (scan → encrypted `before_removal` PNG proof → match-gated opt-out submission → IMAPS reply with phishing + trusted link → domain-bound confirmation → re-scan `verified_gone` + encrypted `after_verified_gone` PNG proof → `reappeared` + `reappearance_proof` → zero-PII `/api/digest` and CSP-hardened `/proofs/:kind` serving) without contacting any external broker.

## Boundaries & Failure Modes

- **Pre-conditions:** Unlocked encrypted vault (`LocalEncryptedFileStore` or BWS), valid person UUID and broker ID.
- **Post-conditions:** Confirmation-link state, `proofKey`, and `verification.proofSha256` survive full encrypted-vault reload; proof files on disk are opaque AES-256-GCM JSON envelopes with `0o600` permissions; `npm run verify` passes cleanly.
- **Failure / undefined cases:** Locked vault (`423`), path traversal in `personId`/`brokerId`/`kind` (`400`), oversized proof payloads (`> 2 MiB`, rejected), tampered proof ciphertext/AAD/SHA-256 (decryption throws and fails closed), phishing or open-redirect confirmation URLs (blocked with `confirmationLinkStatus: "blocked"`), non-minor person requesting a protected-consumer freeze letter (`400`), and blank/closed Playwright pages during best-effort screenshot capture (run succeeds without aborting).

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `packages/core/src/people/types.ts` — add vault-only confirmation-link fields on `BrokerEmailRequestSchema` and vault-only `proofKey` on `HouseholdSchema`.
  - `packages/core/src/people/settings.ts` — wire `confirmLinksAutomatically` (default `false`) through patch, runtime config, and effective settings.
  - `packages/core/src/email/email-service.ts` — wire `extractConfirmationLinks()` and optional opt-in `autoConfirm` into `syncBrokerRepliesViaImap()`.
  - `packages/core/src/scheduling/in-app-scheduler.ts` — pass broker `ConfirmationLinkTrustPolicy` and opt-in auto-confirm hook into scheduled IMAP sync.
  - `packages/core/src/verification/proof-store.ts` (new) — AES-256-GCM + AAD encrypted proof artifact store with strict path validation and `0o600` atomic writes.
  - `packages/core/src/brokers/run-for-person.ts` — best-effort encrypted before/after/reappearance screenshot capture wired to `EncryptedProofStore`.
  - `packages/core/src/onboarding/privacy-shield.ts` — expand to 22 Wave 3 modules (`cost: "free" | "nominal_fee"`, optional `cautionNote`) + `generateProtectedConsumerFreezeLetter()`.
  - `packages/core/src/index.ts` — export `proof-store.ts` and `generateProtectedConsumerFreezeLetter`.
  - `apps/web/src/server.ts` — wire `confirmLinksAutomatically`, `POST /api/people/:id/brokers/:brokerId/confirm-link/execute`, `GET/POST /api/people/:id/brokers/:brokerId/proofs`, `GET /api/people/:id/brokers/:brokerId/proofs/:kind`, `GET /api/people/:id/minor-freeze-letter`, and scan proof-store wiring.
  - `apps/web/public/index.html`, `apps/web/public/app.js`, `apps/web/public/consumer-ux.js`, `apps/web/public/app.css` — UI wiring (zero `innerHTML`): Settings auto-confirm toggle, Review modal 1-click confirmation-link + encrypted proof viewer + fixed cascade status readout, Privacy Shield new categories + caution notes + minor freeze letter download.
  - `packages/core/src/verification/verification.test.ts`, `packages/core/src/onboarding/onboarding.test.ts`, `packages/core/src/email/email-service.test.ts`, `apps/web/src/wave2-3-e2e.test.ts` (new), `apps/web/src/ui-e2e.test.ts` — TDD tests citing `AC-1`..`AC-5`.
  - `docs/COMPETITIVE_BENCHMARK.md`, `docs/ROADMAP.md`, `docs/VISION.md` — sync status docs.
- **Ordered TDD slices:**
  1. Core types + settings (`confirmLinksAutomatically`, `proofKey`) + `syncBrokerRepliesViaImap()` confirmation-link extraction & opt-in auto-confirm (`AC-1`).
  2. `EncryptedProofStore` + `runBrokersForPerson()` encrypted screenshot capture (`AC-2`).
  3. Complete 22-module Privacy Shield catalog + `generateProtectedConsumerFreezeLetter()` (`AC-3`).
  4. `apps/web` API routes + `InAppScheduler` wiring + Web UI (zero `innerHTML`) + Cascade readout fix (`AC-1`, `AC-2`, `AC-3`, `AC-4`).
  5. Local mock-broker full-loop Playwright E2E test + updated Chromium UI E2E + docs sync (`AC-4`, `AC-5`).

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/email/email-service.test.ts` | Phishing/SSRF/redirect negative tests + real `apps/web/src/wave2-3-e2e.test.ts` route round-trip |
| AC-2 | `packages/core/src/verification/verification.test.ts` | Real temp filesystem AES-256-GCM encrypted proof round-trip + tamper/wrong-key/locked-vault negative checks + `apps/web/src/wave2-3-e2e.test.ts` |
| AC-3 | `packages/core/src/onboarding/onboarding.test.ts` | Real 22-module URL/cost/caution validation + federal minor-freeze letter generation & non-minor fail-closed test + `apps/web/src/wave2-3-e2e.test.ts` |
| AC-4 | `apps/web/src/ui-e2e.test.ts` | Real Hono HTTPS server + headless Playwright Chromium UI E2E + zero-`innerHTML` audit |
| AC-5 | `apps/web/src/wave2-3-e2e.test.ts` | Real local mock-broker HTTP server + Playwright Chromium full-loop scan → before-proof → submit → IMAPS confirm → `verified_gone` after-proof → `reappeared` → zero-PII digest |
