---
id: "011"
title: "Anti-Enrichment and Observed-Only Disclosure Gate"
status: implemented
lane: full
created: "2026-12-17"
updated: "2026-12-17"
pr: "https://github.com/abrogare/abrogare/pull/98"
---

# Spec 011: Anti-Enrichment and Observed-Only Disclosure Gate

## Problem & Outcome

- **Problem:** Abrogare promises never to send more personal data than a data broker already has and never to correct or enrich inaccurate broker records. Prior to Spec 011, `draftRemovalEmail()` and `draftFollowUpEmail()` unconditionally appended the vault's current `person.addresses[0]` city/state (and inferred state-specific statutes from vault state) and current legal `firstName`/`lastName` even when a Tier A broker listing displayed an outdated city/state, no location, a misspelled name, a maiden/former name, or no name at all. In addition, `engine.ts` auto-paired stored `formerNames` with the current `addresses[0]` city/state on search, form adapters received raw vault fields rather than strictly observed values, follow-up emails were not bound to a persisted listing target across restarts, and no static CI harness prevented future edits from bypassing `runRemoval()` or `email-service.ts`.
- **Outcome:** Tier A removal emails, persisted-target follow-ups, and web-form opt-out payloads are derived structurally from broker-observed `SearchCandidate` fields (`ObservedRemovalTarget` and `buildObservedFormProfile`) rather than raw `PiiProfile`, guarded at runtime by two-pass `assertAntiEnrichmentBoundary()`, verified by divergent-canary and adversarial-review TDD suites across core and web HTTP routes, and guarded by deterministic static sensors in `architecture-harness.test.ts` and `AGENTS.md`.

## Non-Goals

- Enabling live automated submission (`dryRun = false`) on CAPTCHA-gated Tier A web forms (reCAPTCHA v2 local solving is queued separately as Spec 012 / Issue `#12`).
- Removing Tier B / custom non-public registry deletion emails (which remain explicit manual opt-in only, never automated).
- Rewriting broker HTML parsers or adding new broker adapters.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns)
- [x] Anti-enrichment / observed-only disclosure gate (Tier A removals never leak unobserved vault fields, correct broker typos, infer current state of residence into default legal statutes, or link former names to current legal names)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved

## Acceptance Criteria

- **AC-1:** WHEN drafting a Tier A initial deletion email (`draftRemovalEmail`), THE SYSTEM SHALL construct the listing identity via `buildObservedRemovalTarget(candidate, replyAlias)` (without reading `PiiProfile` for listing name, location, or default jurisdiction), using strictly `candidate.observedName` (falling back to verified `matchedFormerName` only, or a nameless reference when absent) and `candidate.observedCity`/`candidate.observedState` (omitting location completely if unobserved), and SHALL NOT include the vault's current `person.addresses[0]`, current state statute inference, or current legal name when they differ from the broker's observed listing.
- **AC-2:** WHEN drafting a Tier A follow-up email (`draftFollowUpEmail` for `refuse_id`, `overdue_reminder`, or `final_notice`), THE SYSTEM SHALL bind to the persisted `BrokerEmailRequest.observedTarget` (surviving restarts/vault locks across both preview and SMTP routes) and identify the listing solely by `profileUrl`, request reference, and broker-observed metadata, and SHALL NOT inject `person.addresses[0]` or vault legal names (including `minor_child` / `authorized_adult` roles) into the subject, body, or `mailto:` URI.
- **AC-3:** IF any outbound Tier A email draft (`subject + body + mailtoUrl`, including URI-decoded text) contains a vault-only fact not visibly observed on the matched `SearchCandidate` (such as unobserved city/state, street, ZIP, DOB formats, boundary-checked phones, `middleName`, `relatives`, unused `formerNames`, real vault email when an alias is active, or legal name on a former-name/nameless listing), THEN THE SYSTEM SHALL throw `AntiEnrichmentViolationError` via `assertAntiEnrichmentBoundary()` without false-positiving on ordinary English words (`May`, `State`, `Privacy`) in static boilerplate prose.
- **AC-4:** IF a Tier A adapter's `requiredFields` demands PII fields not observed on the matched `SearchCandidate` (requiring >=2 observed name tokens and full observed street/city/state/ZIP for `"addresses"`), THEN `runRemoval()` SHALL fail closed with `status: "requires_extra_data_approval"`, `transport: "none"`, 0 opt-out bytes transmitted, and `unobservedFieldsDemanded`, unless unlocked for a single broker + explicit `candidateId` (`allowExtraFields: true`); without that unlock, `runRemoval()` SHALL pass strictly `buildObservedFormProfile(candidate, replyContact)` (never current vault street/ZIP/phone/name) to `adapter.optOut()`.
- **AC-5:** WHEN running Tier A searches in `engine.ts`, THE SYSTEM SHALL enforce a runtime `SEARCH_FIELDS_ALLOWLIST` (`["firstName", "lastName", "addresses"]`), strip `street` and `zip` via `buildMinimizedSearchProfile()` before calling `adapter.search()`, omit `addresses` automatically on all secondary `formerNames` searches, and honor the persisted `strictNameOnlySearch` setting (`ABROGARE_STRICT_NAME_ONLY_SEARCH` / Web UI Settings toggle, default `false`) across Web, Scheduler, and MCP `abrogare_check_people`.
- **AC-6:** WHEN running `npm run verify`, `packages/core/src/architecture-harness.test.ts` (`AC-11`) SHALL deterministically enforce static CI tripwires for: (a) `.optOut(` / `["optOut"]` allowed only in `engine.ts`, (b) `sendSmtpEmail(` allowed only in `email-service.ts`/`smtp-transport.ts`, (c) every registered adapter obeying `SEARCH_FIELDS_ALLOWLIST`, (d) zero forbidden telemetry/paid-CAPTCHA domains and allowlisted network transport imports/calls across `packages/core/src`, `apps/web/src`, and browser `apps/web/public/*.js`, and (e) `AGENTS.md` documenting the Anti-Enrichment invariant.
- **AC-7:** WHEN all `AC-1`–`AC-6` tests, adversarial review fixes, and `npm run verify` pass, THE SYSTEM SHALL update `README.md`, `docs/DESIGN.md`, `docs/ROADMAP.md`, and the GitHub Wiki so all anti-enrichment claims match verified code behavior literally.

## Adversarial Review Findings Resolved Before PR #98

A fresh-context adversarial review (`deep`) flagged 5 critical, 3 medium, and 1 low finding — all resolved and covered by regression tests before opening PR #98:
1. Form gate previously passed raw vault `removalProfile` once field presence cleared; replaced with `buildObservedFormProfile()` + full 4-part address check (`observedStreet/City/State/Zip`) + observed-only name splits on `usphonebook.ts` and `advancedbackgroundchecks.ts`.
2. Nameless Tier A candidates and post-restart `minor_child` / `authorized_adult` follow-ups could fall back to vault legal names; removed all Tier A vault name fallbacks and enforced legal-name boundary checks even when `observedName` is empty.
3. Single-word scanning on static letter prose could false-positive on real names like `"May"`, `"State"`, or `"Privacy"`, substring matching confused `"York"` inside `"New York"`, and default Tier A jurisdiction inference read vault `addresses[0].state`; split `assertAntiEnrichmentBoundary()` into two passes (unstripped high-specificity scan + dynamic-slot single-word scan with exact normalized city equality) and restricted default Tier A jurisdiction inference strictly to `observedState` (falling back to `"us-general"`).
4. Follow-ups were not bound to the original listing across restarts; persisted `observedTarget` inside encrypted `BrokerEmailRequest` on both SMTP send and `mark_sent`, rejected arbitrary preview `profileUrl` overrides, and used the actual request reference for legacy records.
5. `allowExtraFields: true` was previously blocked unconditionally inside `thatsthem.ts` and lacked single-listing binding; consolidated the authoritative gate in `engine.ts`, required explicit `candidateId` (and single broker on `POST /api/people/:id/runs`), and fixed `requestDisclosure` on blocked results.
6. Stripped `street` and `zip` in `buildMinimizedSearchProfile()`, wired `strictNameOnlySearch` into MCP `abrogare_check_people`, failed closed on alias build errors in preview routes while preserving stored aliases, hardened AC-11 static checks (`globalThis.fetch`, `node:http(s)`/`undici` imports, `["optOut"]`, and `apps/web/public/*.js`), and derived `buildObservedDisclosure()` accurately from rendered fields.

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/brokers/anti-enrichment.test.ts` | Divergent canary profile (misspelled name, stale city, maiden name, nameless listing, California vault vs. NY listing, ordinary-word real names) |
| AC-2 | `packages/core/src/brokers/anti-enrichment.test.ts`, `apps/web/src/email-routes.test.ts` | All 3 follow-up kinds (`refuse_id`, `overdue_reminder`, `final_notice`), all authorization roles, and full simulated server restart proving persisted `observedTarget` binding |
| AC-3 | `packages/core/src/brokers/anti-enrichment.test.ts` | Leak injection into email body, subject, percent-encoded `mailto:` URI, nameless candidates, and `"York"` vs. `"New York"` |
| AC-4 | `packages/core/src/brokers/anti-enrichment.test.ts`, `apps/web/src/email-routes.test.ts` | Instrumented mock `Page` on `ThatsThemAdapter`, `AdvancedBackgroundChecksAdapter`, `UsPhonebookAdapter`, and negative-match zero-transmission across all 16 `ALL_ADAPTERS` + HTTP `400` on unbound `allowExtraFields` |
| AC-5 | `packages/core/src/brokers/anti-enrichment.test.ts`, `apps/web/src/settings-routes.test.ts` | Allowlist check + `describeSearchRequest` canary scan across all 16 adapters, `street`/`zip` stripping, secondary name-only search verification, and persisted `strictNameOnlySearch` HTTP + UI test |
| AC-6 | `packages/core/src/architecture-harness.test.ts` | Deterministic static scan across `packages/core/src`, `apps/web/src`, and `apps/web/public/*.js` + synthetic violation fixtures run in `npm run verify` & CI |
| AC-7 | `packages/core/src/spec-harness.test.ts` | Full `npm run verify` (624 core + 120 web = 744 tests) + fresh-context adversarial review (`deep`) + synced `README.md`, `docs/DESIGN.md`, `docs/ROADMAP.md`, and Wiki |
