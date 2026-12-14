# Security Policy

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, use GitHub's private vulnerability reporting (Security tab → "Report a
vulnerability") on this repository, or email the maintainers at the address listed in
the repository's GitHub profile. We aim to acknowledge reports within 5 business days.

## Scope

In scope:
- `packages/core` — the removal engine, PII-source abstractions, broker adapters
- `apps/cli` — the local-first CLI client
- `apps/cloud/terraform` — the IaC for self-hosted AWS deployments (misconfigurations
  that would weaken the default security posture)

Out of scope:
- Vulnerabilities in third-party data broker websites themselves
- Social engineering against project maintainers

## Design commitments relevant to security review

See [THREAT_MODEL.md](./THREAT_MODEL.md) for the full threat model and
[docs/SECURITY_BENCHMARKS.md](./docs/SECURITY_BENCHMARKS.md) for the CIS Docker Benchmark
and DISA ASD STIG control matrix. Summary commitments:

- No telemetry, analytics, or phone-home in the reference build.
- Encryption by default: household PII is always encrypted at rest (`AES-256-GCM`
  with memory-hard `scrypt` `N=32768` key derivation or Bitwarden Secrets Manager), and the
  local/container Web UI serves HTTPS (`TLSv1.2+`) by default using either bring-your-own
  PEM certs (e.g., Let's Encrypt DNS-01 or an internal CA) or an auto-generated, persisted
  ECDSA P-256 self-signed certificate.
- Authenticated browser sessions and automatic lock: unlocking issues a per-session
  `HttpOnly; SameSite=Strict` (and `Secure` over HTTPS) cookie with a default 15-minute
  inactivity auto-lock (`OPTOUTOS_SESSION_IDLE_MINUTES`), strict CSP / clickjacking /
  Fetch-Metadata headers, and required `Origin` validation on LAN/NAS deployments.
- Hardened container defaults: non-root `pwuser`, `cap_drop: [ALL]`, `read_only: true`
  with hardened `/tmp` tmpfs, `pids_limit`, `mem_limit`, and `no-new-privileges:true`.
- PII is never written to logs (redaction at the logging boundary is a required code
  review check on any PR touching `packages/core`).
- PII source is pluggable and defaults to a password-manager integration or local
  runtime input — never checked into config files or committed to git.
- Self-hosted cloud Terraform ships with least-privilege IAM, per-deployment KMS
  encryption, and no shared cross-tenant infrastructure by construction.
- Dependencies are pinned; supply-chain review is part of the CI pipeline (planned:
  `npm audit` / OSV-Scanner gate on PRs touching `package-lock.json`).

## Disclosure policy

We will credit reporters (unless they prefer anonymity) in release notes once a fix
ships. We ask for a reasonable disclosure window (90 days is our default ask) before
any public write-up, given this project's volunteer maintenance model.
