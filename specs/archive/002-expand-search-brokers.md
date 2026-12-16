---
id: "002"
title: "Expand live search coverage with four new US broker adapters"
status: implemented
lane: full
created: "2026-12-15"
updated: "2026-12-15"
pr: "#71"
---

# Spec 002: Expand Live Search Coverage With Four New US Broker Adapters

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/BROKER_STATUS.md` and `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** Only 6 of the original 12 brokers support live `search()`, and users who have already opted out of those 6 cannot discover remaining listings or run an end-to-end verified email removal (Issue `#8`). Five of the original 12 are dead, court-transferred, account-gated, or flat-blocked.
- **Outcome:** Add four live-verified US people-search broker adapters (`peoplefinders`, `searchpeoplefree`, `truthfinder`, and `instantcheckmate`) with minimal-PII `search()`, verified primary compliance-email metadata for match-gated deletion letters and TLS SMTP/IMAPS transport, shared-family throttling for PeopleConnect brands, and full CLI/Web UI registry exposure (16 registered brokers, 10 live-searchable, 13 with verified compliance emails).

## Non-Goals

- Do NOT automate web-form opt-out submissions, account creation, or login flows on these four brokers (`optOut()` fails closed to `requires_manual_verification`; removal uses the shipped match-gated email deletion path or manual portal links).
- Do NOT add duplicate skin/mirror adapters (`privateeye.com` submits to PeopleFinders; `anywho.com` is Spokeo; `zabasearch.com` and `addresses.com` mirror Intelius; `idcrawl.com` public-records cards link to `tracking.truthfinder.com`).
- Do NOT bundle real scraped person PII in test fixtures; all fixtures SHALL use clearly synthetic names, locations, and identifiers while preserving live-verified DOM structure.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved

## Acceptance Criteria

- **AC-1:** WHEN `PeopleFindersAdapter.search()` is invoked with a minimal profile (`firstName`, `lastName`, and optional `addresses[0]` city/state), THE SYSTEM SHALL construct the canonical `peoplefinders.com/people/` URL without transmitting street address, ZIP, DOB, email, or phone, fall back from city+state to state-only after a jittered pause when city search yields zero records, parse `a.record` cards into `SearchCandidate[]` (extracting stable `candidateId`, `profileUrl`, `observedName`, `observedAgeRange`, `observedCity`, `observedState`, `observedRelatives`, and alias/prior-city metadata without fabricating missing fields), and expose verified compliance contact `customercare@peoplefinders.com` (`PeopleFinders, LLC`).
- **AC-2:** WHEN `SearchPeopleFreeAdapter.search()` is invoked with a minimal profile, THE SYSTEM SHALL construct the canonical `searchpeoplefree.com/find/` URL using only name plus optional state/city, parse `article` person cards into `SearchCandidate[]` (extracting `candidateId`, `profileUrl`, `observedName`, `observedAgeRange`, `observedCity`, `observedState`, `observedRelatives`, and prior-location metadata while ignoring non-person articles), automatically fall back to configured `FLARESOLVERR_URL` if direct Playwright hits a Cloudflare/403 challenge, fail closed with `SearchBlockedError` when blocked without a solver, and expose verified compliance contact `support@searchpeoplefree.com` (`SearchPeopleFREE`).
- **AC-3:** WHEN `TruthFinderAdapter.search()` is invoked with a minimal profile, THE SYSTEM SHALL construct the canonical `truthfinder.com/people-search/` URL using only name plus optional 2-letter state code, treat HTTP 404 empty-directory responses as `[]` rather than an error, parse `article.rg-result-card` entries into `SearchCandidate[]` (extracting `data-report-id` / CTA `pid` as `candidateId`, `profileUrl`, `observedName`, `observedAgeRange`, `observedCity`, `observedState`, and non-self `observedRelatives`), and expose verified compliance contact `privacy@truthfinder.com` (`TruthFinder, LLC`) plus `PeopleConnect Suppression Center` shared-portal metadata.
- **AC-4:** WHEN `InstantCheckmateAdapter.search()` is invoked with a minimal profile, THE SYSTEM SHALL construct the canonical `instantcheckmate.com/people/` URL using only name plus optional 2-letter state code, treat HTTP 404 empty-directory responses as `[]` rather than an error, parse `article.rgv2-result` entries into `SearchCandidate[]` (extracting `data-report-id` as `candidateId`, `profileUrl`, `observedName`, `observedAgeRange`, `observedCity`, `observedState`, non-self `observedRelatives`, and alias metadata), and expose verified compliance contact `privacy@instantcheckmate.com` (`Instant Checkmate, LLC`) plus `PeopleConnect Suppression Center` shared-portal metadata.
- **AC-5:** IF any of the four adapters encounters HTTP 429 or explicit rate-limit text during `search()`, THEN THE SYSTEM SHALL throw `SearchBlockedError("WAF_RATE_LIMITED", ...)` so the throttler circuit breaker cools down the broker family; IF any encounters HTTP 403 or an anti-bot marker without a working fallback, THEN THE SYSTEM SHALL throw `SearchBlockedError("ANTIBOT_BLOCKED", ...)` instead of returning a false empty list; AND calling `optOut()` on any of the four adapters SHALL fail closed with `status: "requires_manual_verification"` and zero PII in `evidence`.
- **AC-6:** WHEN `listBrokerIds()`, `getBrokerAdapter()`, and `resolveThrottleFamilyKey()` are queried, THE SYSTEM SHALL expose all four new adapters in `packages/core/src/brokers/registry.ts` and `packages/core/src/index.ts`, group `intelius`, `truthfinder`, and `instantcheckmate` into one shared PeopleConnect throttle family (`family:peopleconnect`), keep `peoplefinders` and `searchpeoplefree` in independent throttle buckets, and allowlist only their four verified public compliance emails in `packages/core/src/repo-hygiene.test.ts`.
- **AC-7:** WHEN `npm run verify` runs and all four compiled adapters are exercised live against synthetic common-name and guaranteed-empty queries, THE SYSTEM SHALL pass all workspace builds, Rslint rules, typechecks, architecture/hygiene/spec sensors, and live-oracle sanity checks with canonical status docs (`docs/BROKER_STATUS.md`, `docs/ROADMAP.md`) synced in the same PR.

## Boundaries & Failure Modes

- **Pre-conditions:** Node 22+, Playwright Chromium installed locally (or in Docker image); `FLARESOLVERR_URL` optional (used only by `searchpeoplefree` when direct Playwright hits a Cloudflare challenge); VPN bypass active for `www.searchpeoplefree.com` on VPN-egress hosts.
- **Post-conditions:** `listBrokerIds()` returns 16 sorted IDs including `instantcheckmate`, `peoplefinders`, `searchpeoplefree`, and `truthfinder`; Web UI and CLI automatically inherit all four adapters via the shared `@optoutos/core` registry and email deletion letter generator.
- **Failure / undefined cases:** Missing `firstName` or `lastName` returns `[]` without navigating; HTTP 404 on TruthFinder or Instant Checkmate returns `[]` (verified live empty-directory behavior); HTTP 403/429 or Cloudflare/Turnstile/reCAPTCHA challenge fails closed via `SearchBlockedError`; navigation errors preserve `{ cause: err }` per `preserve-caught-error`; `optOut()` never submits forms or leaks PII in `evidence`.

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `packages/core/src/brokers/peoplefinders.ts` & `peoplefinders.test.ts` — AC-1, AC-5
  - `packages/core/src/brokers/searchpeoplefree.ts` & `searchpeoplefree.test.ts` — AC-2, AC-5
  - `packages/core/src/brokers/truthfinder.ts` & `truthfinder.test.ts` — AC-3, AC-5
  - `packages/core/src/brokers/instantcheckmate.ts` & `instantcheckmate.test.ts` — AC-4, AC-5
  - `packages/core/src/brokers/registry.ts` & `registry.test.ts` — AC-6
  - `packages/core/src/brokers/throttler.ts` & `throttler.test.ts` — AC-6
  - `packages/core/src/index.ts` — AC-6
  - `packages/core/src/repo-hygiene.test.ts` — AC-6
  - `docs/BROKER_STATUS.md`, `docs/ROADMAP.md`, `specs/archive/002-expand-search-brokers.md` — AC-7
- **Ordered TDD slices:**
  1. Parallel adapter slices (`peoplefinders`, `searchpeoplefree`, `truthfinder`, `instantcheckmate`) via strict RED -> GREEN -> REFACTOR tests citing `AC-1`..`AC-5`.
  2. Registry, shared PeopleConnect throttle family, public exports, and repo-hygiene compliance-email allowlist (`AC-6`).
  3. Full deterministic `npm run verify`, live-oracle verification against synthetic common + empty queries, fresh-context adversarial review, doc sync, and spec archival (`AC-7`).

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/brokers/peoplefinders.test.ts` | Live stealth Playwright search against `peoplefinders.com` (synthetic common + empty name) |
| AC-2 | `packages/core/src/brokers/searchpeoplefree.test.ts` | Live stealth Playwright search against `searchpeoplefree.com` (synthetic common name + FlareSolverr fallback mock) |
| AC-3 | `packages/core/src/brokers/truthfinder.test.ts` | Live stealth Playwright search against `truthfinder.com` (synthetic common name HTTP 200 + empty name HTTP 404) |
| AC-4 | `packages/core/src/brokers/instantcheckmate.test.ts` | Live stealth Playwright search against `instantcheckmate.com` (synthetic common name HTTP 200 + empty name HTTP 404) |
| AC-5 | `packages/core/src/brokers/peoplefinders.test.ts` | Negative boundary tests across all 4 adapters for 429, 403/anti-bot, navigation error cause, and fail-closed `optOut()` |
| AC-6 | `packages/core/src/brokers/registry.test.ts`, `packages/core/src/brokers/throttler.test.ts` | Registry + PeopleConnect spacing/cooldown + full-repo hygiene leak scan |
| AC-7 | `packages/core/src/spec-harness.test.ts` | `npm run verify` across all 3 workspaces + fresh-context adversarial diff review |
