---
id: "008"
title: "Maiden / Former Names & Name Aliases"
status: implemented
lane: full
created: "2026-12-17"
updated: "2026-12-17"
pr: ""
---

# Spec 008: Maiden / Former Names & Name Aliases

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/DESIGN.md`, `docs/COMPETITIVE_BENCHMARK.md`, and `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** Household members who changed their name through marriage, divorce, or legal name change frequently have separate data-broker listings under a maiden or former name, or current listings corroborated by broker-displayed "Also Known As" (`extra.aliases`) lines. Today `PersonRecord`, `PiiProfile`, `scoreCandidate()`, `runRemoval()`, and the Web UI only support a single `firstName` + `lastName`, causing real maiden-name profiles to be missed entirely.
- **Outcome:** Members can store encrypted `formerNames` (maiden surnames or full former names/aliases). Name-based broker searches query both the current legal name and bounded former-name variants under strict PII minimization and throttling; local confidence scoring matches against both `observedName` and broker-returned `extra.aliases` without inflating scores or triggering false positives; email letters never disclose unused former names; and Tier 1 MCP remains strictly PII-free.

## Non-Goals

- Automatically guessing nicknames or phonetic Soundex variants outside what the user explicitly enters (existing 3-char first-name prefix logic remains unchanged).
- Disclosing `formerNames` to non-public registry (Tier B) brokers by default, or to Tier A brokers whose matched listing was found under the person's current name.
- Exceeding broker rate limits or bypassing `BrokerThrottler` cooldowns for secondary searches.
- Adding a separate `maidenName` column when a unified `formerNames: string[]` array cleanly supports maiden surnames (`"Smith"`), hyphenated names (`"Smith-Jones"`), and full former names (`"Jane Smith"`).

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved

## Acceptance Criteria

- **AC-1:** (Encrypted Schema & Validation) WHEN a household member is created or edited with `formerNames`, THE SYSTEM SHALL persist `formerNames` inside the encrypted household store (default `[]`), trim/deduplicate entries case-insensitively, reject control characters or oversized entries (>120 chars or >10 entries) with validation errors that never echo raw input, and propagate `formerNames` into `personToPiiProfile()`.
- **AC-2:** (Name Variant Parsing & Local Scoring Without Inflation) WHEN `scoreCandidate()` evaluates a broker candidate for a profile with `formerNames`, THE SYSTEM SHALL match `candidate.observedName` against both the primary name and parsed former-name variants (supporting both single-token maiden surnames like `"Smith"` expanded with the primary `firstName` and multi-token full former names like `"Jenny Smith"`), SHALL also check broker-returned `candidate.extra.aliases` for corroboration, SHALL cap total name weight at `0.3` and alias corroboration at `0.15` (awarded at most once even with duplicate entries), SHALL reject wrong-entity near-misses (same maiden surname + different first name), and SHALL expose `matchedName` on `MatchScoreResult` when matched via a former name.
- **AC-3:** (Minimal Secondary Broker Search & Throttler Respect) WHEN `runRemoval()` runs against a name-based search adapter (`searchFields` includes `lastName`) for a profile with `formerNames`, THE SYSTEM SHALL run bounded secondary searches (at most 3 unique former-name variants) sending strictly the adapter's minimal `searchFields` with only `firstName`/`lastName` substituted, SHALL route each secondary call through `BrokerThrottler.beforeRequest()` and honor `AbortSignal`, SHALL stop remaining secondary queries immediately if a secondary query hits `SearchBlockedError` (preserving already-collected primary candidates), SHALL deduplicate candidates by `candidateId` / normalized `profileUrl`, and SHALL truthfully reflect queried names in `requestDisclosure`.
- **AC-4:** (Zero-Leak Email Letter Minimization) WHEN `draftRemovalEmail()` drafts a Tier A letter for a listing matched under the member's primary name, THE SYSTEM SHALL NOT include any `formerNames` in the letter body or disclosure; WHEN the listing matched under a former name (`match.matchedName` is set), THE SYSTEM SHALL reference only that specific matched listing name (`listed on your site as <matchedName>`) and record `matchedFormerName` in `fieldsIncluded`; WHEN `draftRegistryDeletionEmail()` drafts a Tier B letter, THE SYSTEM SHALL omit `formerNames` by default unless `includeFormerNames: true` is explicitly passed.
- **AC-5:** (Tier 1 MCP & Audit Log Privacy Boundary) WHEN `optoutos_get_dashboard_summary` or `.runs.jsonl` records results for a member with `formerNames`, THE SYSTEM SHALL NOT leak any `formerNames` value into MCP outputs or plaintext run-log entries.
- **AC-6:** (Web API & Accessible Zero-`innerHTML` UI) WHEN using the Web UI Person add/edit modal and Review Modal, THE SYSTEM SHALL accept, persist, and reload `formerNames` via `POST /api/people` and `PATCH /api/people/:id` (with `400` validation errors on invalid payloads and `401`/`423` fail-closed auth/lock boundaries), display a plain-language "Maiden / Former Names & Aliases" input, surface `Matched via former name` badges in candidate review without `innerHTML`, and pass live Playwright Chromium E2E verification.

## Boundaries & Failure Modes

- **Pre-conditions:** Vault unlocked for household CRUD and search runs; existing encrypted vault files without `formerNames` load cleanly via `.default([])` backward compatibility.
- **Post-conditions:** `formerNames` survives encrypted store save/reload round-trip; broker run history preserves sibling fields (`emailRequest`, `lastRunAt`, `lastStatus`).
- **Failure / undefined cases:** Control characters (`\n`, `\r`, `\0`) in `formerNames`, >10 entries, >120-char entry, empty/whitespace-only entries, duplicate case variants (`["Smith", "smith"]`), non-string array elements in JSON body, primary search rate-limited/blocked (0 secondary queries sent), secondary search hits 429/CAPTCHA (stops further secondary queries, keeps primary candidates), phone-only adapter (`searchFields: ["phones"]` runs 0 secondary name searches), locked vault during save (`423`).

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `packages/core/src/pii.ts` — add optional `formerNames` to `PiiProfileSchema`.
  - `packages/core/src/people/types.ts` — add validated `formerNames` field to `PersonRecordSchema` (backward-compatible default `[]`, control-char & bounds checks).
  - `packages/core/src/people/person-commands.ts` — normalize/dedupe `formerNames` in `addPerson()`, `editPerson()`, and `personToPiiProfile()`.
  - `packages/core/src/brokers/matching.ts` — add `parseNameVariants()`, former-name & `extra.aliases` scoring with strict anti-inflation caps, and `matchedName` on `MatchScoreResult`.
  - `packages/core/src/brokers/engine.ts` — bounded secondary former-name search loop with throttler, abort, `SearchBlockedError` fail-stop, candidate dedupe, and truthful `requestDisclosure`.
  - `packages/core/src/email/letter-generator.ts` — conditional `matchedFormerName` inclusion in `draftRemovalEmail()` and opt-in `includeFormerNames` in `draftRegistryDeletionEmail()`.
  - `packages/core/src/index.ts` — export `parseNameVariants` and `NameVariant` type.
  - `apps/web/src/server.ts` — accept/validate `formerNames` on `POST /api/people` & `PATCH /api/people/:id`; pass `includeFormerNames` opt-in on registry drafts if requested.
  - `apps/web/public/index.html` & `apps/web/public/app.js` — Person modal "Maiden / Former Names & Aliases" input, member badge, and Review Modal `Matched via former name` callout (zero `innerHTML`).
  - `docs/COMPETITIVE_BENCHMARK.md`, `docs/ROADMAP.md`, `README.md` — sync status after verification.
- **Ordered TDD slices:**
  1. Schema + `person-commands` + vault round-trip tests (AC-1).
  2. `parseNameVariants()` + `scoreCandidate()` positive, alias-corroboration, anti-inflation, and wrong-entity negative tests (AC-2).
  3. `runRemoval()` secondary search, dedupe, throttler, phone-only skip, and `SearchBlockedError` stop tests (AC-3).
  4. `draftRemovalEmail()` + `draftRegistryDeletionEmail()` PII-minimization tests (AC-4).
  5. MCP `assertNoPiiLeak` + `.runs.jsonl` leak regression test (AC-5).
  6. Web route tests + Web UI modal/review updates + live Playwright E2E smoke test (AC-6).

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/people/person-commands.test.ts` | Real `LocalEncryptedFileStore` temp vault save/reload round-trip + adversarial control-char / bounds rejection |
| AC-2 | `packages/core/src/matching.test.ts` | Positive maiden-surname & full former-name matches, `extra.aliases` corroboration, duplicate anti-inflation assertion, and high-similarity wrong-entity rejection |
| AC-3 | `packages/core/src/engine.test.ts` | Multi-variant search deduplication, `BrokerThrottler` call count, `SearchBlockedError` partial-preservation, phone-only skip, and `requestDisclosure` verification |
| AC-4 | `packages/core/src/email/letter-generator.test.ts` | Tier A primary-name zero-leak check, Tier A former-name listing reference check, Tier B default-omit & explicit opt-in checks |
| AC-5 | `packages/core/src/mcp/server.test.ts` | Real encrypted temp store + `assertNoPiiLeak` over serialized MCP tool responses and `.runs.jsonl` |
| AC-6 | `apps/web/src/people-routes.test.ts` | Live `buildServer` HTTP round-trip (`POST`/`PATCH`/`400`/`423`) + live headless Playwright Chromium E2E against `apps/web/dist/cli.js` |
