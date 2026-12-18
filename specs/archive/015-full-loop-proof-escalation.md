---
id: "015"
title: "Full-Loop Verification, Proof Artifacts, Cascade Suppression, & Escalation"
status: implemented
lane: full
created: 2026-12-17
updated: 2026-12-17
---

# Spec 015: Full-Loop Verification, Proof Artifacts, Cascade Suppression, & Escalation

## Problem & Outcome

After submitting an opt-out form or compliance email, data brokers frequently claim removal without deleting the profile, quietly re-list records 30–180 days later, require clicking an emailed confirmation link, or operate multiple sister brands behind one parent suppression portal. Previously, Abrogare treated `emailRequest.state === "done_claimed"` as resolved without live re-scan verification, had no encrypted before/after proof archive, no domain-bound confirmation-link safety verifier, no parent-company cascade suppression planner, no printable HTML/PDF regulator complaint packet, and no zero-PII household progress digest.

This spec closes the full verification and escalation loop across `@abrogare/core`, `@abrogare/web`, and Tier 1 MCP:

1. **Automated Re-Scan Verification (`verified_gone` / `reappeared` / `still_listed`):** Every live search run compares current eligible candidates against prior removal claims and transitions `brokerRunHistory[brokerId].verification` automatically, surfacing `reappeared` (critical) and `still_listed` (high) alerts in the "Needs You" inbox even if the broker claimed `done_claimed`.
2. **Domain-Bound IMAPS Confirmation-Link Verification:** Extracts HTTPS confirmation links from broker replies with strict SSRF, private-IP, credential-in-URL, and registrable-domain binding checks (auto-click disabled by default; untrusted foreign domains fail closed).
3. **Encrypted Before/After Proof Artifacts:** Encrypts before/after removal proof buffers (screenshots + metadata) with AES-256-GCM + AAD bound to `personId:brokerId:kind` and SHA-256 integrity verification; zero plaintext proof files touch disk.
4. **Parent-Company Cascade Suppression Planner:** Uses verified `sharedPortalFamily` metadata to preview and apply suppression coverage across sister brands (e.g., PeopleConnect, BeenVerified, MT Alley) while keeping each sister brand re-scan verifiable.
5. **Printable Regulator Complaint HTML/PDF Packet & Zero-PII Digest:** Adds `?format=html` standalone zero-CDN regulator complaint packets (state AG / CA CPPA + FTC guidance + verification proof digest) and a strictly zero-PII household progress digest (`GET /api/digest` and MCP `abrogare_get_progress_digest`).

## Non-Goals

- Automatically clicking untrusted or third-party-tracker email links without domain verification or explicit user action.
- Auto-filing complaints to government regulator portals over headless browsers (packets are generated locally for user submission).
- Storing unencrypted screenshots or unredacted PII outside the AES-256-GCM encrypted store.
- Paid CAPTCHA solving, cloud OCR, cloud LLMs, or external telemetry.

## Invariants Checked

- **Zero-PII Boundary:** `buildZeroPiiProgressDigest()` and `abrogare_get_progress_digest` MUST pass `assertMcpPayloadIsPiiFree()` for any household (no names, emails, addresses, phones, DOBs, or profile URLs).
- **Fail-Closed Confirmation Links:** Non-HTTPS, credentialed, IP-literal, RFC1918/loopback/local, or cross-domain URLs MUST be marked `domainTrusted: false` and rejected by `clickVerifiedConfirmationLink()`.
- **Encrypted Proof Integrity:** `decryptProofArtifact()` MUST reject tampered ciphertext, wrong passphrase/key, mismatched AAD (`personId`/`brokerId`/`kind`), or SHA-256 mismatch.
- **No False Resolution:** A broker marked `reappeared` or `still_listed` MUST NEVER be counted as `removedOrClear` in dashboard summaries, even when `emailRequest.state === "done_claimed"`.
- **XSS & CSP Safety:** `renderRegulatorComplaintHtml()` MUST HTML-escape all dynamic strings and serve with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'` and `X-Content-Type-Options: nosniff`.

## Acceptance Criteria

- **AC-1:** `evaluateRemovalVerification()` SHALL transition prior `submitted`/`done_claimed`/`verified_gone` runs with 0 eligible matches to `verified_gone`, prior `verified_gone` with eligible matches to `reappeared` (incrementing `reappearanceCount`), and prior `done_claimed` with eligible matches to `still_listed`, and `runBrokersForPerson()` SHALL persist these transitions automatically.
- **AC-2:** `buildHouseholdDashboardSummary()` SHALL surface `reappeared` (severity `critical`) and `still_listed` (severity `high`) items in `needsYou` and SHALL exclude them from `removedOrClear` even if `emailRequest.state === "done_claimed"`.
- **AC-3:** `extractConfirmationLinks()` and `clickVerifiedConfirmationLink()` SHALL enforce strict HTTPS-only, public-host (SSRF-safe), and registrable-domain matching against the broker's `origin`/`optOutUrl`/`sharedPortalFamily.portalUrl`, refusing untrusted domains and keeping automatic link confirmation disabled by default.
- **AC-4:** `encryptProofArtifact()` and `decryptProofArtifact()` SHALL encrypt proof payloads with AES-256-GCM + AAD (`personId:brokerId:kind`), enforce a 2 MiB size limit, and verify SHA-256 digests on decryption while failing closed on tampering or AAD mismatch.
- **AC-5:** `planCascadeSuppression()` and `applyCascadeSuppression()` SHALL discover covered sister brokers from `sharedPortalFamily`, exclude user-excluded brokers, and record `cascade_covered` verification state without overwriting stronger states (`verified_gone`, `reappeared`, `still_listed`).
- **AC-6:** `renderRegulatorComplaintHtml()` SHALL produce a standalone, zero-CDN, HTML-escaped printable complaint packet including statutory deadlines, FTC companion filing guidance, and optional verification proof digest, served via `GET /api/people/:id/brokers/:brokerId/complaint-packet?format=html` with strict CSP headers.
- **AC-7:** `buildZeroPiiProgressDigest()` SHALL produce zero-PII JSON + Markdown household digests verified by `assertMcpPayloadIsPiiFree()`, exposed via `GET /api/digest` and Tier 1 MCP tool `abrogare_get_progress_digest`.

## Verification

| AC | Test File / Command | Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/verification/verification.test.ts` | State machine transitions (`verified_gone`, `reappeared`, `still_listed`) + `runBrokersForPerson()` persistence verified |
| AC-2 | `packages/core/src/verification/verification.test.ts` | Dashboard inbox surfaces `reappeared` (`critical`) & `still_listed` (`high`) and excludes them from `removedOrClear` |
| AC-3 | `packages/core/src/verification/verification.test.ts` | HTTPS-only, private-IP SSRF rejection, cross-domain rejection, and safe domain-bound click verified |
| AC-4 | `packages/core/src/verification/verification.test.ts` | AES-256-GCM round-trip, 2 MiB cap, AAD tamper failure, and SHA-256 integrity verified |
| AC-5 | `packages/core/src/verification/verification.test.ts` | Parent-company cascade planning, exclusions, and non-clobbering state updates verified |
| AC-6 | `packages/core/src/verification/verification.test.ts`, `apps/web/src/spec-015-routes.test.ts` | Escaped standalone HTML complaint packet, FTC/state blocks, and CSP/`nosniff` headers verified |
| AC-7 | `packages/core/src/verification/verification.test.ts`, `apps/web/src/spec-015-routes.test.ts` | Zero-PII digest passes `assertMcpPayloadIsPiiFree()` across web API and Tier 1 MCP |
