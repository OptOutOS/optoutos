# Security Assurance Case

This document is **Abrogare's** structured security assurance case (aligned with NIST IR 7608 and OpenSSF Best Practices Silver `[assurance_case]`). It connects Abrogare's threat model, explicit trust boundaries, secure design principles, and concrete mitigations against common implementation weaknesses to verifiable code and automated CI gates.

---

## 1. Top-Level Security Claims

Abrogare makes five primary security and privacy claims for single-household local and self-hosted deployments:

1. **Confidentiality of Household PII at Rest:** Household profiles never reside on disk in plaintext; encrypted vaults use AES-256-GCM with memory-hard `scrypt` key derivation (`packages/core/src/store.ts`) or runtime-only Bitwarden Secrets Manager retrieval (`packages/core/src/bws-store.ts`).
2. **Privacy Minimization (Zero Broker Enrichment):** Abrogare never submits an opt-out request unless a prior live search confirms a high-confidence match (`MATCH_CONFIDENCE_THRESHOLD`) against the user's household profile (`packages/core/src/brokers/engine.ts`, `packages/core/src/brokers/matching.ts`).
3. **Zero Unintended PII Egress & Logging:** `.runs.jsonl` audit logs, stderr output, Tier 1 MCP tool responses, and static site bundles contain zero personal identifiers (`packages/core/src/run-log.ts`, `packages/core/src/mcp-server.ts`, `packages/core/src/repo-hygiene.test.ts`).
4. **Fail-Closed Automation & External Input Handling:** Unresolved anti-bot challenges, account-gated flows, malformed broker HTML, untrusted confirmation links, and invalid E2EE sync envelopes fail closed without fabricating outcomes or leaking data (`packages/core/src/email-confirm.ts`, `packages/core/src/sync-crypto.ts`).
5. **Verifiable Supply Chain:** Every container image, source release archive, and desktop bundle is built from pinned dependencies and accompanied by cryptographic signatures, SLSA build provenance, CycloneDX SBOM attestations, or `SHA256SUMS.txt` manifests (`.github/workflows/publish-ghcr.yml`, `release.yml`, `desktop-build.yml`).

---

## 2. Threat Model & Assets

See [`THREAT_MODEL.md`](../THREAT_MODEL.md) and [`docs/SECURITY_BENCHMARKS.md`](./SECURITY_BENCHMARKS.md) for the full threat model and CIS Docker / DISA ASD STIG control matrices.

- **Protected assets:** Household PII (names, ages/DOBs, emails, phone numbers, addresses, aliases), vault passphrases and `BWS_ACCESS_TOKEN`, SMTP/IMAPS credentials, session cookies, and E2EE cross-device sync keys.
- **Primary threat actors:**
  - Data brokers and hostile web pages serving malicious HTML, XSS payloads, SSRF redirects, or phishing confirmation links.
  - Walk-up LAN / browser adversaries attempting CSRF, clickjacking, session hijacking, or brute-force vault unlock.
  - Compromised or curious sync relays / cloud storage providers observing encrypted sync blobs.
  - Supply-chain attackers targeting npm packages, Rust crates, Docker base images, or GitHub Actions workflows.
- **Explicit non-goals / operator boundaries:** Compromise of the host OS where the operator runs an unlocked process or stores their own passphrase (`keepRunningWhenLocked: true` RAM tradeoff is explicitly disclosed in `docs/SCHEDULING.md` and `THREAT_MODEL.md`).

---

## 3. Trust Boundaries

| # | Boundary | Crossing Data | Enforced Controls & Evidence |
|---|---|---|---|
| **TB-1** | **Local Encrypted Vault ↔ Process Memory** | Encrypted AES-256-GCM JSON ↔ decrypted `HouseholdProfile` in RAM | OWASP `scrypt` (`N=131072` / legacy upgrade), 96-bit CSPRNG IV, 128-bit GCM auth tag, `0600` file perms, explicit memory wipe on `POST /api/lock` or idle timeout (`packages/core/src/store.ts`, `apps/web/src/server.ts`). |
| **TB-2** | **Browser ↔ Local/LAN Web UI (Hono + TLS)** | HTTP(S) API requests, session cookies, JSON payloads | Default HTTPS TLS 1.2+ (`ABROGARE_TLS=auto`), `HttpOnly; SameSite=Strict; Secure` 256-bit CSPRNG cookies compared via `timingSafeEqual`, strict `Origin` + `Sec-Fetch-Site` CSRF guard, CSP `default-src 'self'`, `X-Frame-Options: DENY`, `Cache-Control: no-store`, unlock brute-force throttling (`apps/web/src/server.ts`, `apps/web/src/security-hardening.test.ts`). |
| **TB-3** | **Desktop Tauri Shell ↔ Loopback Node Host** | Stdin `GO` handshake, stdout ready JSON, loopback HTTP | Binds exclusively to `127.0.0.1:0`, OS process-tree cleanup (Windows Job Object / Unix death-signal), no secrets on argv or stdout (`apps/web/src/desktop-host.ts`, `apps/desktop/src-tauri/src/lib.rs`). |
| **TB-4** | **Abrogare Engine ↔ Untrusted Data Brokers** | Minimal search queries → untrusted HTML → verified opt-out submissions | Hard-coded search-first anti-enrichment gate (`assertAntiEnrichmentBoundary`), strict Zod declarative schemas, zero `innerHTML` rendering of broker HTML, fail-closed CAPTCHA/Turnstile handling (`packages/core/src/brokers/engine.ts`, `declarative-schema.ts`). |
| **TB-5** | **Abrogare Engine ↔ Optional Solver Sidecars** | Broker search URLs (contain household name/state) | Private-loopback/Compose-only network, `LOG_LEVEL=error`, `LOG_HTML="false"`, bounded Docker `json-file` log rotation (`5m × 2`), SSRF URL allowlisting (`compose.yml`, `packages/core/src/sidecar-privacy.test.ts`, `packages/core/src/flaresolverr.ts`). |
| **TB-6** | **Abrogare Vault ↔ Tier 1 MCP Clients & Sync Relays** | Status metadata (MCP) / opaque E2EE ciphertext blobs (sync) | Runtime `assertNoPiiInMcpOutput()` barrier on every MCP tool response (`packages/core/src/mcp-server.ts`); authenticated AES-256-GCM + Ed25519 signed sync envelopes (`packages/core/src/sync-crypto.ts`). |
| **TB-7** | **Source Repo ↔ CI/CD & Published Artifacts** | Source commits → GHCR images, GitHub Releases, static site | Top-level `permissions: {}` on every workflow, 40-char SHA-pinned Actions, `@sha256:`-pinned Docker base images, Cosign keyless signing, SLSA provenance, CycloneDX SBOM, `SHA256SUMS.txt` (`.github/workflows/*.yml`, `packages/core/src/repo-hygiene.test.ts`). |

---

## 4. Application of Secure Design Principles (Saltzer & Schroeder)

| Principle | How Abrogare Applies It | Verification |
|---|---|---|
| **Fail-Safe Defaults** | Server starts locked (`423 Locked`), HTTPS enabled by default (`ABROGARE_TLS=auto`), anti-enrichment defaults to skip-opt-out on low confidence, CAPTCHAs fail closed to `requires_manual_verification`, workflows declare `permissions: {}`. | `apps/web/src/security-hardening.test.ts`, `packages/core/src/brokers/engine.test.ts` |
| **Least Privilege** | Container runs as non-root `USER pwuser`, `cap_drop: [ALL]`, `read_only: true`, `no-new-privileges:true`, `pids_limit: 512`; GitHub workflows grant minimal per-job scopes; MCP exposes strictly Tier 1 non-PII tools. | `Dockerfile`, `compose.yml`, `.github/workflows/ci.yml` Docker smoke test, `packages/core/src/mcp-server.test.ts` |
| **Complete Mediation** | Every `/api/*` mutation checks session auth, `Origin`/`Sec-Fetch-Site` CSRF guard, and Zod input schemas; every opt-out passes through `runRemoval()`; every confirmation email link passes through SSRF/scheme validation. | `apps/web/src/server.ts`, `packages/core/src/email-confirm.ts` |
| **Economy of Mechanism** | Minimal runtime dependency tree (`cheerio`, `hono`, `zod`, `nodemailer`, `imapflow`, `patchright`), declarative JSON/TS broker specs instead of ad-hoc scripts, zero central cloud backend. | `package.json`, `packages/core/src/brokers/declarative-adapter.ts` |
| **Open Design** | 100% AGPL-3.0-only open source; security relies strictly on standard OpenSSL/Node `node:crypto` primitives (AES-256-GCM, `scrypt`, Ed25519, TLS 1.2+) and user passphrases, never secrecy of code. | `LICENSE`, `packages/core/src/store.ts`, `packages/core/src/sync-crypto.ts` |
| **Separation of Privilege** | Vault unlock credential is separated from encrypted data files (user passphrase or runtime `BWS_ACCESS_TOKEN`); private signing keys never reside in the repository (OIDC keyless Sigstore Cosign). | `packages/core/src/bws-store.ts`, `.github/workflows/release.yml` |
| **Least Common Mechanism** | Dedicated per-household encrypted files; browser solver contexts are isolated per run; static site (`abrogare.org`) has zero shared backend, cookies, or third-party trackers. | `packages/core/src/builtin-solver.ts`, `apps/web/src/site-builder.test.ts` |
| **Psychological Acceptability** | One-click Lock button, plain-language Privacy Shield status, automatic sliding 15-minute idle lock, and transparent disclosure of `keepRunningWhenLocked` RAM behavior. | `docs/SCHEDULING.md`, `apps/web/public/app.js` |

---

## 5. Common Implementation Weaknesses Countered (OWASP Top 10 / CWE Top 25)

| Weakness Class (CWE / OWASP) | Countermeasures in Abrogare | Automated Verification |
|---|---|---|
| **XSS / Script Injection (CWE-79 / A03)** | Strict CSP (`script-src 'self'; object-src 'none'`), zero `innerHTML` with untrusted broker data (DOM nodes / `textContent` only), output escaping in `scripts/build-site.mjs`. | CodeQL, Semgrep `p/security-audit`, `apps/web/src/security-hardening.test.ts`, `apps/web/src/site-builder.test.ts` |
| **SSRF & Unsafe Redirects (CWE-918 / A10)** | Confirmation-link extractor and solver URL validator allowlist `https:`/`http:` and reject private/link-local/metadata IPs, credentialed URLs, and dangerous schemes (`javascript:`, `file:`, `data:`). | `packages/core/src/security-fuzz.test.ts` (`fast-check`), `packages/core/src/email-confirm.test.ts`, `packages/core/src/flaresolverr.test.ts` |
| **Broken Access Control & CSRF (CWE-352, CWE-284 / A01)** | `HttpOnly; SameSite=Strict; Secure` session cookies, `timingSafeEqual` token comparison, `Origin` allowlist + `Sec-Fetch-Site: cross-site` rejection, `423 Locked` fail-closed routes. | `apps/web/src/security-hardening.test.ts`, `apps/web/src/overview-dashboard-routes.test.ts` |
| **Cryptographic Failures (CWE-327, CWE-330, CWE-916 / A02)** | Standard `node:crypto` only: AES-256-GCM AEAD, OWASP `scrypt`, fresh CSPRNG IVs/salts/tokens, TLS 1.2+ with ECDHE/X25519 PFS, zero MD5/SHA-1/ECB. | `packages/core/src/store.test.ts`, `packages/core/src/sync-crypto.test.ts`, `apps/web/src/tls.test.ts` |
| **Injection & Input Validation (CWE-20, CWE-78 / A03)** | Strict Zod allowlist schemas at every HTTP/CLI/broker/sync boundary; `execFileSync` with argument arrays (never shell string interpolation); secret CLI flags rejected (`--passphrase`, `--token`). | `packages/core/src/security-fuzz.test.ts`, `apps/web/src/desktop-host-and-mcp-cli.test.ts`, CodeQL |
| **Path Traversal & TOCTOU Races (CWE-22, CWE-367)** | Canonicalized path checks for static assets and vault files; direct `readFileSync` + `ENOENT` handling instead of `existsSync` + read races. | `apps/web/src/static.test.ts`, CodeQL (`0` open alerts on `main`) |
| **Sensitive Data & Secret Exposure (CWE-200, CWE-798 / A02)** | PII-free `.runs.jsonl`, MCP `assertNoPiiInMcpOutput()`, sidecar `LOG_LEVEL=error` + `LOG_HTML="false"` + `5m × 2` rotation, full-history Gitleaks, GitHub Secret Scanning + Push Protection. | `packages/core/src/repo-hygiene.test.ts`, `packages/core/src/sidecar-privacy.test.ts`, `.github/workflows/ci.yml` |
| **Vulnerable & Outdated Components (CWE-1104 / A06)** | `npm audit --omit=dev --audit-level=moderate`, Trivy container CVE blocking, weekly Dependabot across `npm`, `github-actions`, `docker`, and `cargo`, CycloneDX SBOM attestations. | `.github/workflows/ci.yml`, `publish-ghcr.yml`, OpenSSF Scorecard (`Vulnerabilities: 10/10`) |
| **Software & Data Integrity Failures (CWE-494 / A08)** | 40-char SHA-pinned GitHub Actions, `@sha256:`-pinned Docker images, SHA-256 verified `bws`/Gitleaks/Trivy downloads, keyless Cosign signatures, SLSA Build Provenance, `SHA256SUMS.txt`. | OpenSSF Scorecard (`Pinned-Dependencies: 10/10`, `Signed-Releases: 10/10`), `packages/core/src/repo-hygiene.test.ts` |

---

## 6. Continuous Verification Summary

Every pull request and push to `main` re-verifies this assurance case automatically:
- **Unit, integration, & coverage gate:** `npm run verify` + `npm run test:coverage` (**≥80% statement coverage** enforced per workspace via `@vitest/coverage-v8`).
- **Property-based fuzzing:** `packages/core/src/security-fuzz.test.ts` (`fast-check`, Scorecard `Fuzzing: 10/10`).
- **SAST & supply-chain scanners:** CodeQL (`javascript-typescript` + `actions`), Semgrep OSS, `zizmor`, `actionlint`, Gitleaks, Trivy, and OpenSSF Scorecard.
