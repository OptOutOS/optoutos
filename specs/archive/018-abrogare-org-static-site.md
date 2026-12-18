---
id: "018"
title: "abrogare.org Public Zero-Backend Static Website"
status: implemented
lane: full
created: "2026-12-18"
updated: "2026-12-18"
pr: ""
---

# Spec 018: `abrogare.org` Public Zero-Backend Static Website

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/DESIGN.md` / `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** Abrogare is now a public FOSS AGPL-3.0 project with 796 built-in data brokers and 22 Privacy Shield guides, but prospective self-hosters, privacy researchers, and contributors currently only see raw GitHub Markdown files rather than a trustworthy, scannable public home at `https://abrogare.org`.
- **Outcome:** A zero-dependency, zero-backend static website generator (`scripts/build-site.mjs` + `site/src/`) that derives live broker and Privacy Shield data directly from `@abrogare/core`, emits a self-contained static bundle to `site/dist/` (with `CNAME`, `sitemap.xml`, `robots.txt`, and `404.html`), is verified by deterministic tests and real Playwright Chromium rendering, and deploys automatically to GitHub Pages via `.github/workflows/deploy-pages.yml`.

## Non-Goals

- Hosting any SaaS, cloud removal service, user accounts, database, or PII collection backend on `abrogare.org`.
- Adding external frontend frameworks, bundlers, web fonts, CDNs, cookies, or third-party analytics/tracking scripts.
- Modifying the runtime Docker container image or `packages/core` business logic.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns) — untouched
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, CLI argv, or generated static JSON/HTML
- [x] Layering preserved (`apps/*` depend only on `packages/core`; `scripts/build-site.mjs` reads compiled `@abrogare/core` only)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved; static site emits zero third-party requests and zero `innerHTML` sinks

## Acceptance Criteria

- **AC-1:** WHEN `buildSite(outputDir)` runs against compiled `@abrogare/core`, THE SYSTEM SHALL generate a complete static bundle containing `index.html`, `directory.html`, `shield.html`, `compare.html`, `docs.html`, `404.html`, `CNAME` (`abrogare.org`), `robots.txt`, `sitemap.xml`, `assets/site.css`, `assets/site.js`, `assets/favicon.svg`, `data/brokers.json`, and `data/privacy-shield.json`.
- **AC-2:** WHEN `data/brokers.json` and `data/privacy-shield.json` are generated, THE SYSTEM SHALL derive counts and entries directly from `@abrogare/core` (`listBrokerAdapters()`, `loadBundledTierBCatalog()`, `PRIVACY_SHIELD_MODULES`, and `listJurisdictions()`) so every Tier A adapter, Tier B multi-state entry, and Privacy Shield module appears accurately with zero stale hardcoded totals.
- **AC-3:** THE SYSTEM SHALL NOT include any external script, stylesheet, font, tracking beacon, analytics pixel, or non-`https://` external URL in any generated HTML, CSS, JS, or JSON output, AND `site/src/assets/site.js` SHALL NOT use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, or inline event handlers.
- **AC-4:** IF a broker or Privacy Shield source record contains an invalid, non-`https://`, or malformed URL, THEN THE SYSTEM SHALL fail closed by stripping/rejecting the unsafe URL rather than emitting a `javascript:`, `data:`, or `http:` href.
- **AC-5:** WHEN the generated static site is served over HTTP and opened in real headless Chromium (`directory.html` and `shield.html`), THE SYSTEM SHALL render the full public broker directory and Privacy Shield catalog without console errors or external network requests, support live client-side search/tier/state filtering and dark/light theme switching, and persist Privacy Shield checklist state strictly in local browser storage.
- **AC-6:** WHEN `.github/workflows/deploy-pages.yml` is inspected and validated, THE SYSTEM SHALL pin every GitHub Action to a full 40-character commit SHA, set `persist-credentials: false` on checkout, scope write permissions (`pages: write`, `id-token: write`) strictly to the deploy job, and run cleanly under `actionlint`, `zizmor`, and `repo-hygiene.test.ts`.

## Boundaries & Failure Modes

- **Pre-conditions:** `@abrogare/core` is compiled (`packages/core/dist/index.js` exists).
- **Post-conditions:** `site/dist/` is reproducible, deterministic (excluding optional timestamp metadata if omitted), gitignored via `dist/`, and serves cleanly from any static file host or GitHub Pages root.
- **Failure / undefined cases:** Missing compiled `@abrogare/core` fails fast with a clear error message; non-HTTPS URLs in catalog records are dropped by `sanitizePublicHttpsUrl()`; missing `data/*.json` fetch in browser degrades gracefully to an explicit error banner without crashing.

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `scripts/build-site.mjs` — zero-dependency ESM static site generator exporting `buildSite()` and `sanitizePublicHttpsUrl()`
  - `site/src/assets/site.css` — dark/light responsive design system aligned with Abrogare Web UI tokens (zero external fonts/CDNs)
  - `site/src/assets/site.js` — safe DOM-only client filtering for 796-broker directory, 22-module Privacy Shield checklist, copy-command button, and theme switcher
  - `site/src/assets/favicon.svg` — clean inline SVG brand mark
  - `.github/workflows/deploy-pages.yml` — SHA-pinned GitHub Pages build & deploy workflow
  - `package.json` — add `build:site` script and extend `verify` with `node --check scripts/build-site.mjs && node --check site/src/assets/site.js`
  - `apps/web/src/site-builder.test.ts` — behavioral tests + real Playwright Chromium rendering & interactive QA covering `AC-1..AC-6`
  - `docs/ROADMAP.md` & `README.md` — link `https://abrogare.org` and `npm run build:site`
- **Ordered TDD slices:**
  1. Write failing `apps/web/src/site-builder.test.ts` covering `AC-1..AC-6` (confirm RED).
  2. Implement `site/src/assets/*`, `scripts/build-site.mjs`, `.github/workflows/deploy-pages.yml`, and `package.json` scripts (confirm GREEN).
  3. Visually QA the built `site/dist/index.html` in the desktop preview pane + Playwright Chromium screenshots across dark/light themes.
  4. Run fresh-context adversarial review (`delegate_task`), archive spec to `specs/archive/018-abrogare-org-static-site.md`, run full `npm run verify`, push branch, and verify hosted CI.

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `apps/web/src/site-builder.test.ts` | Real `buildSite()` execution into isolated temp directory asserting all 14 output artifacts |
| AC-2 | `apps/web/src/site-builder.test.ts` | Live `@abrogare/core` adapter, Tier B catalog, Privacy Shield, and jurisdiction parity assertions |
| AC-3 | `apps/web/src/site-builder.test.ts` | Zero external script/font/CDN/tracker scan + zero `innerHTML`/unsafe DOM sink static gate + PII boundary check |
| AC-4 | `apps/web/src/site-builder.test.ts` | Adversarial negative unit tests for `javascript:`, `data:`, `http:`, credentialed, and malformed URLs |
| AC-5 | `apps/web/src/site-builder.test.ts` | Real local HTTP server + Playwright headless Chromium interactive filter, theme toggle, localStorage, and zero-external-request check |
| AC-6 | `apps/web/src/site-builder.test.ts` | Workflow SHA-pinning, `persist-credentials: false`, least-privilege permissions check + hosted `actionlint` & `zizmor` CI |
