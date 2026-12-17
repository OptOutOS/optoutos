---
id: "010"
title: "Rebrand OptOutOS to Abrogare (\"Privacy as a Right.\")"
status: implemented
lane: full
created: "2026-12-17"
updated: "2026-12-17"
pr: "https://github.com/abrogare/abrogare/pull/97"
---

# Spec 010: Rebrand OptOutOS to Abrogare ("Privacy as a Right.")

## Problem & Outcome

The legacy name **OptOutOS** read like an operating system rather than a household data-broker removal platform. The project has acquired `abrogare.org`, `abrogare.com`, `abrogare.app`, and `abrogare.net` and is rebranding to **Abrogare** — *"Privacy as a Right."* (from Latin *abrogare*: to formally repeal, revoke, or strike off the public register).

**Outcome:** Workspace packages, CLI/MCP binaries, environment variables, default data directory, MCP tool names, Web UI copy, TLS/HTTP/SMTP wire strings, Docker/Compose/CI config, and canonical documentation present **Abrogare** — *"Privacy as a Right."* while preserving zero-friction backward compatibility for existing `OPTOUTOS_*` environment deployments and `~/.optoutos` encrypted local vaults.

## Non-Goals

- Mutating historical archived specs (`specs/archive/001`–`009`).
- Changing the default email-alias prefix (`"optout"` remains a descriptive prefix for broker-facing email addresses, not a product brand).
- Changing vault ciphertext format or breaking existing encrypted `household.enc.json` files.
- Publishing a marketing website before one exists (no dead `abrogare.org` links in README, manifests, or OCI labels).

## Acceptance Criteria

- **AC-1:** (Packages & Workspace Identity) WHEN workspace manifests and imports are inspected, THE SYSTEM SHALL name the root, core, and web workspaces `@abrogare/monorepo`, `@abrogare/core`, and `@abrogare/web`, expose `abrogare-web` and `abrogare-mcp` binaries (retaining `optoutos-web` and `optoutos-mcp` compatibility aliases), update `package-lock.json`, and contain zero `@optoutos/*` imports in live source or tests.
- **AC-2:** (Backward-Compatible Environment & Data Dir Resolution) WHEN reading runtime configuration via `readAppEnv()`, THE SYSTEM SHALL prefer `ABROGARE_*` environment variables (including explicit empty-string overrides) and SHALL fall back transparently to legacy `OPTOUTOS_*` variables when unset; WHEN resolving default local storage via `resolveDefaultDataDir()`, THE SYSTEM SHALL use `~/.abrogare` for fresh installs and SHALL automatically fall back to `~/.optoutos` when `~/.optoutos` exists on disk and `~/.abrogare` does not.
- **AC-3:** (MCP Server & Protocol Surface) WHEN the Tier 1 PII-free MCP server and Web server run, THE SYSTEM SHALL expose `ABROGARE_MCP_TIER1_TOOLS` (`abrogare_*` tool names) under server name `"abrogare"` and Bearer realm `"abrogare-mcp"`, use session cookie `abrogare_session`, auto-generated TLS certificate CN `Abrogare Local Web UI`, SMTP EHLO/Message-ID `abrogare.local`, HTTP User-Agent `Abrogare/0.1`, and **Abrogare** CPPA notices while preserving all PII boundary invariants (`assertNoPiiInMcpOutput`).
- **AC-4:** (Web UI, Docker, CI, & Canonical Docs) WHEN serving the Web UI or building containers, THE SYSTEM SHALL render **Abrogare** and *"Privacy as a Right."* in `apps/web/public/index.html`, preserve theme storage migration (`abrogare-theme` with `optoutos-theme` fallback), support both `ABROGARE_*` and legacy `OPTOUTOS_*` variables in `compose.yml` and `Dockerfile`, and update canonical docs (`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `THREAT_MODEL.md`, `docs/*.md`, `specs/README.md`) with zero dead website links and zero `innerHTML` regressions.
- **AC-5:** (Full Verification Gate) WHEN `npm run verify` and hosted GitHub Actions CI run, THE SYSTEM SHALL pass workspace build, Rslint (69 rules), strict TypeScript typecheck, full core and web Vitest suites, frontend `node --check`, Security/CodeQL checks, and the hardened Docker image smoke test.

## Boundaries & Failure Modes

- **Existing local stores:** An existing `~/.optoutos/household.enc.json` MUST remain readable without manual file moves when `~/.abrogare` has not been created yet.
- **Explicit env override:** Setting `ABROGARE_<KEY>` to an explicit value (including `""`) MUST take strict precedence over `OPTOUTOS_<KEY>`.
- **GitHub/GHCR namespace:** Repository and GHCR references point to `github.com/abrogare/abrogare` and `ghcr.io/abrogare/abrogare:latest` (`publish-ghcr.yml` uses `${{ github.repository }}` and publishes to `ghcr.io/abrogare/abrogare` automatically on merge to `main`).

## Invariants Checked

- **Zero central PII / fail-closed HTTP boundary:** All session cookie (`abrogare_session`), CSRF Origin, TLS, idle-lock, and hard manual-Lock invariants remain strictly enforced.
- **Zero-PII MCP & audit logs:** All `abrogare_*` MCP tools remain enforced by `assertNoPiiInMcpOutput`; `.runs.jsonl` remains strictly PII-free.
- **Workspace layering:** `@abrogare/core` never imports `@abrogare/web` (enforced by `packages/core/src/architecture-harness.test.ts`).
- **Zero `innerHTML`:** Static frontend tests (`apps/web/src/static.test.ts`) confirm zero `.innerHTML` usage and zero external CDN links.

## Verification

- Manifest & env unit tests (`packages/core/src/env.test.ts`): AC-1, AC-2, AC-5 (`@abrogare/*` workspace names & bins, `ABROGARE_*` precedence, `OPTOUTOS_*` fallback, explicit empty-string override, `~/.abrogare` vs. legacy `~/.optoutos` fallback, `abrogare/abrogare` container metadata, zero dead website links).
- Core & MCP tests (`packages/core/src/mcp/server.test.ts`): AC-3 (`abrogare_*` MCP tools, server identity, and PII boundary).
- CLI & env tests (`apps/web/src/cli-args.test.ts`): AC-2 (`ABROGARE_*` + legacy `OPTOUTOS_*` fallback and precedence).
- TLS cert tests (`apps/web/src/tls.test.ts`): AC-3 (`Abrogare Local Web UI` cert CN).
- Static UI tests (`apps/web/src/static.test.ts`): AC-4 (`Abrogare` + `"Privacy as a Right."` HTML, zero `innerHTML`).
- Gate: `npm run verify` + hosted GitHub Actions CI (`Verify`, `Security`, `Docker Image Build & Smoke Test`, `CodeQL`): AC-5.
