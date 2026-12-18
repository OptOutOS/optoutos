# Changelog

All notable changes to **Abrogare** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Security vulnerabilities fixed in any release (including CVE / GHSA identifiers where assigned) are explicitly listed under a **Security** heading.

## [Unreleased]

### Added
- **Native Tauri 2 Desktop Packaging (Spec 019):** Cross-platform Windows (`.msi`, `.exe`), macOS (`.dmg`), and Linux (`.deb`, `.rpm`, `.AppImage`) desktop installers bundling the local HTTPS engine with OS-native process cleanup, strict WebView navigation allowlist (including zero-credential `mailto:` handoff), owner-only `0700` data directories, and per-bundle `SHA256SUMS.txt` manifests.
- **Public Static Website (`https://abrogare.org/`, Spec 018):** Zero-cookie, zero-tracker static directory of all 796 brokers, 22 Direct Defenses (Privacy Shield), 25 statutory privacy-law jurisdictions (including LA & OK Jan 1, 2027), and RFC 9116 `/.well-known/security.txt`.
- **OpenSSF Best Practices & OSPS Baseline Compliance:** Property-based security fuzzing (`fast-check`), CycloneDX SBOM attestation (`actions/attest-sbom`) alongside Cosign + SLSA provenance on GHCR images, OpenSSF Scorecard workflow, `.github/CODEOWNERS`, `GOVERNANCE.md`, `docs/API_REFERENCE.md`, and `docs/OPENSSF_COMPLIANCE.md`.
- **BYO Zero-Knowledge E2EE Sync (Spec 015):** Folder (Syncthing/iCloud), WebDAV, and pure-Node S3 SigV4 encrypted vault sync using AES-256-GCM + OWASP scrypt.
- **Ed25519 Signed Catalog Manifests (Spec 016):** Cryptographic provenance and fail-closed verification for broker catalog updates.
- **Verified Web UI Theme & Host-Agnostic Docker Packaging:** Restyled Web UI matching `abrogare.org` visual identity (`#0b0d11` / `#d4a259` / `#2db88a`) and host-agnostic container stack (`compose.yml`).

### Security
- **Resolved transitive `css-what` advisories (`GHSA-4x64-245j-54h4`, `GHSA-2xp8-p559-r942`, `GHSA-9j36-46c5-8qff`):** Overrode `css-what` to `>=8.1.0` and tightened CI `npm audit` from `high` to `moderate`.
- **Pinned all `Dockerfile` base images by immutable `@sha256` OCI index digest** and enforced top-level `permissions: {}` across every GitHub Actions workflow.
- **Enforced strict fail-closed Unix `0700` data-directory permissions** and full process-group termination on desktop shutdown.
