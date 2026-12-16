---
id: "003"
title: "Built-in out-of-the-box Cloudflare and Turnstile solver via patchright"
status: implemented
lane: full
created: "2026-12-15"
updated: "2026-12-15"
pr: "#76"
---

# Spec 003: Built-In Out-of-the-Box Cloudflare & Turnstile Solver

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `THREAT_MODEL.md`, `docs/FLARESOLVERR.md`,
> `docs/DOCKER.md`, `docs/BROKER_STATUS.md`, and `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** Non-technical users deploying OptOutOS out of the box hit Cloudflare passive JS interstitials and interactive Turnstile challenges on `thatsthem`, `beenverified`, `advancedbackgroundchecks`, `searchpeoplefree`, `spokeo`, and `infotracer`. Requiring separate FlareSolverr/Byparr and EzSolver containers burns 400–600 MB of idle RAM on low-memory NAS hosts, breaks non-technical usability, and old FlareSolverr itself now fails on Cloudflare-gated brokers such as `advancedbackgroundchecks`.
- **Outcome:** Ship an on-demand, locally-run built-in solver in `@optoutos/core` using `patchright` (patched Chromium reusing the pre-installed Playwright browser binary) with automatic on-demand `Xvfb` display management on headless Linux/Docker. Out of the box (`OPTOUTOS_BUILTIN_SOLVER` unset or enabled), challenged brokers clear Cloudflare interstitials and Turnstile widgets automatically with zero sidecars, while `FLARESOLVERR_URL` and `TURNSTILE_SOLVER_URL` remain supported as optional external overrides.

## Non-Goals

- Do NOT integrate any third-party paid or cloud CAPTCHA-solving API (2Captcha, CapSolver, Anti-Captcha, NopeCHA, Scrappey, etc.); `BANNED_CAPTCHA_DEPENDENCY_PATTERNS` remains strictly enforced.
- Do NOT attempt to bypass flat Cloudflare IP/ASN bans (`Attention Required!` / Error 1005) or reCAPTCHA v2 opt-out forms; those SHALL continue to fail closed to `requires_manual_verification`.
- Do NOT keep an idle Chromium or `Xvfb` process running in the background; every built-in solve SHALL launch ephemerally and close in `finally`.
- Do NOT download a second Chromium binary during `npm ci` or Docker build; `patchright` SHALL reuse the existing Playwright Chromium installation.

## Invariants Checked

- [x] Privacy-minimization gate (`runRemoval()` score >= 0.6, `MIN_EVIDENCE_WEIGHT` 0.85, fail-closed cooldowns)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`)
- [x] Anti-bot policy preserved: locally-run real browser only, never paid external CAPTCHA APIs (`THREAT_MODEL.md`)
- [x] Container hardening preserved: non-root `pwuser`, `--cap-drop=ALL`, `--read-only`, `--security-opt=no-new-privileges:true`, `--tmpfs /tmp`

## Acceptance Criteria

- **AC-1:** WHEN `isBuiltinSolverEnabled()` is evaluated with no vault override and `OPTOUTOS_BUILTIN_SOLVER` unset, THE SYSTEM SHALL return `true` (enabled out of the box); WHEN `OPTOUTOS_BUILTIN_SOLVER` is `"0"`, `"false"`, or `"off"` (or vault setting `builtinSolverEnabled` is `false`), THE SYSTEM SHALL return `false` and fail closed without launching a solver browser.
- **AC-2:** WHEN `BuiltinBrowserSolver.solve(url)` or `solveTurnstile(sitekey, siteurl)` is invoked, THE SYSTEM SHALL validate that the target URL uses `https://`, contains no embedded credentials, and does not target loopback, RFC1918 private, link-local, or cloud-metadata IP/host ranges; SHALL serialize concurrent solves through a single-slot mutex (`maxConcurrent = 1`) to protect low-RAM NAS hosts; SHALL launch an isolated, blank ephemeral `patchright` browser context with zero vault/session cookies; AND SHALL close the browser (and any on-demand Linux `Xvfb` process) in `finally`.
- **AC-3:** WHEN `resolveChallengePageSolver()` or `resolveTurnstileSolver()` is invoked, THE SYSTEM SHALL prefer an explicitly configured external solver (`FLARESOLVERR_URL` / `TURNSTILE_SOLVER_URL`), automatically fall back to the built-in solver if the external solver fails while built-in solving is enabled, use the built-in solver directly when no external URL is configured and built-in solving is enabled, and return `undefined` when both are disabled/unconfigured.
- **AC-4:** WHEN `advancedbackgroundchecks`, `beenverified`, `thatsthem`, `searchpeoplefree`, `spokeo`, or `infotracer` encounters a Cloudflare JS interstitial or Turnstile challenge during `search()` (or BeenVerified's 13-state `/svc/optout/search/` path), THE SYSTEM SHALL invoke the unified solver resolution path, preserve HTTP 429 as `WAF_RATE_LIMITED` for throttler cooldowns, and fail closed with `SearchBlockedError` (preserving `{ cause: err }` without leaking target search URLs/PII in error messages) if the page remains challenged or flat-blocked.
- **AC-5:** WHEN `GET /api/system/status` or `GET/PUT /api/settings` is called on the Web UI, THE SYSTEM SHALL expose and persist `builtinSolverEnabled` (default `true`) inside the encrypted household vault settings, apply and clear runtime built-in solver state on unlock/lock, and display clear non-technical status (`Built-in (Ready)`, `External`, or `Off`) in the Engine Status sidebar and Settings modal.
- **AC-6:** WHEN the Docker image is built and smoke-tested in CI under CIS-hardened flags (`--cap-drop=ALL --read-only --tmpfs /tmp:rw,noexec,nosuid,size=256m --security-opt=no-new-privileges:true` as non-root `pwuser`), THE SYSTEM SHALL provide `Xvfb` and `patchright` reusing `/ms-playwright` Chromium and pass an automated hardened container smoke test launching headed `patchright` under on-demand `Xvfb`.
- **AC-7:** WHEN `npm run verify` runs across all workspaces, THE SYSTEM SHALL pass build, Rslint, typecheck, all unit/architecture/hygiene/spec tests deterministically offline without spawning live browsers, AND canonical docs (`THREAT_MODEL.md`, `docs/FLARESOLVERR.md`, `docs/DOCKER.md`, `docs/BROKER_STATUS.md`, `docs/ROADMAP.md`) SHALL reflect the built-in solver before merge.

## Boundaries & Failure Modes

- **Pre-conditions:** Node 22+, Playwright Chromium installed (reused by `patchright`), and `Xvfb` available on headless Linux hosts (pre-installed in `Dockerfile`).
- **Post-conditions:** Out-of-the-box `docker compose up -d` or local Web/CLI runs clear Cloudflare interstitials and Turnstile challenges on `thatsthem`, `beenverified`, `advancedbackgroundchecks`, `searchpeoplefree`, `spokeo`, and `infotracer` without external solver sidecars.
- **Failure / undefined cases:** Invalid/SSRF target URLs throw `BuiltinSolverError` before browser launch; missing Chromium binary or missing `Xvfb` on headless Linux fails closed with a bounded, non-PII `BuiltinSolverError`; flat Cloudflare IP/ASN blocks (`Attention Required!`, Error 1005) fail closed without infinite retries; HTTP 429 passes through to `WAF_RATE_LIMITED`; external solver misconfiguration falls back cleanly to built-in when enabled.

## Verification

- **AC-1, AC-2, AC-3:** `packages/core/src/builtin-solver.test.ts` — env/vault precedence and default-on, SSRF/URL validation, single-slot mutex serialization, ephemeral context + Xvfb teardown on success and error, external-first with built-in fallback, misconfigured-external fallback, sanitized fallback errors, and fail-closed when disabled.
- **AC-4:** `packages/core/src/brokers/beenverified.test.ts`, `packages/core/src/brokers/thatsthem.test.ts` — out-of-the-box built-in solver wiring across Cloudflare/Turnstile broker adapters, 429 rate-limit passthrough, and 2026 Tailwind DOM parsing.
- **AC-5:** `apps/web/src/settings-routes.test.ts` — `GET /api/system/status` (`builtinSolverEnabled`, `builtinSolverAvailable`), encrypted vault persistence via `PUT /api/settings`, lock-time reset to defaults, and Web UI toggle/status wiring.
- **AC-6, AC-7:** `packages/core/src/builtin-solver.test.ts` — deterministic verification that `Dockerfile` guarantees `Xvfb`, `.github/workflows/ci.yml` runs the CIS-hardened `--cap-drop=ALL --read-only` `patchright` + `withVirtualDisplay` container smoke test, and canonical docs (`THREAT_MODEL.md`, `docs/FLARESOLVERR.md`, `docs/DOCKER.md`, `docs/BROKER_STATUS.md`, `docs/ROADMAP.md`) document the built-in solver. Live oracle also verified compiled `@optoutos/core` adapters against synthetic `John Smith` queries on `thatsthem` (3 candidates), `advancedbackgroundchecks` (19 candidates), `beenverified` (30 candidates), and Cloudflare's test Turnstile widget (`1x00000000000000000000AA`) with zero external solver URLs configured.

## Open Questions

None.
