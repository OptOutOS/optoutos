---
id: "005"
title: "Two-tier broker catalog, custom brokers, and skip-list hygiene"
status: implemented
lane: full
created: "2026-12-16"
updated: "2026-12-16"
pr: ""
---

# Spec 005: Two-Tier Broker Catalog, Custom Brokers, & Skip-List Hygiene

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/DESIGN.md` / `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** OptOutOS currently ships 16 hardcoded TypeScript people-search adapters (13 with compliance emails), whereas every commercial and self-hosted competitor covers 130–1,346 brokers by separating live-searchable people-search sites from data-driven state-registered email/portal brokers, and letting users add custom brokers or exclude noisy/exempt/over-demanding brokers.
- **Outcome:** OptOutOS provides a **Two-Tier Broker Catalog** combining **(1) Tier A** hand-verified live-search adapters (16), **(2) Tier B** the official 625-broker California Privacy Protection Agency (CalPrivacy / CPPA) Data Broker Registry snapshot with disclosure/exemption/compliance metadata and Tier A cross-links, and **(3) encrypted Custom Brokers + per-household Exclusions**, with explicit opt-in privacy-minimized deletion email drafting, SMTP sending, IMAP reply syncing, and a searchable/filterable **Directory** workspace view.

## Non-Goals

- Weakening or bypassing the `MATCH_CONFIDENCE_THRESHOLD` (`>= 0.60`, `MIN_EVIDENCE_WEIGHT = 0.85`) match-gating invariant for any Tier A live-search adapter.
- Auto-sending bulk blind deletion emails to hundreds of Tier B brokers without explicit per-broker user acknowledgement.
- Committing personal/individual employee email addresses, broker street addresses, or broker phone numbers into the public git repository.
- Automated Playwright web-form filling for Tier B portal-only brokers (covered by future Waves / manual "Needs You" workflows).
- Built-in background cron scheduling or screenshot proof (covered in subsequent Wave 1–2 specs).

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns) — preserved untouched for all Tier A adapters; Tier B / custom non-public deletion emails require explicit `acknowledgeNonPublicBroker: true` and send only name, city/state, and reply email.
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv — bundled CPPA JSON strips non-role individual emails and omits street/phone columns; custom brokers live exclusively in the encrypted `Household` vault.
- [x] Layering preserved (`apps/*` depend only on `packages/core`) — all catalog schemas, CPPA CSV parser, household commands, and registry email drafting live in `packages/core`.
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`) — no scraping or anti-bot changes.
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved — all new routes use existing session-cookie + Origin/CSRF auth; Tier 1 MCP PII boundary never exposes custom broker PII or unallowlisted emails.

## Acceptance Criteria

- **AC-1:** WHEN the bundled Tier B broker catalog is loaded via `loadBundledTierBCatalog()`, THE SYSTEM SHALL validate and return all 625 official California Data Broker Registry entries with `id`, `cppaBrokerId`, `name`, `dba`, `websites`, `privacyUrl`, `contactKind`, sensitive-data and third-party sharing disclosures, statutory exemption flags (`fcra`, `glba`, `iippa`, `cmia`, `hipaa`), 2024 deletion-request metrics, Tier A cross-links (`tierAAdapterIds`), and deterministic `skipRecommendation` (`"tier_a_covered" | "asks_too_much" | "regulated_exempt" | "none"`).
- **AC-2:** THE SYSTEM SHALL commit only validated public role-based compliance emails (`privacy@`, `legal@`, `compliance@`, `dpo@`, `optout@`, `support@`, etc.) in `packages/core/data/ca-registry-catalog.json` (setting `contactKind: "privacy_portal"` and omitting `complianceEmail` for individual/personal employee mailboxes), AND `repo-hygiene.test.ts` SHALL verify that the catalog passes strict role-email and zero-secret/path/RFC1918 checks while keeping the existing leak scanner unchanged for all other tracked files.
- **AC-3:** WHEN a CalPrivacy `registry.csv` payload is parsed by `parseCppaRegistryCsv()`, THE SYSTEM SHALL deterministically parse RFC 4180 quoted/multiline fields, normalize `https:` URLs, cross-link Tier A adapters, compute `skipRecommendation`, and reject malformed headers, invalid rows, or oversized inputs (> 5 MiB) without silent corruption.
- **AC-4:** WHEN a user creates, updates, or deletes a custom broker or excludes/restores any broker via `packages/core` household commands or web routes (`POST/PATCH/DELETE /api/brokers/custom`, `PUT/DELETE /api/brokers/exclusions/:brokerId`), THE SYSTEM SHALL enforce strict `https:` URL validation (no embedded credentials or non-HTTPS schemes) and RFC compliance-email validation (no header injection), persist exclusively inside the encrypted `Household` store, and survive full encrypt/decrypt round-trips.
- **AC-5:** WHEN `queryBrokerCatalog()` or `GET /api/brokers/directory` is invoked with search text, tier (`all | tier_a | tier_b | custom`), filter flags (`emailable`, `genai`, `geolocation`, `law_enforcement`, `biometrics`, `exempt`, `asks_too_much`, `excluded`, `hide_excluded`, `hide_skipped`), and pagination (`limit`, `offset`), THE SYSTEM SHALL merge Tier A adapters, Tier B catalog entries (including any locally imported CPPA overlay), and custom brokers with accurate per-person request status, exclusion metadata, and summary facet counts.
- **AC-6:** WHEN `draftRegistryDeletionEmail()` or `POST /api/people/:id/brokers/:brokerId/email-draft` is invoked for a Tier B or custom broker, THE SYSTEM SHALL fail closed (error / HTTP 400) unless `acknowledgeNonPublicBroker: true` is explicitly passed, SHALL NOT alter or weaken the `MATCH_CONFIDENCE_THRESHOLD` (`>= 0.60`) gate for any Tier A live-search adapter, and SHALL include only minimized identity fields (name, city/state, reply email) while withholding DOB, street address, phone, and relatives.
- **AC-7:** WHEN a user drafts, sends via SMTP, updates status, or IMAP-syncs a deletion email for a Tier B or custom broker through `/api/people/:id/brokers/:brokerId/email-{draft,send,status,sync}`, THE SYSTEM SHALL enforce daily SMTP rate limits, per-broker alias routing, encrypted `brokerRunHistory[brokerId].emailRequest` persistence, and non-PII `.runs.jsonl` logging, AND SHALL reject sends (`409 Conflict`) to any currently excluded broker.
- **AC-8:** WHEN Tier B or custom broker requests or custom brokers exist in the encrypted `Household` store and any Tier 1 MCP tool is invoked, THE SYSTEM SHALL preserve fail-closed PII boundaries (`assertNoPiiInMcpOutput`), SHALL NOT expose custom broker names, custom emails, or custom notes to MCP clients, and SHALL expose safe aggregate Tier B / custom counts in `optoutos_list_brokers` and `optoutos_get_dashboard_summary`.
- **AC-9:** WHEN a user opens the **Directory** view in the web UI, THE SYSTEM SHALL display searchable/filterable Tier A, Tier B (625+), and Custom brokers with disclosure/exemption badges, a California DROP guidance banner, one-click Exclude/Restore toggles, a "+ Add Custom Broker" form, a local CalPrivacy CSV import trigger, and an opt-in Registry Deletion Email workflow requiring explicit acknowledgement before drafting or sending.
- **AC-10:** THE `Dockerfile` SHALL copy `packages/core/data` into both build and runtime stages owned by `pwuser`, AND compiled `packages/core/dist` code SHALL load `ca-registry-catalog.json` identically to `vitest` source execution.

## Boundaries & Failure Modes

- **Pre-conditions:** Unlocked `PeopleStore` for household mutations (custom brokers, exclusions, local CSV import, email draft/send/sync). Bundled Tier B catalog is read-only and available offline without network access.
- **Post-conditions:** Custom brokers, household exclusions, and optional local CPPA CSV refreshes persist inside the encrypted household vault (`Household.settings` / `Household.brokerCatalog`). `brokerRunHistory` stores only compact latest-state rollups keyed by `brokerId`.
- **Failure / undefined cases:**
  - Vault locked -> HTTP `423 Locked` on household catalog mutations and person email routes.
  - Malformed CSV, missing required CPPA header columns, or CSV > 5 MiB -> `400 Bad Request` / thrown validation error; existing vault state untouched.
  - Invalid URL (`javascript:`, `http:`, userinfo `https://user:pass@host`) or header-injecting email (`\r\n`) on custom broker -> rejected with `400 Bad Request`.
  - Tier B / custom initial email draft or send without `acknowledgeNonPublicBroker: true` -> rejected with `400 Bad Request`.
  - Send to an excluded broker -> rejected with `409 Conflict`.
  - Duplicate custom broker ID or collision with Tier A / Tier B IDs -> prevented by strict `custom-<slug>` ID namespace and collision check (`409 Conflict`).

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `packages/core/data/ca-registry-catalog.json` — deterministic, role-email-filtered official 2026 CalPrivacy Data Broker Registry snapshot (625 entries).
  - `packages/core/src/brokers/catalog.ts` & `catalog.test.ts` — Tier B schemas, RFC 4180 CPPA CSV parser, role-email filter, Tier A cross-linker, `skipRecommendation` classifier, bundled loader, and unified `queryBrokerCatalog()` engine.
  - `packages/core/src/people/types.ts` — Zod schemas for `CustomBrokerSchema`, `BrokerExclusionSchema`, and optional `customBrokers` / `excludedBrokers` / `tierBOverrides` on `Household`.
  - `packages/core/src/people/catalog-commands.ts` & `catalog-commands.test.ts` — encrypted vault CRUD for custom brokers, broker exclusions, and local CPPA CSV catalog refreshes.
  - `packages/core/src/email/letter-generator.ts` & `letter-generator.test.ts` — `draftRegistryDeletionEmail()` with mandatory `acknowledgeNonPublicBroker: true` guard and strict PII minimization.
  - `packages/core/src/mcp/pii-boundary.ts`, `packages/core/src/mcp/server.ts`, & tests — ensure custom broker strings are guarded and safe aggregate Tier B/custom catalog metadata is returned without PII leakage.
  - `packages/core/src/repo-hygiene.test.ts` — dedicated strict structural + role-email + zero-secret validator for `packages/core/data/ca-registry-catalog.json`.
  - `packages/core/src/index.ts` — export new catalog modules and commands.
  - `apps/web/src/server.ts` & `apps/web/src/catalog-routes.test.ts` — `/api/brokers/directory`, `/api/brokers/custom` (POST/PATCH/DELETE), `/api/brokers/exclusions/:brokerId` (PUT/DELETE), `/api/brokers/import-cppa`, and unified broker resolution across `/api/people/:id/brokers/:brokerId/email-{draft,send,status,sync}`.
  - `apps/web/public/{index.html,app.js,directory.js,app.css}` — **Directory** sidebar view with search, disclosure/exemption filter chips, CA DROP guidance banner, Exclude/Restore buttons, "+ Add Custom Broker" modal, CPPA CSV file import, and opt-in Registry Deletion Email drawer.
  - `Dockerfile` — copy `packages/core/data` into builder and runtime stages.
  - `docs/ROADMAP.md`, `docs/DESIGN.md`, `docs/BROKER_STATUS.md`, `THREAT_MODEL.md` — sync canonical docs before merge.

- **Ordered TDD slices:**
  1. Slice 1 (`AC-1`, `AC-2`, `AC-3`): `catalog.ts` + deterministic CPPA CSV parser + generate `packages/core/data/ca-registry-catalog.json` + `catalog.test.ts` + `repo-hygiene.test.ts`.
  2. Slice 2 (`AC-4`, `AC-5`): `people/types.ts` + `people/catalog-commands.ts` + `queryBrokerCatalog()` + encrypted round-trip `catalog-commands.test.ts`.
  3. Slice 3 (`AC-6`, `AC-8`): `draftRegistryDeletionEmail()` + `letter-generator.test.ts` + MCP PII boundary & aggregate catalog summary tests.
  4. Slice 4 (`AC-7`, `AC-10`): Web API directory/custom/exclusion/import routes + Tier B/custom email-draft/send/status/sync parity + `catalog-route.test.ts` + `Dockerfile` data packaging + compiled dist load check.
  5. Slice 5 (`AC-9`): Web UI **Directory** workspace view (`index.html`, `app.js`, `app.css`) + real browser verification + doc sync + adversarial review.

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/brokers/catalog.test.ts` | Loads real `packages/core/data/ca-registry-catalog.json` (625 entries) and verifies schema, metrics, disclosures, and Tier A cross-links |
| AC-2 | `packages/core/src/repo-hygiene.test.ts` | Runs tracked-file leak scanner + role-email validator against the real committed catalog JSON |
| AC-3 | `packages/core/src/brokers/catalog.test.ts` | Parses real CalPrivacy CSV format (quoted multiline cells, URL normalization, malformed/oversized rejection) |
| AC-4 | `packages/core/src/people/catalog-commands.test.ts` | Real temp `LocalEncryptedFileStore` AES-256-GCM write/re-open round-trip + invalid URL/header-injection rejection |
| AC-5 | `packages/core/src/brokers/catalog.test.ts` | Merges live Tier A + 625 Tier B + custom brokers + exclusions + pagination & facet counts |
| AC-6 | `packages/core/src/email/letter-generator.test.ts` | Negative tests: missing `acknowledgeNonPublicBroker` throws, Tier A `draftRemovalEmail` still rejects sub-threshold scores, DOB/street/phone withheld |
| AC-7 | `apps/web/src/catalog-routes.test.ts` | Live local HTTPS Hono server + real encrypted vault + fake SMTP/IMAP transports testing send, rate limit, exclusion 409, status, sync, and non-PII `.runs.jsonl` |
| AC-8 | `packages/core/src/mcp/pii-boundary.test.ts` | Real `McpServer` + custom broker PII boundary assertions confirming zero leakage of custom broker details |
| AC-9 | `apps/web/src/catalog-routes.test.ts` | Live server static/UI asset & API contract verification + Playwright DOM check of Directory view |
| AC-10 | `packages/core/src/brokers/catalog.test.ts` | Compiled `packages/core/dist` catalog loader execution + `Dockerfile` `packages/core/data` copy assertion |
