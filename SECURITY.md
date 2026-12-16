# Security Policy

## Reporting a Vulnerability

If you discover a security or privacy vulnerability in OptOutOS — especially anything that could leak personal information (PII), weaken encryption at rest or in transit, bypass the search-first privacy-minimization gate, or expose credentials — **please do not open a public GitHub issue**.

Instead, report it privately via **GitHub Private Vulnerability Reporting** (under this repository's **Security → Advisories** tab).

Include as much detail as you safely can without attaching real personal data: affected package/file, reproduction steps with synthetic data (`@example.com`, fake names), and potential impact. We aim to acknowledge reports within 72 hours.

## Scope

The entire OptOutOS codebase is in scope, with highest priority on:

- `packages/core` — household PII store encryption (`AES-256-GCM` + `scrypt`), Bitwarden Secrets Manager (`bws`) integration, search-first privacy-minimization gate (`engine.ts`), candidate matcher, built-in `patchright` solver SSRF & isolation controls, SMTP/IMAPS email deletion engine, and non-PII `.runs.jsonl` log scrubber.
- `apps/web` — HTTPS/TLS auto-provisioning, session cookie & inactivity auto-lock lifecycle, CSRF/Origin/CSP headers, brute-force unlock throttling, and vault settings masking.
- Container & CI supply chain — `Dockerfile`, `compose.yml`, and `.github/workflows/`.

See [THREAT_MODEL.md](./THREAT_MODEL.md) and [docs/SECURITY_BENCHMARKS.md](./docs/SECURITY_BENCHMARKS.md) for our threat model, anti-bot policy, and CIS Docker / DISA ASD STIG hardening matrix.

## Out of Scope

- Anti-bot / CAPTCHA defenses operated by third-party data brokers themselves (brokers actively block automation; OptOutOS intentionally fails closed on unresolved challenges and never uses paid third-party CAPTCHA-solving APIs).
- Denial of service against third-party broker websites (please never test against real broker endpoints in ways that exceed normal single-user traffic).
- Compromise of the host machine where the user stores their own passphrase, `BWS_ACCESS_TOKEN`, or unlocked browser session.

## Security Practices & Automated CI Gates

Every pull request and push to `main` is gated by:

- **Strict local + CI verification (`npm run verify`):** TypeScript strict build + typecheck, 69-rule Rslint (`@rslint/core`), Vitest unit/integration suite, and frontend syntax validation.
- **Deterministic repo-hygiene & architecture tests:** Fails CI if hardcoded secrets, non-synthetic emails, real PII patterns, unpinned GitHub Action references, or banned third-party CAPTCHA dependencies appear anywhere in the repo.
- **Dependency vulnerability scanning:** `npm audit --omit=dev --audit-level=high` plus automated Dependabot version and security updates.
- **Secret history scanning:** Pinned Gitleaks (`v8.30.1`, SHA-256 verified) across full git history.
- **Static analysis (SAST):** Semgrep OSS (`p/typescript`, `p/nodejs`, `p/security-audit`) and GitHub CodeQL (`javascript-typescript` + `actions`, active on public repositories).
- **Container image security:** Pinned Trivy (`v0.77.0`) library CVE gate before CI pass and before GHCR image publishing, CIS-hardened runtime smoke tests (`USER pwuser`, `--cap-drop=ALL`, `--read-only`, `--security-opt=no-new-privileges:true`, verified default HTTPS), and cryptographic supply-chain verification on every published GHCR digest via **SLSA build provenance attestations** (`actions/attest-build-provenance`) and **keyless Sigstore Cosign signatures** (`cosign sign` via GitHub OIDC + Rekor).

### Verifying Published GHCR Images

```bash
# Option 1: Verify GitHub SLSA build provenance attestation
gh attestation verify oci://ghcr.io/optoutos/optoutos:latest --owner OptOutOS

# Option 2: Verify keyless Sigstore Cosign signature (OIDC + Rekor)
cosign verify ghcr.io/optoutos/optoutos:latest \
  --certificate-identity-regexp='^https://github\.com/OptOutOS/optoutos/\.github/workflows/publish-ghcr\.yml@refs/(heads/main|tags/v.*)$' \
  --certificate-oidc-issuer='https://token.actions.githubusercontent.com'
```
