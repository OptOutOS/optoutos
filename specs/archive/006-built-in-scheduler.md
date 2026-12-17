---
id: "006"
title: "Built-in In-App Scheduler for Recurring Re-Scans and Reply Sync"
status: implemented
lane: full
created: "2026-12-16"
updated: "2026-12-16"
pr: ""
---

# Spec 006: Built-in In-App Scheduler for Recurring Re-Scans and Reply Sync

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/DESIGN.md` / `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** Data brokers continuously re-populate deleted profiles from refreshed public-record sources, yet OptOutOS currently expects users to configure host `cron` / Task Scheduler or trigger every re-scan manually. Non-technical users on Docker, NAS, or desktop setups need automatic recurring re-checks and broker email-reply syncs out of the box (a top-3 parity gap present in 14/15 benchmarked competitors).
- **Outcome:** OptOutOS ships an opt-in, vault-configured **Built-in In-App Scheduler** in `@optoutos/core` and `apps/web` that automatically runs **search-only (`dryRun: true`)** due broker re-checks and IMAPS reply syncs on a configurable cadence while the vault is unlocked — with single-flight locking, exclusion enforcement, instant lock-time abort/scrub, non-PII status API & MCP visibility, and simple Settings UI controls.

## Non-Goals

- **No unattended opt-out submissions or automatic SMTP email sending:** Scheduled ticks SHALL NEVER submit web-form opt-outs or send deletion emails automatically; human review remains mandatory.
- **No plaintext passphrase persistence or background unlock:** The scheduler NEVER stores vault passphrases or decrypts the household vault while locked.
- **No external cron daemon, Redis, or database dependency:** Runs purely in-process using Node timers inside `@optoutos/core` / `apps/web`.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns) — scheduled runs hardcode `dryRun: true`
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, API scheduler telemetry, error URLs, or MCP output
- [x] Layering preserved (`apps/web` depends only on `packages/core`; core scheduler logic lives in `packages/core/src/scheduling/`)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved (scheduler stops, aborts, and wipes state immediately on vault lock or server shutdown)

## Acceptance Criteria

- **AC-1:** WHEN `HouseholdSettings.scheduler` is persisted in the encrypted household store (`enabled`, `tickIntervalMinutes` 15–10080, `recheckIntervalDays` 7–365, `syncImapReplies`, optional `includeBrokerIds`), THE SYSTEM SHALL validate bounds strictly via Zod, default `enabled` to `false` (opt-in), default `tickIntervalMinutes` to `360` (6h), default `recheckIntervalDays` to `100`, default `syncImapReplies` to `true`, and survive full AES-256-GCM encrypt/decrypt round-trips.
- **AC-2:** WHEN `isDue()` or `countDueBrokerPairs()` evaluates due pairs with a custom `recheckIntervalDays` override, THE SYSTEM SHALL honor that household cadence and SHALL exclude any broker where `isBrokerExcluded(household, brokerId)` is true (including Tier A ↔ Tier B alias exclusions).
- **AC-3:** WHEN `runScheduledChecks()` executes, THE SYSTEM SHALL skip excluded brokers (reporting `excludedCount`), honor `recheckIntervalDays`, abort cleanly on `AbortSignal`, serialize household saves via `serializeSave`, preserve sibling `brokerRunHistory` metadata, and tag `.runs.jsonl` entries with non-PII `evidence.scheduled = true`.
- **AC-4:** WHEN `InAppScheduler` executes a scheduled or manual (`triggerNow`) tick, THE SYSTEM SHALL hardcode `dryRun: true` (SHALL NEVER submit opt-outs or send SMTP mail), run due Tier A searches, optionally sync IMAPS broker replies when `syncImapReplies` and IMAPS are configured, and enforce single-flight mutual exclusion (`skipped_busy` if another run is active).
- **AC-5:** IF the vault is locked (at tick time, via manual lock, or via idle-timeout lock) or the server shuts down, THEN THE SYSTEM SHALL immediately stop the scheduler timer, abort any in-flight scheduled run, clear in-memory tick history, and SHALL NOT perform any disk decrypt or broker/IMAP network request while locked (`skipped_locked`).
- **AC-6:** WHEN an authenticated Web UI client calls `GET /api/scheduler`, `POST /api/scheduler/run-now`, `PUT /api/settings` (with `scheduler`), or `GET /api/system/status`, THE SYSTEM SHALL enforce authentication + `423 Locked` (and `200` with masked/zeroed scheduler fields on `/api/system/status` while locked) + `409 Conflict` (when a run is already active), serialize settings writes via `withStoreWriteLock`, reconfigure the live scheduler immediately, and return strictly non-PII scheduler telemetry (zero names, emails, addresses, or profile URLs).
- **AC-7:** WHEN a Tier 1 MCP client calls `optoutos_get_dashboard_summary`, THE SYSTEM SHALL include non-PII aggregate `scheduler` state (`enabled`, `tickIntervalMinutes`, `recheckIntervalDays`, `syncImapReplies`, `duePairsCount`) passing `assertNoPiiLeak()`.
- **AC-8:** WHEN a user opens Engine & Privacy Settings in the Web UI, THE SYSTEM SHALL render accessible zero-`innerHTML` controls for Built-in Scheduler toggle, check frequency, re-check interval days, IMAPS reply sync toggle, live status readout, and `"Run Due Checks Now"` action, plus a sidebar status badge that clears on vault lock.

## Boundaries & Failure Modes

- **Pre-conditions:** Vault must be unlocked (`resolveHouseholdContext() !== null`) for any tick to run; IMAPS reply sync runs only when `syncImapReplies: true` and IMAPS transport is configured.
- **Post-conditions:** Updated `brokerRunHistory` and `emailRequests` survive encrypted vault reload; non-PII `.runs.jsonl` records `{ scheduled: true }`; timers are `.unref()`'d and cleared on lock/shutdown so Node exits cleanly.
- **Failure / undefined cases:** Invalid settings bounds (`tickIntervalMinutes < 15`, `recheckIntervalDays < 7` or `> 365`, unknown broker IDs) fail closed with `400`; locked vault returns `423` on routes and `skipped_locked` on ticks; concurrent manual run returns `409` on `/api/scheduler/run-now` and `skipped_busy` on timer ticks; adapter or IMAPS errors are sanitized via `sanitizeErrorText()` and never crash the scheduler loop.

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `packages/core/src/people/types.ts` & `packages/core/src/people/settings.ts` (+ `settings.test.ts`) — `SchedulerSettingsSchema`, defaults, validation, and effective settings resolution.
  - `packages/core/src/scheduling/scheduler.ts`, `run-scheduled.ts`, and new `in-app-scheduler.ts` (+ tests) — alias-aware exclusion skipping, configurable `recheckIntervalDays`, `countDueBrokerPairs()`, `InAppScheduler` single-flight engine with IMAPS sync & lock abort.
  - `packages/core/src/mcp/server.ts` (+ `server.test.ts`) — non-PII `scheduler` summary on `optoutos_get_dashboard_summary`.
  - `packages/core/src/index.ts` — export scheduler types and `InAppScheduler`.
  - `apps/web/src/server.ts` (+ `apps/web/src/scheduler-routes.test.ts`) — wire `InAppScheduler` lifecycle (unlock/settings/lock/shutdown), `GET /api/scheduler`, `POST /api/scheduler/run-now`, `PUT /api/settings` `scheduler` support, and `/api/status` telemetry.
  - `apps/web/public/{index.html,app.js,app.css}` — Built-in Scheduler card in Engine & Privacy Settings modal + sidebar indicator + lock scrub.
  - `docs/SCHEDULING.md`, `docs/DESIGN.md`, `docs/ROADMAP.md`, `docs/MCP.md`, `README.md` — sync canonical docs.
- **Ordered TDD slices:**
  1. Core settings schema & resolution (`AC-1`).
  2. Core `isDue` / `countDueBrokerPairs` / `runScheduledChecks` exclusions, cadence, abort, and audit tags (`AC-2`, `AC-3`).
  3. Core `InAppScheduler` engine: hardcoded `dryRun: true`, single-flight concurrency, IMAPS reply sync, lock abort/scrub (`AC-4`, `AC-5`).
  4. MCP `optoutos_get_dashboard_summary` scheduler telemetry (`AC-7`).
  5. Web API routes, server lifecycle wiring, and Settings UI + live browser verification (`AC-6`, `AC-8`).

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/people/settings.test.ts` | Real `LocalEncryptedFileStore` AES-256-GCM round-trip + invalid-bound rejection |
| AC-2 | `packages/core/src/scheduling/scheduler.test.ts` | Custom cadence boundaries + Tier A ↔ Tier B alias exclusion verification |
| AC-3 | `packages/core/src/scheduling/run-scheduled.test.ts` | Real temp encrypted store + `.runs.jsonl` inspection (`scheduled: true`, exclusions skipped, abort mid-run) |
| AC-4 | `packages/core/src/scheduling/in-app-scheduler.test.ts` | Fake clock/timers + spy verifying `optOut` never called, single-flight `skipped_busy`, IMAPS sync updates |
| AC-5 | `packages/core/src/scheduling/in-app-scheduler.test.ts` | Mid-run `stop()` abort + locked-state zero-I/O assertion + tick-history scrub |
| AC-6 | `apps/web/src/scheduler-routes.test.ts` | Live local Hono server + real encrypted vault + auth/423/409/non-PII telemetry + lock stops scheduler |
| AC-7 | `packages/core/src/mcp/server.test.ts` | Live `McpServer` client call + `assertZeroSyntheticPii()` on `scheduler` summary |
| AC-8 | `apps/web/src/scheduler-routes.test.ts` | Live headless Chromium DOM test toggling scheduler settings, triggering Run Due Checks Now, and verifying vault-lock scrub |
