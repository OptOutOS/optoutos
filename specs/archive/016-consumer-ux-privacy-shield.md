---
id: "016"
title: "Intuitive Consumer Onboarding, Encrypted Vault Backup/Restore, Zero-PII Calendar Check-Ins, & Privacy Shield"
status: implemented
lane: full
created: 2026-12-17
updated: 2026-12-17
---

# Spec 016: Intuitive Consumer Onboarding, Encrypted Vault Backup/Restore, Zero-PII Calendar Check-Ins, & Privacy Shield

## Problem & Outcome

Even with 47 Tier A adapters, multi-state statutory registries, and automated re-scan verification, non-technical household users still face four practical friction points: knowing which setup steps matter most for their state, safely migrating or backing up their encrypted vault across machines, getting repeating check-in reminders in their preferred calendar app without exposing PII, and closing non-broker privacy gaps (credit freezes, prescreened offers, LexisNexis, Do Not Call, CA DROP).

This spec adds four cohesive consumer-readiness modules across `@abrogare/core` and `@abrogare/web`:

1. **State-First Guided Onboarding Plan (`packages/core/src/onboarding/onboarding-plan.ts`):** Evaluates the household's live state (jurisdiction, California DROP eligibility, email transport readiness, Tier A scan coverage, scheduler status, and backup hygiene) to return a prioritized, step-by-step checklist with `completionPct` and `nextStep`.
2. **Encrypted Cross-Device Vault Backup & Restore (`packages/core/src/onboarding/vault-backup.ts`):** Exports and restores portable `abrogare-vault-backup` v1 files encrypted with OWASP scrypt (`N=32768, r=8, p=1`) + AES-256-GCM + SHA-256 plaintext integrity verification + strict `HouseholdSchema` validation and 10 MiB import cap, supporting `dryRun` preview before replacing vault contents.
3. **Zero-PII Repeating `.ics` Calendar Check-Ins (`packages/core/src/onboarding/calendar-ics.ts`):** Generates RFC 5545 `.ics` calendar feeds with repeating household re-check events and upcoming statutory follow-up milestones containing zero household PII (verified via `assertNoPiiInMcpOutput()`).
4. **Full Privacy Shield Guided Modules (`packages/core/src/onboarding/privacy-shield.ts`):** Curated, clean-room catalog of official `https://` portals for credit freezes (Equifax, Experian, TransUnion, Innovis, ChexSystems), prescreened credit offers (OptOutPrescreen), FTC Do Not Call, LexisNexis Consumer Opt-Out, and California DROP, with encrypted per-household completion tracking (`Household.privacyShieldProgress`).

## Non-Goals

- Hosted/cloud backup storage or account creation (deferred to Spec 017 client-side E2EE sync).
- Automating credit bureau logins or SSN-bearing financial forms over Playwright (users complete bureau freezes directly on official portals).
- Embedding household names, emails, addresses, or profile URLs inside `.ics` calendar files.

## Invariants Checked

- **Zero Plaintext Backup Leakage:** `exportEncryptedVaultBackup()` MUST require a passphrase of at least 12 characters, derive a fresh key via OWASP scrypt with a unique random 32-byte salt and 12-byte GCM IV, and never include plaintext PII in the serialized JSON envelope.
- **Fail-Closed Backup Restore:** `importEncryptedVaultBackup()` MUST reject payloads exceeding 10 MiB, invalid format/version, wrong passphrases, tampered ciphertext/auth tags, SHA-256 mismatches, or payloads failing `HouseholdSchema.parse()`.
- **Zero-PII Calendar Output:** `generateCheckInCalendarIcs()` MUST pass `assertNoPiiInMcpOutput()` against the household and fold/escape all RFC 5545 fields to prevent CRLF injection.
- **Official HTTPS-Only Privacy Shield URLs:** Every module URL in `PRIVACY_SHIELD_MODULES` MUST be a verified `https://` URL with no affiliate/tracking links.

## Acceptance Criteria

- **AC-1:** `buildOnboardingPlan()` SHALL compute deterministic state-first steps (profile setup, California DROP step for CA residents, email automation setup, first Tier A scan, backup & recurring schedule) with accurate `completionPct` and `nextStep`.
- **AC-2:** `exportEncryptedVaultBackup()` and `importEncryptedVaultBackup()` SHALL round-trip full `Household` state under scrypt (`N=32768`) + AES-256-GCM + SHA-256 integrity verification, reject passphrases < 12 chars, reject oversized (> 10 MiB) or tampered payloads, and leak zero PII in the exported envelope.
- **AC-3:** `generateCheckInCalendarIcs()` SHALL produce valid RFC 5545 `VCALENDAR` output with repeating check-in `RRULE` and statutory deadline reminders that contains zero household PII (`assertNoPiiInMcpOutput()` passes) and blocks CRLF header injection.
- **AC-4:** `PRIVACY_SHIELD_MODULES` and `summarizePrivacyShield()` SHALL expose official HTTPS-only non-broker privacy opt-out modules (credit freezes, OptOutPrescreen, FTC Do Not Call, LexisNexis, CA DROP) and persist per-household completion inside `Household.privacyShieldProgress`.
- **AC-5:** Web API routes (`GET /api/onboarding/plan`, `POST /api/backup/export`, `POST /api/backup/restore`, `GET /api/calendar/checkins.ics`, `GET /api/privacy-shield`, `PUT /api/privacy-shield/:moduleId`) SHALL enforce unlocked-vault 423 guards, `Cache-Control: no-store`, and `dryRun` backup preview before restore.
- **AC-6:** `npm run build`, `npm run lint`, `npm run typecheck`, and all `@abrogare/core` + `@abrogare/web` tests (including `architecture-harness.test.ts`, `repo-hygiene.test.ts`, and `spec-harness.test.ts`) SHALL pass cleanly.

## Verification

| AC | Test File / Command | Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/onboarding/onboarding.test.ts` | CA vs non-CA onboarding steps, completion %, and next-step progression verified |
| AC-2 | `packages/core/src/onboarding/onboarding.test.ts` | Encrypted backup round-trip, short passphrase rejection, tamper/wrong-passphrase failure, size cap, and zero-plaintext-PII check verified |
| AC-3 | `packages/core/src/onboarding/onboarding.test.ts` | RFC 5545 `VCALENDAR`/`RRULE` structure, zero-PII boundary (`assertNoPiiInMcpOutput`), and CRLF neutralization verified |
| AC-4 | `packages/core/src/onboarding/onboarding.test.ts` | HTTPS-only Privacy Shield modules, household progress summary, and schema persistence verified |
| AC-5 | `apps/web/src/spec-016-routes.test.ts` | All 6 web routes tested for locked 423, `no-store`, `dryRun` restore preview, live restore, `.ics` export, and shield toggle |
| AC-6 | `packages/core/src/onboarding/onboarding.test.ts` | Full workspace build, lint, typecheck, and all core/web harnesses pass cleanly |
