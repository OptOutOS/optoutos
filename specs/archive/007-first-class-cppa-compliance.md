---
id: "007"
title: "First-Class CPPA & California Delete Act Compliance"
status: implemented
lane: full
created: "2026-12-17"
updated: "2026-12-17"
pr: ""
---

# Spec 007: First-Class CPPA & California Delete Act Compliance

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Archived to `specs/archive/` with `status: implemented` and durable documentation folded into `docs/PRIVACY_COMPLIANCE.md`, `docs/SECURITY_BENCHMARKS.md`, `docs/ROADMAP.md`, and `README.md`.

## Problem & Outcome

- **Problem:** OptOutOS treats CIS Docker Benchmark and DISA ASD STIG as first-class audited matrices (`docs/SECURITY_BENCHMARKS.md`), while California Privacy Protection Agency (CalPrivacy / CPPA), CCPA/CPRA, and Delete Act (SB 362 / AB 883) obligations are partial: letters omit Delete Act cascade/inference/suppression demands and `§ 1798.121` Sensitive PI limits even when CPPA registry disclosures flag them; deadlines track only one 45-day date (missing 10-business-day acknowledgement, 15-business-day opt-out, and AB 883's 30-day DROP cycle effective January 1, 2027); there is no per-person DROP submission/status tracker (`11 CCR §§ 7614, 7620–7621`); and there is no regulator-ready CPPA complaint evidence packet or formal privacy-compliance control matrix.
- **Outcome:** CPPA / CCPA / CPRA / California Delete Act (SB 362 & AB 883) becomes a first-class compliance pillar backed by `docs/PRIVACY_COMPLIANCE.md`, upgraded statutory letter clauses (including automatic `§ 1798.121` Sensitive PI clauses from CPPA registry disclosures), multi-clock statutory milestone calculations, encrypted per-person DROP tracking and `11 CCR §§ 7063 / 7621` authorized-agent permission template generation, downloadable CPPA / regulator enforcement evidence packets, non-PII Tier 1 MCP aggregate compliance visibility, and live Web UI controls.

## Non-Goals

- Do NOT emit `Sec-GPC: 1` or mutate `navigator.globalPrivacyControl` inside stealth Playwright search sessions in this change (changing browser fingerprints against Cloudflare/DataDome requires a separate Lane 0 live anti-bot spike first).
- Do NOT automate logins or submissions to California's DROP portal (`consumer.drop.privacy.ca.gov`) — residency verification under `11 CCR § 7620(a)` is strictly consumer-driven through CPPA.
- Do NOT provide legal advice or misrepresent OptOutOS (local self-hosted open-source software) as a registered commercial data broker or commercial authorized agent.
- Do NOT store household PII in `.runs.jsonl`, MCP Tier 1 responses, server error logs, or tracked repository files.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved

## Acceptance Criteria

- **AC-1:** WHEN drafting a California (`us-ca`) removal or registry deletion letter, THE SYSTEM SHALL cite CCPA/CPRA (`Cal. Civ. Code §§ 1798.105, 1798.120, 1798.130; 11 CCR §§ 7021, 7026`) and the California Delete Act (`Cal. Civ. Code §§ 1798.99.80–1798.99.89; 11 CCR §§ 7612–7621`), explicitly demanding deletion of personal information including inferences, cascade deletion by service providers and contractors, and ongoing suppression against future re-sale or re-sharing.
- **AC-2:** WHEN drafting a California (`us-ca`) deletion letter for a broker whose CPPA registry disclosures flag one or more Sensitive Personal Information categories (`preciseGeolocation`, `reproductiveHealth`, `biometrics`, `govIds`, `accountLogins`, `citizenship`, `union`, `sexualOrientation`, `genderIdentity`, or `minors`), THE SYSTEM SHALL automatically include a Right to Limit Use and Disclosure of Sensitive Personal Information clause (`Cal. Civ. Code § 1798.121; 11 CCR § 7027`) naming the disclosed categories without expanding disclosed user PII and without triggering for non-California residents.
- **AC-3:** WHEN `computeStatutoryDeadlines()` evaluates an outbound request, THE SYSTEM SHALL compute weekday business-day and calendar milestones (`confirmReceiptDueAt` = +10 business days under `11 CCR § 7021(a)`, `optOutDueAt` = +15 business days under `11 CCR § 7026(f)`, `deletionDueAt` = +45 calendar days under `Cal. Civ. Code § 1798.130(a)(2)`, and `extendedDeletionDueAt` = +90 calendar days for `us-ca`), classify overdue milestones deterministically, and compute `getActiveDropCycleDays(now)` as `45` before `2027-01-01T00:00:00.000Z` and `30` on or after `2027-01-01T00:00:00.000Z` (AB 883).
- **AC-4:** WHEN a household member's California DROP tracking (`dropTracking`) or authorized-agent metadata (`authorizedAgentName`, `authorizedAgentEmail`, `authorizedAgentTradeName`, `writtenPermissionSignedAt`) is saved or updated, THE SYSTEM SHALL validate official CPPA DROP status codes (`submitted`, `record_deleted`, `record_opted_out_of_sale`, `record_exempted`, `record_not_found` per `11 CCR § 7614(b)(2)`), compute the 45-day amend/cancel lock date (`11 CCR § 7620(d)`), preserve sibling person fields across encrypted store round-trips, and generate a truthful `11 CCR §§ 7063 / 7621` Authorized Agent written-permission template (never fabricating signatures or perjury attestations).
- **AC-5:** WHEN `buildRegulatorComplaintPacket()` constructs an enforcement evidence packet for a tracked broker email request, THE SYSTEM SHALL produce deterministic structured JSON and Markdown containing request ref, broker legal/DBA name, CPPA Registry ID (when available), statutory citations, sent timestamp, multi-clock milestone status (`OVERDUE` flags), delivery/refusal summary, and regulator filing URL, AND SHALL default to privacy-redacted mode (`includePersonalDetails: false`, omitting consumer PII and raw email/ticket IDs) unless the authenticated user explicitly opts in for filing download.
- **AC-6:** WHEN an authenticated Web UI client calls `PUT /api/people/:id/drop-tracking`, `GET /api/people/:id/authorized-agent-permission`, or `GET /api/people/:id/brokers/:brokerId/complaint-packet`, THE SYSTEM SHALL enforce session auth (`401` unauthenticated) and vault lock (`423` locked), validate inputs fail-closed (`400`), serialize vault writes via `withStoreWriteLock`, set `Cache-Control: no-store`, and return strictly accurate payloads without leaking PII into logs or error messages.
- **AC-7:** WHEN a Tier 1 MCP client calls `optoutos_get_dashboard_summary`, THE SYSTEM SHALL include a strictly non-PII `compliance` aggregate object (`californiaResidentsCount`, `dropSubmittedCount`, `overdueAckCount`, `overdueOptOutCount`, `overdueDeletionCount`, `activeDropCycleDays`) passing `assertNoPiiLeak()`.
- **AC-8:** WHEN a user opens a California household member or broker email workflow in the Web UI, THE SYSTEM SHALL render accessible zero-`innerHTML` controls for the California DROP Tracker (status selector, submitted date, 45-day amend/cancel lock readout, AB 883 30-day cycle notice), live CPPA statutory milestone badges (10bd ack / 15bd opt-out / 45d deletion), one-click Regulator Evidence Packet download, and Authorized Agent `11 CCR § 7063` permission template download, AND `docs/PRIVACY_COMPLIANCE.md` SHALL document the complete CPPA / Delete Act / GDPR / state-law control matrix linked from `docs/SECURITY_BENCHMARKS.md` and `README.md`.

## Boundaries & Failure Modes

- **Pre-conditions:** Unlocked household vault for Web UI routes and encrypted store mutations; existing tracked `BrokerEmailRequest` required before generating a complaint evidence packet (`404` / `400` fail-closed when missing).
- **Post-conditions:** All new `PersonRecord` fields (`dropTracking`, optional `authorizedAgent*` metadata) and `BrokerEmailRequest.jurisdictionId` are optional and backward-compatible with existing v2 encrypted vaults, surviving edit/re-run round-trips intact.
- **Failure / undefined cases:** Invalid DROP status enum, impossible calendar date, or control characters return `400` without echoing unknown keys; requesting a complaint packet when locked returns `423`; requesting a complaint packet for a broker with no sent email request returns `404`; non-California residents fail closed (`400`) on `us-ca` draft/send overrides and new DROP tracking writes.

## Open Questions

None.

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/email/letter-generator.test.ts` | Verified against official CalPrivacy / CPPA `11 CCR §§ 7612–7621` regulatory text |
| AC-2 | `packages/core/src/email/letter-generator.test.ts` | Real bundled 625-broker `packages/core/data/ca-registry-catalog.json` entry with live CPPA sensitive-PI disclosures + non-CA override negative test |
| AC-3 | `packages/core/src/email/cppa-compliance.test.ts` | Boundary clock tests across weekends, year boundary (`2026-12-31` → `2027-01-01` AB 883 flip), and 10bd/15bd/45d/90d transitions |
| AC-4 | `packages/core/src/email/cppa-compliance.test.ts` | Real temp AES-256-GCM encrypted `LocalEncryptedFileStore` save/reload round-trip + invalid-enum, impossible-date, and control-character rejection |
| AC-5 | `packages/core/src/email/cppa-compliance.test.ts` | Default redacted (omitting PII & raw Message-ID/ticket IDs) vs. explicit personal-details filing packet diff |
| AC-6 | `apps/web/src/cppa-routes.test.ts` | Real Hono HTTP route matrix testing `401`, `423`, `400`, `404`, `200`, `Cache-Control: no-store`, and `Content-Disposition` |
| AC-7 | `packages/core/src/mcp/server.test.ts` | Live in-process MCP client calling `optoutos_get_dashboard_summary` + `assertNoPiiLeak()` |
| AC-8 | `apps/web/src/cppa-routes.test.ts` + live headless Playwright Chromium smoke test | Automated UI static/zero-`innerHTML` verification + live Chromium verification against `apps/web/dist/cli.js` (DROP save/reload persistence + `11 CCR § 7063/7621` permission download, 0 console/CSP errors) |
