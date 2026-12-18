# Governance & Maintainers

This document defines project roles, sensitive-resource access, and collaborator promotion policy for **Abrogare** (`https://github.com/abrogare/abrogare`), aligned with the **OpenSSF Open Source Project Security (OSPS) Baseline** (`OSPS-GV-01.01`, `OSPS-GV-01.02`, `OSPS-GV-04.01`).

## Project Maintainers & Sensitive-Resource Access

| GitHub Handle | Role | Access Scope |
|---|---|---|
| `@BobGitsCloud` | Project Founder & Lead Maintainer | Repository administration, `main` ruleset governance, GitHub Releases, GHCR package publishing (`ghcr.io/abrogare/abrogare`), GitHub Pages (`abrogare.org`), Private Vulnerability Reporting triage |

No other individuals, bots, or third-party CI providers hold standing write or administrative access to repository settings, release credentials, or DNS.

## Roles & Responsibilities

- **Maintainers** (`CODEOWNERS`):
  - Review and approve pull requests, enforce security/privacy invariants (anti-enrichment gate, zero-PII boundaries, fail-closed CAPTCHA/account handling), and coordinate releases.
  - Triage private security advisories within **14 days** per [`SECURITY.md`](./SECURITY.md) and publish advisories and release notes for confirmed vulnerabilities.
  - Maintain multi-factor authentication (MFA) on GitHub and any DNS/registrar accounts controlling `abrogare.org`.
- **Contributors**:
  - Submit changes exclusively via Pull Requests from feature branches or forks following [`CONTRIBUTING.md`](./CONTRIBUTING.md) and [`docs/AI_SDLC.md`](./docs/AI_SDLC.md).
  - Run `npm run verify` locally and ensure all required CI checks (Verify, Security, Docker Smoke, CodeQL) pass before merge.

## Collaborator Promotion & Least-Privilege Policy (`OSPS-AC-02.01`, `OSPS-GV-04.01`)

1. New collaborators start with the **lowest privilege** required (typically read/triage only; external contributions arrive through forked pull requests).
2. Escalating any collaborator to write, maintain, or admin access requires:
   - Prior sustained, reviewed contributions demonstrating adherence to Abrogare's privacy, clean-room, and zero-PII standards.
   - Explicit written review and approval by an existing Lead Maintainer.
   - Verified hardware/app MFA enabled on the collaborator's GitHub account.
3. Inactive maintainers or compromised accounts have escalated permissions revoked immediately.

## Public Discussion & Decision Channels (`OSPS-GV-02.01`)

- **Bug Reports & Feature Requests:** [GitHub Issues](https://github.com/abrogare/abrogare/issues)
- **Architecture, Usage & Community Discussion:** [GitHub Discussions](https://github.com/abrogare/abrogare/discussions)
- **Private Security Reports:** [GitHub Private Vulnerability Reporting](https://github.com/abrogare/abrogare/security/advisories/new)
