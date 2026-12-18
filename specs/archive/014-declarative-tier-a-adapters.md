---
id: "014"
title: "Declarative Tier A Adapter Engine & 47-Broker Expansion"
status: implemented
lane: full
created: 2026-12-17
updated: 2026-12-17
---

# Spec 014: Declarative Tier A Adapter Engine & 47-Broker Expansion

## Problem & Outcome

Abrogare currently ships 16 hand-written TypeScript Tier A people-search adapters (10 live-searchable, 13 with verified compliance emails), each requiring 200–400 lines of repetitive URL construction, anti-bot detection, Cheerio parsing, and opt-out fail-closed boilerplate.

This specification introduces a Zod-validated **Declarative Tier A Adapter Engine** (`packages/core/src/brokers/declarative-adapter.ts`) and expands Abrogare's verified Tier A registry from **16 to 47 active US people-search brokers** — more than doubling live-searchable adapters (**10 → 21**) and tripling verified public compliance email coverage (**13 → 41**) — while keeping every adapter independently live-probed (`2026-12-17`), clean-room, and governed by Abrogare's strict privacy and fail-closed safety invariants.

## Non-Goals

- No copying of `CC BY-NC-SA` broker registries or scrapers (BADBOOL, `optout-tracker`, or third-party YAML catalogs).
- No paid CAPTCHA solving services, cloud LLMs, or cloud speech-to-text endpoints.
- No speculative/unverified form-submission automation: new declarative adapters NEVER claim `automated_browser` opt-out without a verified submission flow; they use verified compliance email removal or fail-closed manual portal guidance.
- No inclusion of dead, retired, or Daniel's Law court-transferred domains verified offline during Lane 0 (`peekyou.com`, `dataveria.com`, `rehold.com`, `peoplebyname.com`, `spoke.com`, `cubib.com`).

## Invariants Checked

- **Search-first minimal PII:** `describeSearchRequest()` and search URL builders SHALL send only minimal search fields (`firstName`, `lastName`, and optional `city`/`state`) — never street address, ZIP, DOB, email, or phone.
- **No fabricated matches:** Parsers SHALL emit only broker-observed fields from real DOM/JSON-LD elements and SHALL fail closed (`SearchBlockedError`) on Cloudflare challenges, ASN blocks, or HTTP 429 rate limits.
- **Safe listing URLs:** Every parsed `profileUrl` SHALL pass `resolveSafeBrokerListingUrl()` (strict `https:`, no credentials, same broker domain or explicitly allowlisted tracking/subdomain host).
- **Zero PII in repo:** All committed unit test fixtures SHALL use strictly synthetic placeholder identities (`Jane Doe`, `Springfield, IL`) and pass `repo-hygiene.test.ts`.
- **Linear-time parsing:** All URL, label, and text extractors SHALL avoid nested/polynomial backtracking regular expressions (CodeQL `js/polynomial-redos` clean).

## Acceptance Criteria

- **AC-1:** `DeclarativeBrokerSpecSchema` SHALL validate all declarative broker definitions at module load time, enforcing lowercase slug `brokerId`, strict `https://` URLs, optional verified `complianceEmail`, allowed transport mode (`playwright`, `challenge_solver`, or `blocked`), and typed parser configuration (`card`, `jsonld_person`, or `narrative`).
- **AC-2:** `listBrokerAdapters()` SHALL expose **47 unique Tier A adapters** (16 existing hand-crafted + 31 declarative specs verified live `2026-12-17`), with **21 live-searchable adapters** (`working` or `requires_flaresolverr` backed by real verified parsers) and **41 adapters with verified official compliance emails**.
- **AC-3:** `parseDeclarativeSearchHtml()` SHALL accurately extract `observedName`, `observedAgeRange`, `observedCity`, `observedState`, `observedRelatives`, `profileUrl`, and `extra` fields (`priorAddresses`, `aliases`) for all **11 newly live-verified searchable sites**: `freepeopledirectory`, `anywho`, `ussearch`, `zabasearch`, `addresses`, `smartbackgroundchecks`, `cyberbackgroundchecks`, `usapeoplesearch`, `mylife`, `veripages`, and `allpeople`.
- **AC-4:** Declarative adapters SHALL throw `SearchBlockedError` with `WAF_RATE_LIMITED` on HTTP 429 / rate-limit pages, `ANTIBOT_BLOCKED` / `CLOUDFLARE_IP_BLOCK` on blocking interstitials or blocked-manual brokers, discard unsafe/cross-origin `profileUrl` links, and return `requires_manual_verification` (never false `submitted`) from `optOut()`.
- **AC-5:** Every declarative adapter SHALL implement `describeSearchRequest(minimalProfile)` returning the exact `targetUrl`, `transport`, `fieldsSent`, and `valuesSent` containing only name and optional city/state.
- **AC-6:** Directory endpoints (`GET /api/brokers/directory`), status endpoints (`GET /api/status`), and Tier 1 MCP (`abrogare_list_brokers`) SHALL reflect all 47 Tier A adapters and cross-link newly added Tier A domains against matching Tier B catalog entries without breaking existing exclusions.
- **AC-7:** `npm run build`, `npm run lint`, `npm run typecheck`, all `@abrogare/core` and `@abrogare/web` tests (including `spec-harness.test.ts`, `architecture-harness.test.ts`, and `repo-hygiene.test.ts`), and a fresh-context adversarial review SHALL pass cleanly.

## Failure Boundaries

- If a `challenge_solver` adapter runs when neither the built-in Patchright solver nor `FLARESOLVERR_URL` is configured, it SHALL throw `SearchBlockedError("FLARESOLVERR_NOT_CONFIGURED", ...)` without leaking PII.
- If a JSON-LD `<script type="application/ld+json">` block contains malformed JSON or non-`Person` types, the parser SHALL skip that block safely without throwing.
- If a broker returns an empty result page with HTTP 200 and no anti-bot markers, the parser SHALL return `[]`.

## Verification

| AC | Test File / Command | Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/brokers/declarative-adapter.test.ts` | Zod validates all 31 specs; invalid specs (HTTP URL, bad slug, missing parser for live transport) rejected |
| AC-2 | `packages/core/src/brokers/declarative-adapter.test.ts` | `listBrokerIds()` has 47 unique entries; 21 live-searchable; 41 with verified complianceEmail |
| AC-3 | `packages/core/src/brokers/declarative-adapter.test.ts` | Synthetic fixtures matching exact 2026-12-17 live DOMs extract structured candidates for all 11 new searchable sites; independent smoke run against live saved HTML verified |
| AC-4 | `packages/core/src/brokers/declarative-adapter.test.ts` | Interstitials, HTTP 429, ASN 1005 blocks, cross-origin hrefs, and `optOut()` fail closed |
| AC-5 | `packages/core/src/brokers/declarative-adapter.test.ts` | `describeSearchRequest()` sends only name + optional city/state; never street, ZIP, DOB, email, or phone |
| AC-6 | `packages/core/src/brokers/declarative-adapter.test.ts` | Tier A count = 47 across unified broker directory facets (`queryBrokerCatalog`) and web API |
| AC-7 | `packages/core/src/brokers/declarative-adapter.test.ts` | Build, lint, typecheck, 100% tests, anti-enrichment, and repo-hygiene pass cleanly |
