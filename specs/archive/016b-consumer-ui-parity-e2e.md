---
id: "016b"
title: "Consumer Web UI Parity for Specs 015–016 & Playwright UI E2E Harness"
status: implemented
lane: full
created: "2026-12-17"
updated: "2026-12-17"
pr: ""
---

# Spec 016b: Consumer Web UI Parity for Specs 015–016 & Playwright UI E2E Harness

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/DESIGN.md` / `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** Specs 015 and 016 shipped production backend APIs (`/api/onboarding/plan`, `/api/privacy-shield`, `/api/backup/export`, `/api/backup/restore`, `/api/calendar/checkins.ics`, `/api/digest`, `?format=html` printable regulator complaints, and `/cascade` parent-company suppression), but none of those capabilities are surfaced as clickable controls in `apps/web/public/`. In addition, `apps/web/public/` only receives static syntax verification (`node --check`) rather than real-browser E2E testing, and `index.html` still displays a stale hard-coded `16` adapter KPI fallback before hydration.
- **Outcome:** Every Spec 015 and Spec 016 user workflow is cleanly accessible inside the local Web UI with zero `innerHTML` usage and strict HTTPS-only external links, the hard-coded KPI fallback matches the live 47-adapter registry, `npm run verify` syntax-checks the new `apps/web/public/consumer-ux.js` module, and a real Playwright browser E2E test (`apps/web/src/ui-e2e.test.ts`) verifies unlock, navigation, persistence across reload, dry-run backup restore, zero-PII `.ics` / digest exports, and printable HTML complaints against a real HTTPS server and isolated temp encrypted store.

## Non-Goals

- Desktop packaging (Tauri 2) and BYO WebDAV/S3 encrypted sync (reserved for Spec 017).
- Automated web-form `optOut()` expansion or external live broker network calls inside CI E2E tests.
- Changing existing REST API contracts or relaxing CSP (`default-src 'self'`), Origin, or vault-lock security boundaries.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, `.ics` calendar, progress digest, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP (`default-src 'self'`, zero inline scripts/CDNs, zero `innerHTML`), and vault-only secret boundaries preserved

## Acceptance Criteria

- **AC-1:** WHEN an unlocked user views the Privacy Command Dashboard (`overview-screen`), THE SYSTEM SHALL render the Guided Onboarding Plan card from `GET /api/onboarding/plan` with state-aware completion progress, next recommended step, and clickable step actions, alongside a non-PII Progress Digest summary panel (`GET /api/digest`) with one-click Markdown export and a one-click `.ics` Check-In Calendar download (`GET /api/calendar/checkins.ics`).
- **AC-2:** WHEN an unlocked user opens the **Privacy Shield** workspace view (`nav-privacy-shield` → `privacy-shield-screen`), THE SYSTEM SHALL display official HTTPS-only Privacy Shield modules grouped by category from `GET /api/privacy-shield`, allow toggling any module's completion status via `PUT /api/privacy-shield/:moduleId`, and persist the updated completion state across full page reloads.
- **AC-3:** WHEN an unlocked user uses the **Encrypted Vault Backup & Restore** section (`privacy-shield-screen`), THE SYSTEM SHALL export a passphrase-encrypted `.json` backup via `POST /api/backup/export` (enforcing the 12-character minimum passphrase), require a non-destructive `dryRun: true` preview via `POST /api/backup/restore` before enabling destructive restore, and fail closed with a visible error message on wrong passphrases or malformed backup files without mutating the active store.
- **AC-4:** WHEN an unlocked user opens a broker review modal with a tracked outbound email request, THE SYSTEM SHALL provide a one-click **Printable Complaint (HTML)** download button wired to `/api/people/:id/brokers/:brokerId/complaint-packet?format=html`, and WHEN a broker belongs to a parent-company cascade family, THE SYSTEM SHALL provide a **Cascade Siblings** action wired to `POST /api/people/:id/brokers/:brokerId/cascade` with preview/apply feedback.
- **AC-5:** WHEN the browser loads `index.html`, THE SYSTEM SHALL render accurate initial non-stale adapter KPI fallbacks (`47` Tier A / `796` total built-in brokers), construct all new DOM nodes in `apps/web/public/consumer-ux.js` without `innerHTML`, and enforce strict `https:` URL validation with `rel="noopener noreferrer"` on every external Privacy Shield link.
- **AC-6:** WHEN `npm run verify` executes, THE SYSTEM SHALL syntax-check `apps/web/public/consumer-ux.js` alongside `app.js` and `directory.js`, AND run a real Playwright Chromium E2E test (`apps/web/src/ui-e2e.test.ts`) against a live HTTPS Hono server backed by an isolated synthetic encrypted store covering unlock, onboarding plan, Privacy Shield toggle persistence across reload, encrypted backup export + dry-run restore preview + wrong-passphrase failure, zero-PII `.ics`/digest checks, and printable HTML complaint download.

## Boundaries & Failure Modes

- **Pre-conditions:** Vault must be unlocked for every authenticated API call; locked sessions fail closed with HTTP 423 and never render household PII.
- **Post-conditions:** Toggled Privacy Shield modules and `lastBackupAt` timestamps survive full browser reload and store re-load; temporary E2E server, store, `.runs.jsonl` sidecar, and TLS certs are deleted in `finally`.
- **Failure / undefined cases:** Passphrases under 12 chars rejected before or at `/api/backup/export`; wrong restore passphrase or invalid JSON displays an inline error callout and keeps the Confirm Restore button disabled; missing Chromium in a constrained environment fails clearly without hanging.

## Open Questions

- None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `apps/web/public/index.html` — add Privacy Shield sidebar nav item, Guided Onboarding + Progress Digest + Calendar `.ics` panels on Dashboard, dedicated Privacy Shield & Vault Backup/Calendar view, and fix stale `16` KPI fallback (`47`).
  - `apps/web/public/app.css` — add matching dark/light theme styles for Onboarding Plan, Progress Digest, Privacy Shield category cards, and Backup/Restore controls.
  - `apps/web/public/consumer-ux.js` — new modular zero-`innerHTML` browser ES module wiring Specs 015–016 endpoints cleanly.
  - `apps/web/public/app.js` — integrate `initConsumerUx(...)` into navigation/overview refresh, add Printable HTML Complaint + Cascade Suppression buttons in broker review modal, and reflect verification state badges (`verified_gone` / `reappeared`).
  - `package.json` — extend `verify` script with `node --check apps/web/public/consumer-ux.js`.
  - `apps/web/src/ui-e2e.test.ts` — real Playwright Chromium E2E test exercising AC-1 through AC-6 against a live HTTPS server + isolated synthetic encrypted store.
- **Ordered TDD slices:**
  1. Write failing `apps/web/src/ui-e2e.test.ts` citing `AC-1`..`AC-6` and confirm RED.
  2. Implement `index.html`, `app.css`, `consumer-ux.js`, `app.js`, and `package.json` verify hook.
  3. Run Playwright E2E test + capture dark/light screenshots for visual QA via `vision_analyze`.
  4. Run fresh-context adversarial review (`delegate_task`), address findings, archive spec to `specs/archive/`, sync `docs/VISION.md`, and pass full `npm run verify`.

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `apps/web/src/ui-e2e.test.ts` | Live HTTPS server + headless Chromium verifying rendered Guided Onboarding steps, Progress Digest metrics, and `.ics` calendar download zero-PII content |
| AC-2 | `apps/web/src/ui-e2e.test.ts` | Live Chromium clicking Privacy Shield nav, toggling a module, reloading the page, and asserting persisted checked state |
| AC-3 | `apps/web/src/ui-e2e.test.ts` | Live Chromium exporting encrypted backup, testing wrong-passphrase rejection, running `dryRun` preview, and verifying non-destructive summary counts |
| AC-4 | `apps/web/src/ui-e2e.test.ts` | Live Chromium downloading printable `?format=html` complaint packet (asserting standalone HTML + CSP) and invoking cascade suppression preview/apply |
| AC-5 | `apps/web/src/ui-e2e.test.ts` | Live DOM inspection verifying non-stale `47` / `796` badges, strict `https://` + `noopener noreferrer` links, and static zero-`innerHTML` assertion on `consumer-ux.js` |
| AC-6 | `apps/web/src/ui-e2e.test.ts` | Full `npm run verify` executing `node --check apps/web/public/consumer-ux.js` and Playwright Chromium E2E suite cleanly |
