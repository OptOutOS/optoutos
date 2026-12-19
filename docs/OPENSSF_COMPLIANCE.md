# OpenSSF Best Practices & OSPS Baseline Compliance Matrix

This document maps **Abrogare** (`https://github.com/abrogare/abrogare`) against:
1. **[OpenSSF Best Practices Badge — Passing Level](https://www.bestpractices.dev/en/criteria/0)** (all 67 criteria),
2. **[OpenSSF Open Source Project Security (OSPS) Baseline v2026.08.28](https://baseline.openssf.org/versions/2026-08-28.html)** (Levels 1, 2, and 3), and
3. **[OpenSSF Scorecard](https://github.com/ossf/scorecard)** automated checks (`.github/workflows/scorecard.yml`).

> **Registered OpenSSF Best Practices Project:** [`https://www.bestpractices.dev/projects/18366`](https://www.bestpractices.dev/projects/18366) — **Passing (100%) achieved**; Silver readiness backed by [`docs/ASSURANCE_CASE.md`](./ASSURANCE_CASE.md) and CI-enforced **≥80% statement coverage** (`npm run test:coverage`).  
> **Verified OpenSSF Scorecard (`main`):** **8.5 / 10** — 13 scored checks at **10/10** (`Maintained`, `Dependency-Update-Tool`, `Dangerous-Workflow`, `Security-Policy`, `Token-Permissions`, `Binary-Artifacts`, `Pinned-Dependencies`, `Vulnerabilities`, `Packaging`, `Fuzzing`, `License`, `Signed-Releases`, `CI-Tests`), plus `CII-Best-Practices: 5/10` (Passing detected).

---

## 1. OpenSSF Best Practices Badge — Passing Level (67 Criteria)

### Basics
| Criterion | Status | Evidence / URL |
|---|---|---|
| `[description_good]` | **Met** | `https://abrogare.org/` and `README.md` succinctly describe local-first data-broker removal |
| `[interact]` | **Met** | `https://abrogare.org/` footer + Quick Start link to Docker/GitHub, Issues, Discussions, and `CONTRIBUTING.md` |
| `[contribution]` | **Met** | `https://github.com/abrogare/abrogare/blob/main/CONTRIBUTING.md` (GitHub Flow PR workflow) |
| `[contribution_requirements]` | **Met** | `CONTRIBUTING.md` + `docs/AI_SDLC.md` (Conventional Commits, TDD, `npm run verify`, zero-PII & clean-room rules) |
| `[floss_license]` / `[floss_license_osi]` | **Met** | GNU AGPL-3.0-only (OSI & FSF approved) |
| `[license_location]` | **Met** | `https://github.com/abrogare/abrogare/blob/main/LICENSE` |
| `[documentation_basics]` | **Met** | `README.md`, `docs/DOCKER.md`, `docs/SCHEDULING.md`, `docs/FLARESOLVERR.md`, `https://abrogare.org/docs.html` |
| `[documentation_interface]` | **Met** | `https://github.com/abrogare/abrogare/blob/main/docs/API_REFERENCE.md` (REST API, CLI, env vars, MCP, schemas) |
| `[sites_https]` | **Met** | `https://abrogare.org/` (`https_enforced: true`, Let's Encrypt TLS 1.3), `https://github.com/abrogare/abrogare`, `https://ghcr.io/abrogare/abrogare` |
| `[discussion]` | **Met** | GitHub Discussions (`https://github.com/abrogare/abrogare/discussions`) + GitHub Issues |
| `[english]` | **Met** | All documentation, issue templates, and code comments are in English |
| `[maintained]` | **Met** | Active weekly commits and issue/PR maintenance (Scorecard `Maintained: 10/10`) |

### Change Control
| Criterion | Status | Evidence / URL |
|---|---|---|
| `[repo_public]` / `[repo_track]` / `[repo_interim]` / `[repo_distributed]` | **Met** | Public Git repository on GitHub (`https://github.com/abrogare/abrogare`) with full commit history and PRs |
| `[version_unique]` / `[version_semver]` / `[version_tags]` | **Met (`v0.1.0`)** | SemVer tooling (`scripts/cut-release.mjs`, `.github/workflows/release.yml`, `CHANGELOG.md`) with signed GitHub Release tags (`v0.1.0`+) |
| `[release_notes]` / `[release_notes_vulns]` | **Met** | `CHANGELOG.md` (Keep a Changelog with explicit `### Security` section) + `scripts/cut-release.mjs` generated release notes |

### Reporting
| Criterion | Status | Evidence / URL |
|---|---|---|
| `[report_process]` / `[report_tracker]` / `[report_archive]` | **Met** | GitHub Issues (`https://github.com/abrogare/abrogare/issues`) with structured YAML issue templates |
| `[report_responses]` / `[enhancement_responses]` | **Met** | Active maintainer triage on all submitted issues |
| `[vulnerability_report_process]` / `[vulnerability_report_private]` | **Met** | `https://github.com/abrogare/abrogare/blob/main/SECURITY.md`, GitHub Private Vulnerability Reporting enabled, and `https://abrogare.org/.well-known/security.txt` (RFC 9116) |
| `[vulnerability_report_response]` | **Met** | Documented ≤14-day initial response SLA in `SECURITY.md` (no overdue advisories) |

### Quality
| Criterion | Status | Evidence / URL |
|---|---|---|
| `[build]` / `[build_common_tools]` / `[build_floss_tools]` | **Met** | `npm ci && npm run build` (TypeScript, Node.js, Cargo/Tauri 2 — 100% FLOSS toolchain) |
| `[test]` / `[test_invocation]` / `[test_most]` / `[test_continuous_integration]` | **Met** | `npm test` / `npm run verify` (Vitest 840+ tests + Rust `cargo test`), run on every PR & push via `.github/workflows/ci.yml` and `desktop-build.yml` |
| `[test_policy]` / `[tests_are_added]` / `[tests_documented_added]` | **Met** | Strict TDD policy documented in `CONTRIBUTING.md` and `docs/AI_SDLC.md`; verified on every PR |
| `[warnings]` / `[warnings_fixed]` / `[warnings_strict]` | **Met** | TypeScript `strict: true` (`tsc --noEmit`), Rslint zero-warning CI gate, Rust compiler checks |

### Security & Analysis
| Criterion | Status | Evidence / URL |
|---|---|---|
| `[know_secure_design]` / `[know_common_errors]` | **Met** | `THREAT_MODEL.md`, `docs/SECURITY_BENCHMARKS.md`, structural anti-enrichment (`ObservedRemovalTarget`), zero-PII MCP boundary (`assertNoPiiInMcpOutput`) |
| `[crypto_published]` / `[crypto_call]` / `[crypto_floss]` / `[crypto_keylength]` / `[crypto_working]` / `[crypto_password_storage]` / `[crypto_random]` | **Met** | Node.js `node:crypto` (OpenSSL): AES-256-GCM (96-bit CSPRNG IV), OWASP scrypt (`N=131072, r=8, p=1`), Ed25519 manifest signing, ECDSA P-256 TLS, TLS 1.2+/1.3 only, `crypto.randomBytes()` |
| `[delivery_mitm]` / `[delivery_unsigned]` | **Met** | HTTPS-only delivery, SHA-256 verified downloads in `Dockerfile`, keyless Cosign + SLSA provenance + CycloneDX SBOM on GHCR, `SHA256SUMS.txt` on desktop bundles |
| `[vulnerabilities_fixed_60_days]` / `[vulnerabilities_critical_fixed]` | **Met** | Zero open CVEs (`npm audit` = 0 across all severities; Trivy container gate blocks HIGH/CRITICAL publish) |
| `[no_leaked_credentials]` | **Met** | Gitleaks full git-history scan in CI + GitHub Secret Scanning & Push Protection + `repo-hygiene.test.ts` leak scanner |
| `[static_analysis]` / `[static_analysis_common_vulnerabilities]` / `[static_analysis_fixed]` / `[static_analysis_often]` | **Met** | CodeQL (JS/TS + Actions), Semgrep OSS (`p/typescript`, `p/nodejs`, `p/security-audit`), zizmor, actionlint, and OpenSSF Scorecard on every PR/push |
| `[dynamic_analysis]` / `[dynamic_analysis_unsafe]` / `[dynamic_analysis_enable_assertions]` / `[dynamic_analysis_fixed]` | **Met** | `fast-check` property-based security fuzz suite (`packages/core/src/security-fuzz.test.ts`), live Docker container smoke tests, headless Chromium E2E tests, Rust memory-safe core (`unsafe` restricted to minimal Win32 Job Object & Unix `killpg` FFI) |

---

## 2. OpenSSF OSPS Baseline v2026.08.28 Highlights (Levels 1–3)

| Control Group | Status | Implementation |
|---|---|---|
| **Access Control (`OSPS-AC-01..04`)** | **Met** | MFA enforced; `Protect main` ruleset blocks direct commits, force-push, and deletion, enforces up-to-date status checks & stale-review dismissal; every workflow sets top-level `permissions: {}` |
| **Build & Release (`OSPS-BR-01..07`)** | **Met** | 40-char SHA-pinned GitHub Actions (`persist-credentials: false`), `@sha256:`-pinned `Dockerfile` images, Cosign + SLSA provenance + `SHA256SUMS.txt`, Gitleaks + Secret Scanning, secrets policy in `SECURITY.md` |
| **Documentation (`OSPS-DO-01..07`)** | **Met** | User guides, bug templates, asset verification docs, supported-versions/EOL policy, dependency selection policy, build instructions |
| **Governance (`OSPS-GV-01..04`)** | **Met** | `GOVERNANCE.md`, `.github/CODEOWNERS`, GitHub Discussions, `CONTRIBUTING.md` |
| **Legal (`OSPS-LE-02..03`)** | **Met** | OSI/FSF AGPL-3.0-only `LICENSE` committed and embedded in container labels & packages |
| **Quality Assurance (`OSPS-QA-01..06`)** | **Met** | Public repo, `package-lock.json` + Dependabot (`npm`, `github-actions`, `docker`, `cargo`), CycloneDX SBOM attestation (`actions/attest-sbom`), no unreviewable executables in Git, automated CI gates |
| **Security Architecture (`OSPS-SA-01..03`)** | **Met** | `THREAT_MODEL.md`, `docs/API_REFERENCE.md`, `docs/SECURITY_BENCHMARKS.md`, Lane-2 fresh-context adversarial reviews |
| **Vulnerability Management (`OSPS-VM-01..06`)** | **Met** | `SECURITY.md` CVD SLA (≤14d), Private Vulnerability Reporting, RFC 9116 `security.txt`, SCA/SAST blocking policies & documented non-exploitable suppressions |

> **Solo-maintainer transparency note (`OSPS-QA-07.01` / Scorecard `Code-Review`):** While Abrogare has a single lead maintainer (`@BobGitsCloud`), `required_approving_review_count` remains `0` on the `Protect main` ruleset so solo releases are not deadlocked; independent pre-merge review is provided by fresh-context adversarial subagent reviews (`docs/AI_SDLC.md`) and automated SAST/SCA gates until a second human maintainer joins.
