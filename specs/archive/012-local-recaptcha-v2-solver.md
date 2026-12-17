---
id: "012"
title: Built-In Local ONNX reCAPTCHA v2 Solver & Optional FOSS Sidecar
status: implemented
lane: full
created: 2026-12-17
updated: 2026-12-17
---

# Spec 012 — Built-In Local ONNX reCAPTCHA v2 Solver & Optional FOSS Sidecar

## Problem & Outcome

Several high-priority people-search brokers (including `AdvancedBackgroundChecks`, `USPhonebook`, `TruePeopleSearch`, `FastPeopleSearch`, `UnMask`, and `Veripages`) gate `search()` and/or `optOut()` behind Google reCAPTCHA v2 checkbox and image-grid challenges (Issue `#12`). Abrogare currently solves Cloudflare interstitials and Turnstile locally (`builtin-solver.ts`, `turnstile-solver.ts`, `turnstile-page-helper.ts`), but had no local reCAPTCHA v2 solver, forcing every reCAPTCHA-protected broker flow to fail closed immediately.

**Outcome:** Shipped a pure-Node, zero-API, locally runnable reCAPTCHA v2 solver powered by `onnxruntime-node` (MIT) and a SHA-256-pinned 14-class AGPL-3.0 YOLOv8s-cls ONNX tile classifier (`VeyraAgent/recaptcha_cls_s.onnx`, `19.46 MB`), plus an optional self-hosted FOSS HTTP sidecar (`ABROGARE_RECAPTCHA_SOLVER_URL`, e.g., MIT `VeyraAgent/cf-solver`). Both `search()` (`solvePage()`) and `optOut()` (`resolveRecaptchaOnPage()`) can clear reCAPTCHA v2 locally without paid CAPTCHA farms, cloud LLMs, or external transcription APIs, while failing closed cleanly on lockouts or errors.

## Non-Goals

- **No paid or hosted CAPTCHA APIs:** `2Captcha`, `Anti-Captcha`, `CapSolver`, `CapMonster`, `DeathByCaptcha`, `NopeCHA`, `Scrappey`, `RuCaptcha`, and cloud audio-transcription services (e.g., Meta `wit.ai`) remain permanently forbidden.
- **No reCAPTCHA v3 or Enterprise score-farming:** This spec targets interactive reCAPTCHA v2 (`api2/anchor` + `api2/bframe`) only.
- **No live adapter submission flipping yet:** Converting dry-run `optOut()` flows on `AdvancedBackgroundChecks` or `USPhonebook` into live email-confirm submissions remains in Spec 014 / Spec 015 so Spec 012 stays focused on the reusable solver engine and avoids merge conflicts with open Spec 011 (PR `#98`).
- **No native image-processing dependencies (`sharp`, `canvas`, `opencv`):** Tile extraction runs directly in Chromium's `<canvas>` inside `bframe`, keeping Docker builds lean and multi-arch (`amd64` + `arm64`) safe.

## Invariants Checked

- **Zero PII leakage in errors/logs:** Solver errors expose only `safeHostForError(url)` (hostname), never paths, query strings, household PII, or tokens.
- **Strict SSRF & DNS-rebinding guards:** Every target `siteurl` validated via `validateSolverTargetUrl()` + `assertPublicDnsResolution()` before browser launch or sidecar dispatch.
- **Strict model integrity:** Every default/cached `.onnx` model is verified against its pinned SHA-256 (`164a4935030fe88cb6b7d56abe06b6572d1a85a7fcbecc4a7edeff4b166d987d`) before `InferenceSession.create()`; corrupted or tampered downloads are deleted immediately and rejected.
- **Fail-closed on lockout or error:** Automated-query lockouts (`.rc-doscaptcha-body-text`, `"Try again later"`), unsupported CAPTCHA types (`hCaptcha`), timeouts, or disabled solvers return structured `{ solved: false }` / throw typed errors so callers fall back safely to `requires_manual_verification` or `ANTIBOT_BLOCKED`.
- **Single-browser serialization:** Standalone `BuiltinBrowserSolver.solveRecaptcha()` shares `runExclusive()` so Synology NAS / low-RAM containers never spawn parallel Chromium + ONNX instances.

## Acceptance Criteria

- **AC-1:** Local ONNX 14-Class Classifier & Deterministic Tile Selection — `packages/core/src/recaptcha-onnx.ts` SHALL map standard reCAPTCHA v2 image-challenge prompt phrases (all 14 classes plus plurals and synonyms such as `fire hydrant`, `pedestrian crossing`, `traffic signal`, `palm tree`, `hills`, and `vehicles`) to exact class indices, convert tile RGB/RGBA pixel buffers into NCHW `[0, 1]` `Float32Array` tensors, run local CPU inference via `onnxruntime-node` with capped CPU thread counts (`intraOpNumThreads <= 2`, `interOpNumThreads = 1`), and deterministically select matching tile indices without any external API call.
- **AC-2:** SHA-256-Pinned Model Resolution & Offline Support — `ensureRecaptchaModel()` SHALL resolve the classifier in order: (1) explicit `ABROGARE_RECAPTCHA_MODEL_PATH` / `OPTOUTOS_RECAPTCHA_MODEL_PATH` (verifying `ABROGARE_RECAPTCHA_MODEL_SHA256` when supplied, failing closed if missing/unreadable), (2) pre-baked container file `/app/models/recaptcha_cls_s.onnx` (SHA-256 verified), (3) cached `<dataDir>/models/recaptcha_cls_s.onnx` (SHA-256 verified; downloaded over HTTPS only when `ABROGARE_RECAPTCHA_AUTO_DOWNLOAD !== "0"`, verified via temp file before atomic rename, deleted immediately on mismatch). It SHALL NEVER load an unverified default model.
- **AC-3:** In-Page reCAPTCHA v2 Detection, Solving, & Lockout Protection — `packages/core/src/recaptcha-page-helper.ts` SHALL detect reCAPTCHA v2 widgets and extract sitekeys (`detectRecaptchaV2OnPage`), crop challenge tiles via in-page `<canvas>` supporting `rc-image-tile-33` (static 3×3), `rc-image-tile-11` (dynamic replaced tiles), and bounded reloading of `rc-image-tile-44` (4×4 grids), handle both static and dynamic fade-in 3×3 challenges with separate challenge-round and fade-in sub-pass budgets, immediately fail closed on Google automated-query lockouts without retry storms, and support token injection (`injectRecaptchaTokenOnPage`) into `g-recaptcha-response` textareas and `___grecaptcha_cfg` callbacks.
- **AC-4:** Optional Self-Hosted FOSS Sidecar Client — `packages/core/src/recaptcha-solver.ts` SHALL implement `RecaptchaSolverClient` configured via `ABROGARE_RECAPTCHA_SOLVER_URL` (with `OPTOUTOS_RECAPTCHA_SOLVER_URL` fallback) targeting MIT `VeyraAgent/cf-solver`-compatible `GET /health` and `POST /solve` endpoints. It SHALL reject commercial/paid CAPTCHA-solving and cloud-transcription hostnames (`2captcha`, `anti-captcha`, `capsolver`, `capmonster`, `deathbycaptcha`, `nopecha`, `rucaptcha`, `scrappey`, `wit.ai`, etc.), reject malformed sitekeys and non-public `siteurl`s, redact paths/queries from error strings, and respect request timeouts.
- **AC-5:** `BuiltinBrowserSolver` & Unified `search()` + `optOut()` Wiring — `packages/core/src/builtin-solver.ts` SHALL expose `BuiltinBrowserSolver.solveRecaptcha(sitekey, siteurl, timeoutSeconds?)` and `resolveRecaptchaSolver(env, probe)` (preferring configured external FOSS sidecar with built-in fallback), AND `defaultPatchrightExecutor.solvePage()` SHALL attempt local in-page reCAPTCHA v2 solving when an interstitial search page presents a reCAPTCHA v2 challenge instead of Cloudflare Turnstile.
- **AC-6:** Fail-Closed Unified Page Resolver — `resolveRecaptchaOnPage(page, options)` SHALL return `{ attempted: false, solved: false }` when no reCAPTCHA v2 widget exists on the page, try external FOSS sidecar + token injection or local in-page ONNX solving when configured/enabled, and fail closed (`{ attempted: true, solved: false, reason }`) on failure, lockout, or disabled solver.
- **AC-7:** Docker Pre-Baking & Compose Wiring — `Dockerfile` SHALL download `recaptcha_cls_s.onnx` during the build stage with strict `sha256sum -c` verification into `/app/models/recaptcha_cls_s.onnx` and set `ABROGARE_RECAPTCHA_MODEL_PATH=/app/models/recaptcha_cls_s.onnx` in the runtime image. `compose.yml` SHALL document `ABROGARE_RECAPTCHA_SOLVER_URL` and internal-network isolation guidance for an optional FOSS sidecar.
- **AC-8:** Exports, Zero Paid Dependencies, & Clean Security Audit — `packages/core/src/index.ts` SHALL export the Spec 012 modules, `onnxruntime-node` SHALL have 0 HIGH/CRITICAL `npm audit --omit=dev` vulnerabilities, and `architecture-harness.test.ts` SHALL continue passing all anti-bot bans.
- **AC-9:** Empirical Live End-to-End Verification — Compiled `@abrogare/core` `solveRecaptchaV2InPage()` SHALL be executed live against `https://www.google.com/recaptcha/api2/demo?hl=en` with real pass/attempt counts and token lengths recorded in Verification, alongside full `npm run verify` and hosted CI checks.

## Verification

- **AC-1:** `packages/core/src/recaptcha-onnx.test.ts` — 14-class prompt resolution, softmax/logit normalization, RGB/RGBA → NCHW Float32 tensor conversion, and dual-threshold tile selection.
- **AC-2:** `packages/core/src/recaptcha-onnx.test.ts` — explicit `ABROGARE_RECAPTCHA_MODEL_PATH` + SHA-256 check, container asset precedence, atomic download & corrupt-file deletion, and `AUTO_DOWNLOAD=0` fail-closed.
- **AC-3:** `packages/core/src/recaptcha-page-helper.test.ts` — anchor-frame & DOM detection, hCaptcha non-misclassification, one-click pass without loading ONNX, automated-query lockout fail-closed, static 3×3 board solve & Verify click, bounded 4×4 reload cap, and token injection guards.
- **AC-4:** `packages/core/src/recaptcha-solver.test.ts` — paid/cloud CAPTCHA & transcription domain rejection (`2captcha`, `anti-captcha`, `capsolver`, `capmonster`, `nopecha`, `scrappey`, `wit.ai`, `speech.googleapis.com`), SSRF/private-IP rejection, sitekey validation, PII-redacted error paths, `/health`, and `/solve` parsing.
- **AC-5:** `packages/core/src/builtin-solver.test.ts` — `solveRecaptcha()` SSRF/sitekey validation & empty-token rejection, and `resolveRecaptchaSolver()` precedence/fallback/loud-paid-rejection/legacy-Linux skip.
- **AC-6:** `packages/core/src/recaptcha-page-helper.test.ts` — `resolveRecaptchaOnPage()` no-widget fast path, sidecar-first injection, and disabled fail-closed.
- **AC-7:** `packages/core/src/builtin-solver.test.ts` — verifies SHA-256-pinned `recaptcha_cls_s.onnx` pre-baking in `Dockerfile` and reCAPTCHA env pass-through in `compose.yml`.
- **AC-8:** `packages/core/src/architecture-harness.test.ts` — anti-bot dependency ban compliance, clean `packages/core/src/index.ts` exports, and `npm audit --omit=dev --audit-level=high` (0 HIGH/CRITICAL vulns).
- **AC-9:** `packages/core/src/recaptcha-page-helper.test.ts` + empirical live run (2026-12-17) executing compiled `packages/core/dist/index.js` `resolveRecaptchaOnPage()` (`transport: "builtin"`, local `onnxruntime-node@1.31.1` CPU + SHA-256-verified `recaptcha_cls_s.onnx`) against `https://www.google.com/recaptcha/api2/demo?hl=en`:
  - Attempt `#1`: **SOLVED** in `9.6s` (`tokenLen: 2254`)
  - Attempt `#2`: **SOLVED** in `7.8s` (`tokenLen: 2297`)
  - Attempt `#3`: **SOLVED** in `39.5s` (`tokenLen: 2340`)
  - Attempt `#4`: **SOLVED** in `7.7s` (`tokenLen: 2382`)
  - Attempt `#5`: Timed out cleanly (`91.7s`, failed closed with structured reason)
  - **Score: `4/5` (80% pass rate, 3/4 wins under 10 seconds on CPU, zero external APIs).**
