---
id: "009"
title: "Privacy Command Dashboard, Unified Needs You Inbox, & Unattended Scheduler"
status: implemented
lane: full
created: "2026-12-17"
updated: "2026-12-17"
pr: "https://github.com/OptOutOS/optoutos/pull/96"
---

# Spec 009: Privacy Command Dashboard, Unified "Needs You" Inbox, & Unattended Scheduler

## Problem & Outcome

Two foundational gaps undermine OptOutOS's usability as an out-of-the-box, set-and-forget household privacy platform:

1. **No real Privacy Command Dashboard or cross-household action queue:** Unlocking the Web UI drops users onto the `Household` member CRUD screen instead of an executive status overview. There is no household-wide removal pipeline summary, no unified cross-person "Needs You" inbox surfacing confirmation links, broker ID/form demands, overdue statutory deadlines, matches waiting for review, or California DROP actions in one place.
2. **UI idle auto-lock kills unattended scheduled scans:** `lockSession("idle_timeout")` currently wipes the vault session and stops `InAppScheduler`, forcing users to disable Session Idle Auto-Lock (`0`) just to let background scans run — weakening browser security instead of separating browser session lock from unattended search-only scheduling.

**Outcome:** Unlocking OptOutOS lands on a real **Privacy Command Dashboard** showing household-wide removal progress, 6 live KPIs, a filterable unified "Needs You" action queue with one-click deep links, per-member health cards, and recent non-PII activity — while unattended search-only scans keep running safely across browser idle auto-lock (and manual **Lock** still wipes server RAM immediately).

## Non-Goals

- Auto-submitting broker opt-outs or automatically sending deletion emails during scheduled ticks (scheduled passes remain hardcoded `dryRun: true`).
- Adding external charting libraries, third-party CDNs, or cloud telemetry.
- Changing manual **Lock** (`POST /api/lock`) semantics — manual Lock MUST still immediately wipe all keys from server memory and abort in-flight background work.

## Acceptance Criteria

- **AC-1:** (Household Dashboard & Pipeline Aggregation) WHEN `buildHouseholdDashboard()` evaluates a household, THE SYSTEM SHALL compute accurate household-wide removal pipeline counts (`removedOrClear`, `inProgress`, `needsAction`, `notCheckedOrDue`) across all household members and non-excluded active Tier A brokers plus tracked Tier B / custom broker email requests, per-person health rollups, overall coverage percentage, and due re-scan totals without mutating the household store.
- **AC-2:** (Unified Cross-Household "Needs You" Prioritized Queue) WHEN any household member has an overdue statutory email deadline (`10bd` receipt ack, `15bd` opt-out, `45d` deletion, or `90d` extension), an active broker reply requiring human action (`click_link`, `wants_id`, `wants_details`, `use_form`, `refused`, `bounced`), an unaddressed broker listing match (`requires_manual_verification` or recorded match candidate without an active removal/email), or a pending California Delete Act DROP action, THE SYSTEM SHALL emit prioritized `NeedsYouItem` entries sorted strictly by urgency (`critical` > `high` > `medium` > `low`) and age, with plain-English reason, next-step guidance, and structured jump targets (`personId`, `brokerId`, `actionKind`).
- **AC-3:** (Decoupled Unattended Scheduler on UI Idle Auto-Lock) WHEN `scheduler.enabled` and `scheduler.keepRunningWhenLocked` (default `true`) are enabled and the browser session expires via `idle_timeout`, THE SYSTEM SHALL lock the Web UI immediately (invalidating the session cookie and returning `423` on all authenticated `/api/*` endpoints including `/api/dashboard` and `/api/scheduler/run-now`), SHALL continue executing scheduled search-only (`dryRun: true`) ticks and read-only IMAPS reply syncs via an isolated server-internal scheduler context, and SHALL immediately wipe both the UI session and background scheduler key and abort in-flight ticks whenever the user invokes manual `POST /api/lock`.
- **AC-4:** (Authenticated `GET /api/dashboard` & Settings Validation) WHEN an unlocked authenticated client calls `GET /api/dashboard`, THE SYSTEM SHALL return the complete dashboard summary, prioritized `needsYou` queue, per-person progress rollups, recent non-PII activity feed, and scheduler state (`423` when locked, `401` without valid session cookie); WHEN `PUT /api/settings` receives `scheduler.keepRunningWhenLocked`, THE SYSTEM SHALL validate it as boolean or null (`400` on invalid types) and persist it inside the encrypted household vault.
- **AC-5:** (Tier 1 PII-Free MCP Dashboard Alignment) WHEN `optoutos_get_dashboard_summary` runs via MCP, THE SYSTEM SHALL include non-PII aggregate `pipeline` counts and `needsYou` totals (`total`, `bySeverity`, `byCategory`) enforced by `assertNoPiiInMcpOutput` with zero household PII leaked.
- **AC-6:** (Real Dashboard Landing UI & Zero-`innerHTML` Controls) WHEN unlocking the Web UI, THE SYSTEM SHALL land on a dedicated **Dashboard** view (`#overview-screen`, first sidebar item with live Needs You badge) featuring a proportional stacked pipeline bar, 6 live KPI cards, filterable Unified "Needs You" Inbox with one-click deep-link buttons to the exact person/broker/action, per-person health cards, recent activity feed, and Settings toggle for unattended scans while UI auto-locks — using zero `innerHTML` and synced `docs/SCHEDULING.md`.

## Boundaries & Failure Modes

- **Unattended local-file threat model transparency:** Keeping the vault key in server RAM after UI idle auto-lock protects against walk-up browser access while allowing background scans, whereas manual **Lock** (`POST /api/lock`) clears all keys from server RAM. Settings copy and `docs/SCHEDULING.md` MUST document this distinction honestly; users who require zero RAM retention on idle can uncheck `keepRunningWhenLocked`.
- **No accidental PII exposure while locked:** `GET /api/system/status` while locked MUST NOT expose person counts, broker names, or Needs You items — only boolean `scheduler.backgroundActive` when unattended mode is active.
- **Empty household / zero runs:** `buildHouseholdDashboard()` MUST handle an empty household or zero run history cleanly (`0` counts, empty `needsYou`, `0%` progress, no division-by-zero).

## Invariants Checked

- **Zero central PII / fail-closed HTTP boundary:** UI idle auto-lock MUST immediately invalidate the browser session cookie and return `423 Locked` on all `/api/people`, `/api/dashboard`, `/api/settings`, `/api/scheduler`, `/api/scheduler/run-now`, and email/run endpoints.
- **Hard manual Lock:** Clicking **Lock** (`POST /api/lock`) MUST wipe both the UI session and any background scheduler credential reference, increment the generation counter, and abort in-flight ticks immediately.
- **Search-only unattended ticks:** Scheduled runs MUST remain hardcoded `dryRun: true` (never auto-submitting opt-outs or sending SMTP deletion emails).
- **Zero-PII MCP & audit logs:** `optoutos_get_dashboard_summary` and `.runs.jsonl` MUST remain strictly PII-free (verified by `assertNoPiiInMcpOutput` and `JsonlRunLogger`).
- **Zero `innerHTML`:** All new Dashboard DOM rendering in `apps/web/public/app.js` MUST use safe DOM APIs (`createElement`, `textContent`, `replaceChildren`).

## Verification

- Unit tests (`packages/core/src/dashboard/summary.test.ts`): AC-1, AC-2 (empty household, pipeline buckets, excluded brokers skipped, urgency sorting across overdue clocks including 90-day statutory extensions, `click_link`/`wants_id`/`use_form`/`refused`, unaddressed matches, CA DROP pending).
- Web integration tests (`apps/web/src/overview-dashboard-routes.test.ts`): AC-3, AC-4, AC-6 (423 locked / 401 unauth / 200 unlocked `GET /api/dashboard`, concurrent manual Lock fail-closed, idle-timeout UI lock + background tick still executes while scrubbing `savedSettings`, manual `POST /api/lock` wipes key & aborts tick/save, `keepRunningWhenLocked: false` stops scheduler on idle timeout, zero `innerHTML` UI assertions).
- Supporting core regression tests (`packages/core/src/people/settings.test.ts`, `packages/core/src/people/local-file-store.test.ts`): `keepRunningWhenLocked` defaults and `AbortSignal` pre-rename save cancellation.
- MCP test (`packages/core/src/mcp/server.test.ts`): AC-5 (`needsYou` + `pipeline` aggregates present with zero PII).
- Full gate: `npm run verify`, fresh-context adversarial review (`delegate_task`), and hosted GitHub Actions CI.
