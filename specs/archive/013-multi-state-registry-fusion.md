---
id: "013"
title: "Multi-State Statutory Registry Fusion & Clean-Room Master Catalog"
status: implemented
lane: full
created: "2026-12-17"
updated: "2026-12-17"
pr: ""
---

# Spec 013: Multi-State Statutory Registry Fusion & Clean-Room Master Catalog

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/DESIGN.md` / `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** Abrogare's bundled Tier B catalog currently reflects only California's CalPrivacy (CPPA) Data Broker Registry (`625` entries). Real US data brokers that operate primarily in Texas or Oregon (for example PeekYou, Melissa Data, Moody's Analytics, Neustar, Sync.me, J.D. Power, Cardlytics, and dozens of other statutory registrants) are missing, Texas breach and known-child-data disclosures are invisible, and users have no deterministic priority tiers or parent-company cascade relationships to target the highest-impact broker hubs first. Meanwhile, popular third-party lists such as BADBOOL and `optout-tracker` carry `CC BY-NC-SA` licenses that cannot be copied into an `AGPL-3.0` repository.
- **Outcome:** Abrogare ships a 100% clean-room, multi-state **Master Broker Catalog** (`packages/core/data/master-broker-catalog.json`) fused directly from official public US state government registries — **California CalPrivacy (`cppa.ca.gov`, 625 active)**, **Texas Secretary of State Chapter 510 (`texas-sos.appianportalsgov.com`, 450 active)**, and **Oregon DFR ORS 646A.593 (`www4.cbs.state.or.us`, 402 active)** — plus a first-class **Vermont Act 138 (`9 V.S.A. § 2446(c)`, effective `2027-01-01`)** statutory parser and source hook. Deduplication produces **750+ unique official US data brokers** while preserving every existing `cppa-*` entry ID, enriching cross-state records with Texas breach/child-data disclosures and Oregon license metadata, assigning deterministic clean-room **Priority Tiers** (`critical` / `high` / `standard` / `low`) and verified **Parent-Company Cascade Families**, and exposing state-registry, priority, breach, child-data, and cascade filters across core, Web API, Directory UI, and PII-free MCP tools.

## Non-Goals

- Copying, scraping, or incorporating any records, notes, or metadata from `CC BY-NC-SA` or proprietary lists (`BADBOOL`, `optout-tracker`, Incogni, DeleteMe, Optery, etc.).
- Scraping live Vermont SOS CAPTCHA-protected search pages before Vermont's statutory public spreadsheet launches on `2027-01-01`.
- Storing personal employee names, individual employee email addresses, or personal phone numbers from state filings inside git.
- Changing `runRemoval()` privacy-minimization gates, Tier A adapter behavior, or breaking existing `cppa-*` household exclusions / email request records.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns) — unchanged
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv — enforced by `isPublicRoleComplianceEmail()` and `repo-hygiene.test.ts` over every entry and metadata field of `master-broker-catalog.json`
- [x] Layering preserved (`apps/*` depend only on `packages/core`)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`) — registry fusion consumes only official public government downloads and local user-supplied exports
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved — zero new unauthenticated endpoints; directory filters strictly validated against closed allowlists

## Acceptance Criteria

- **AC-1:** WHEN `loadBundledTierBCatalog()` loads `packages/core/data/master-broker-catalog.json`, THE SYSTEM SHALL validate and return the fused multi-state snapshot (`version: 2`, `source: "abrogare-multi-state-registry-catalog"`) containing all `625` California CalPrivacy entries (retaining exact `cppa-*` IDs) plus deduplicated net-new Texas SOS (`tx-*`) and Oregon DFR (`or-*`) statutory registrants (`>= 740` unique brokers total), official `sources[]` provenance including the Vermont Act 138 `upcoming_2027` hook, deterministic `registries[]`, `registryIds`, `priorityTier`, `tags[]`, and verified `parentFamilyId`/`parentFamilyName`/`cascadeSubsidiaryCount` cascade fields.
- **AC-2:** WHEN `parseTexasSosCsv()` parses an official Texas SOS Chapter 510 CSV export (with or without Appian's 2-line metadata banner), THE SYSTEM SHALL normalize all 19 official fields including `registrationNumber`, `dataOfKnownChild`, integer `securityBreaches` (parsing float strings like `"1.0"` and `"2.0"`), `purchaserCredentialing`, `consumerRightsUrl`, and role-filtered `complianceEmail`, AND SHALL reject payloads exceeding `5 MiB` or missing required headers.
- **AC-3:** WHEN `parseOregonDfrTxt()` parses an official Oregon DFR `dfcs_db.txt` tab-delimited export, THE SYSTEM SHALL extract unique `DATA-*` licenses (`licenseNumber`, `name`, `abn`, domain-like ABNs, `startDate`, `renewalDate`), deduplicate repeated license rows, AND SHALL reject payloads exceeding `5 MiB` or containing zero valid `DATA-*` records.
- **AC-4:** WHEN `parseVermontSosCsv()` parses a Vermont Act 138 (`9 V.S.A. § 2446(c)`) registry CSV, THE SYSTEM SHALL map header variants cleanly into normalized Vermont registrant records (`vt-*`) with `registries: ["vt"]` and `source` provenance so Vermont's `2027-01-01` spreadsheet can be fused with zero schema changes.
- **AC-5:** WHEN `fuseMultiStateRegistries()` fuses California, Texas, Oregon, and optional Vermont datasets, THE SYSTEM SHALL deterministically merge cross-state legal-name variants (normalizing legal suffixes, state-of-incorporation clauses, `&`/`and`, compact alphanumeric names, and unique root domains) ONLY when the match key uniquely identifies a single entity (preventing false merges on shared parent domains or short keys `< 4` chars), preserve all `cppa-*` IDs unchanged, enrich matched entries with TX breach/child-data disclosures and OR license metadata, compute deterministic `priorityTier` and `parentFamilyId` cascade counts, and omit individual non-role employee emails when `includeNonRoleEmails` is `false`.
- **AC-6:** THE SYSTEM SHALL maintain full backward compatibility with existing encrypted vaults storing a `v1` `cppa-california-data-broker-registry` `tierBCatalogOverride`, AND `repo-hygiene.test.ts` SHALL validate `packages/core/data/master-broker-catalog.json` ensuring zero non-role employee emails, zero secrets, zero local paths, and zero RFC1918 addresses anywhere in the snapshot.
- **AC-7:** WHEN callers query `queryBrokerCatalog()`, `GET /api/brokers/directory`, or the Web UI Directory, THE SYSTEM SHALL support filtering by state registry (`registry=ca|tx|or|vt|multi`), priority tier (`priority=critical|high|standard|low`), Texas breach disclosures (`breached=1`), child-data disclosures (`child_data=1`), and parent cascade family (`cascade=1` or `family=<id>`), returning updated multi-state facet counts and rendering state/priority/breach/cascade badges without breaking existing filters or CSP.
- **AC-8:** WHEN MCP tool `abrogare_list_brokers` is called, THE SYSTEM SHALL return updated PII-free `catalogSummary` counts including `tierBCount`, `stateCounts` (`ca`, `tx`, `or`, `vt`, `multiState`), `priorityCounts`, and `sources` without exposing any personal PII.

## Boundaries & Failure Modes

- **Pre-conditions:** Node.js `>= 22`, zero new runtime npm dependencies required (`packages/core` uses stdlib + Zod only).
- **Post-conditions:** `packages/core/data/master-broker-catalog.json` is committed, validated by Zod and `repo-hygiene.test.ts`, loaded identically in `vitest` and compiled `packages/core/dist`, and bundled cleanly into the Docker image via `COPY packages/core/data`.
- **Failure / undefined cases:**
  - Oversized (`> 5 MiB`), empty, HTML error page, or malformed CSV/TSV inputs fail closed with descriptive validation errors and never overwrite existing catalog state.
  - Ambiguous shared corporate websites or `< 4`-char normalized names never trigger false entity merges.
  - Invalid query filter parameters on `GET /api/brokers/directory` return HTTP `400` without mutating state.
  - Individual employee emails or personal contact names from Texas/Oregon filings are never committed to `packages/core/data/master-broker-catalog.json`.

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `packages/core/src/brokers/catalog-schema.ts` — backward-compatible v1/v2 multi-state schema (`registries`, `registryIds`, `txDisclosures`, `orRegistration`, `priorityTier`, `parentFamilyId`, `parentFamilyName`, `cascadeSubsidiaryCount`, `tags`, `sources`).
  - `packages/core/src/brokers/cascade-families.ts` — clean-room verified parent-company cascade family definitions & deterministic priority tier/tag classifier.
  - `packages/core/src/brokers/registry-fusion.ts` — `parseTexasSosCsv`, `parseOregonDfrTxt`, `parseVermontSosCsv`, and deterministic `fuseMultiStateRegistries` engine.
  - `packages/core/src/brokers/catalog.ts` — load `master-broker-catalog.json`, expose multi-state filters & facet counts in `queryBrokerCatalog()`, preserve v1 override compatibility.
  - `packages/core/src/index.ts` — export multi-state parsers, fusion engine, and cascade family helpers.
  - `packages/core/data/master-broker-catalog.json` — newly fused official CA + TX + OR multi-state catalog (replacing single-state `ca-registry-catalog.json`).
  - `scripts/build-master-catalog.mjs` — reproducible zero-dependency script to refresh `master-broker-catalog.json` from official CA CSV, TX CSV/XLSX, OR TSV, and optional VT CSV files.
  - `packages/core/src/mcp/server.ts` — enrich PII-free `abrogare_list_brokers` `catalogSummary` with multi-state & priority facets.
  - `apps/web/src/server.ts`, `apps/web/public/index.html`, `apps/web/public/directory.js`, `apps/web/public/styles.css` — wire new directory filter query params, filter chips, state/priority/breach/cascade badges, and dynamic catalog counts.
  - Tests: `packages/core/src/brokers/registry-fusion.test.ts`, `catalog.test.ts`, `repo-hygiene.test.ts`, `mcp/server.test.ts`, `mcp/pii-boundary.test.ts`, `apps/web/src/catalog-routes.test.ts`.
  - Docs: `docs/ROADMAP.md`, `docs/DESIGN.md`, `docs/COMPETITIVE_BENCHMARK.md`, `docs/PRIVACY_COMPLIANCE.md`, `docs/VISION.md`, `README.md`.
- **Ordered TDD slices:**
  1. Slice 1 (`AC-1`, `AC-6`): Schema evolution (`catalog-schema.ts`) + clean-room cascade families & priority scorer (`cascade-families.ts`).
  2. Slice 2 (`AC-2`, `AC-3`, `AC-4`, `AC-5`): Multi-state parsers (`TX`, `OR`, `VT`) + deterministic deduplication/fusion engine (`registry-fusion.ts`) + comprehensive unit tests (`registry-fusion.test.ts`).
  3. Slice 3 (`AC-1`, `AC-6`): Run reproducible fusion script on live official CA + TX + OR exports (`2026-12-17`) to generate `packages/core/data/master-broker-catalog.json`, update `catalog.ts` + `repo-hygiene.test.ts`, and verify zero PII/leaks.
  4. Slice 4 (`AC-7`, `AC-8`): Multi-state/priority/breach/child-data/cascade query filters across core `queryBrokerCatalog()`, MCP `abrogare_list_brokers`, Hono `/api/brokers/directory`, and Directory Web UI + full test suites.
  5. Slice 5: Docs sync, fresh-context adversarial review (`delegate_task`), spec archive, full local verification, PR creation & hosted CI green check.

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/brokers/catalog.test.ts` | Loads real fused `packages/core/data/master-broker-catalog.json` (749 entries from live CA + TX + OR state exports) via source and compiled `dist/` |
| AC-2 | `packages/core/src/brokers/registry-fusion.test.ts` | Parses real Texas SOS Chapter 510 CSV header/rows including float breach counts, Appian metadata banner, role-email filtering, and oversize rejection |
| AC-3 | `packages/core/src/brokers/registry-fusion.test.ts` | Parses real Oregon DFR `dfcs_db.txt` tab-delimited format including duplicate license dedupe, domain-like ABN extraction, and invalid-file rejection |
| AC-4 | `packages/core/src/brokers/registry-fusion.test.ts` | Parses synthetic Vermont Act 138 (`2027-01-01`) CSV export with header variants and fuses into `vt-*` entries with zero schema changes |
| AC-5 | `packages/core/src/brokers/registry-fusion.test.ts` | Cross-state dedupe verification (exact CA ID preservation, `BEEN VERIFIED LLC` ↔ `BeenVerified, LLC` compact merge, shared-domain non-merge guard, priority & cascade counts) |
| AC-6 | `packages/core/src/repo-hygiene.test.ts` | Scans real committed `packages/core/data/master-broker-catalog.json` for zero non-role emails, zero secrets/paths/RFC1918 (plus v1 vault override backward compatibility verified in `packages/core/src/brokers/registry-fusion.test.ts`) |
| AC-7 | `apps/web/src/catalog-routes.test.ts` | Live Hono `/api/brokers/directory` HTTP queries for `registry`, `priority`, `breached`, `child_data`, `cascade`, `family`, plus invalid-param HTTP 400 checks |
| AC-8 | `packages/core/src/mcp/server.test.ts` | Live MCP `abrogare_list_brokers` call verifying `catalogSummary` multi-state & priority facets plus zero-PII boundary guarantees |
