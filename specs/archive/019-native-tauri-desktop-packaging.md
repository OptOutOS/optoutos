---
id: "019"
title: "Native Tauri 2 desktop packaging and cross-platform CI matrix"
status: implemented
lane: full
created: "2026-12-18"
updated: "2026-12-18"
pr: "#126"
---

# Spec 019: Native Tauri 2 Desktop Packaging

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Archived in `specs/archive/` with `status: implemented` and verified AC-1..AC-6 mappings.

## Problem & Outcome

- **Problem:** Households currently need Node.js 22 or Docker to run Abrogare locally. Non-technical users expect a native one-click desktop installer (`.dmg`, `.msi`/`.exe`, `.AppImage`/`.deb`) that launches the local encrypted engine invisibly, isolates their vault in the OS per-user app-data folder, and tears down cleanly when closed.
- **Outcome:** A thin Rust Tauri 2 native desktop host (`apps/desktop/src-tauri/`), a dedicated port-0 loopback Node host (`apps/web/src/desktop-host.ts`), a zero-PII `GET /api/health` liveness endpoint, OS-specific `ABROGARE_DATA_DIR` vault persistence, pure-Node icon/resource staging (`scripts/stage-desktop-resources.mjs`), and a 3-OS SHA-pinned GitHub Actions matrix (`.github/workflows/desktop-build.yml`) that runs real `cargo test` and native `tauri build` on `ubuntu-24.04`, `windows-latest`, and `macos-latest`.

## Non-Goals

- Does NOT rewrite the `@abrogare/core` engine or `@abrogare/web` Hono server in Rust.
- Does NOT introduce auto-update telemetry, crash reporting, cloud accounts, or any external CDN/analytics.
- Does NOT require Rust/Cargo on developer machines for `npm run verify`.
- Does NOT bundle Playwright browser binaries inside the desktop wrapper; users opt into browser-backed scraping separately.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`; `apps/desktop` launches `@abrogare/web` as an isolated child process with zero JS workspace dependency)
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md`)
- [x] Auth, TLS, Origin, CSP, and vault-only secret boundaries preserved (loopback HTTP `127.0.0.1:<ephemeral-port>` documented exception; session cookie `HttpOnly; SameSite=Strict` and CSRF Origin checks preserved unchanged)

## Acceptance Criteria

- **AC-1:** WHEN the desktop app starts, THE SYSTEM SHALL launch the packaged Node/Hono server bound exclusively to `127.0.0.1` on an OS-assigned ephemeral port after the parent `GO` handshake, health-check `GET /api/health`, and open the WebView only after successful readiness.
- **AC-2:** IF another process already occupies a loopback port, THEN THE SYSTEM SHALL bind a different OS-assigned port without terminating or reconfiguring the other process.
- **AC-3:** WHEN the app exits by window close, application exit, tray Quit, or parent stdin EOF, THE SYSTEM SHALL stop the Node server and its entire process tree within a bounded time, using Windows Job Object containment (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) and Unix process-group termination (`process_group(0)` + `SIGTERM`/`SIGKILL`).
- **AC-4:** WHILE the desktop WebView is active, THE SYSTEM SHALL restrict local navigation and CSP access to the selected `127.0.0.1` server, AND SHALL open validated external HTTPS links through the system browser (`tauri-plugin-opener`) rather than navigating the privileged WebView.
- **AC-5:** WHEN the desktop server resolves its persistent data directory, THE SYSTEM SHALL use the OS-specific per-user app-data directory supplied through `ABROGARE_DATA_DIR` and preserve the encrypted vault across restarts and upgrades.
- **AC-6:** WHEN `npm run verify` runs without Rust installed, THE SYSTEM SHALL run structural, config, and executable lifecycle tests without invoking Cargo; WHEN the desktop CI matrix runs, THE SYSTEM SHALL execute real `cargo test` and native Tauri 2 builds on Ubuntu 24.04, Windows, and macOS.

## Boundaries & Failure Modes

- **Pre-conditions:** Compiled `packages/core/dist` and `apps/web/dist`; Node 22 runtime binary available (bundled in `resources/node/` for packaged builds).
- **Post-conditions:** WebView loads `http://127.0.0.1:<actual_port>`, vault persists at `<ABROGARE_DATA_DIR>/household.enc.json`, and zero Node child processes survive after app exit.
- **Failure / undefined cases:** Missing `GO` handshake (times out and exits non-zero), non-loopback or port-0 readiness payload (rejected fail-closed), `/api/health` non-200 or timeout (kills child and aborts window creation), non-HTTPS or wrong-port navigation (`file:`, `javascript:`, `data:`, external `http://`, other loopback ports — blocked fail-closed).

## Open Questions

None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `packages/core/src/env.ts` + `env.test.ts` — honor `ABROGARE_DATA_DIR` (and legacy `OPTOUTOS_DATA_DIR`) in `resolveDefaultDataDir()`.
  - `apps/web/src/server.ts` — add unauthenticated, zero-PII, `no-store` `GET /api/health` liveness endpoint.
  - `apps/web/src/desktop-host.ts` — port-0 loopback Node entry point with `--wait-for-go` stdin handshake, readiness frame, and idempotent shutdown.
  - `apps/desktop/src-tauri/` — Tauri 2 Rust host (`Cargo.toml`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `src/main.rs`, `src/lib.rs`) + minimal offline splash page (`apps/desktop/splash/index.html`).
  - `scripts/stage-desktop-resources.mjs` — pure-Node brand icon generator and production resource stager.
  - `.github/workflows/desktop-build.yml` — 3-OS SHA-pinned Cargo test + Tauri 2 bundle matrix.
  - `apps/web/src/desktop-packaging.test.ts` — live child-process + structural/security test suite covering AC-1..AC-6.
- **Ordered TDD slices:**
  1. `ABROGARE_DATA_DIR` + `GET /api/health` + `desktop-host.ts` (AC-1, AC-2, AC-5).
  2. Tauri 2 Rust supervisor, Job Object / process-group containment, tray, and navigation policy (AC-3, AC-4).
  3. Staging script + 3-OS GitHub Actions Cargo/Tauri matrix + live executable Vitest suite (AC-6).

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `apps/web/src/desktop-packaging.test.ts` | Live spawned `apps/web/dist/desktop-host.js` process with `--wait-for-go`, `GO\n`, framed stdout parse, and real `fetch("http://127.0.0.1:<port>/api/health")` |
| AC-2 | `apps/web/src/desktop-packaging.test.ts` | Live TCP listener occupying a loopback port while `startDesktopHost()` binds a distinct OS-assigned port |
| AC-3 | `apps/web/src/desktop-packaging.test.ts` | Live stdin-EOF shutdown verifying exit code `0` and closed TCP port within 4s + Rust `lib.rs` containment checks |
| AC-4 | `apps/web/src/desktop-packaging.test.ts` | `tauri.conf.json` CSP/capability checks + Rust `cargo test` `classify_navigation` adversarial URL tests |
| AC-5 | `apps/web/src/desktop-packaging.test.ts` | Live multi-launch `desktop-host.js` vault creation & reload round-trip inside isolated temp `ABROGARE_DATA_DIR` + `packages/core/src/env.test.ts` |
| AC-6 | `apps/web/src/desktop-packaging.test.ts` | Local `npm run verify` without Cargo + hosted 3-OS GitHub Actions (`ubuntu-24.04`, `windows-latest`, `macos-latest`) `cargo test` & native Tauri 2 installer bundles |
