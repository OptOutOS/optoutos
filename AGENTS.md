# OptOutOS — Development Guide

Instructions for AI coding assistants (and humans) working on this repo.
Modeled on the `AGENTS.md` convention from
[hermes-agent](https://github.com/NousResearch/hermes-agent/blob/main/AGENTS.md),
scaled to this project's size — one root file, no per-area split yet.

## What OptOutOS Is

A FOSS, local-first, privacy-first engine that removes an individual's
personal data from data-broker and people-search sites. AGPL-3.0.
Self-hosted by each user (no central service holding anyone's PII).
Monorepo:

- `packages/core` — shared engine (broker registry, removal engine,
  request throttler and rate-limit cooldowns, PII minimization,
  encrypted household store and settings, address normalization,
  match-gated email deletion letters and optional TLS SMTP/IMAPS
  transport, Playwright adapters, and self-hosted FlareSolverr /
  Turnstile solver helpers).
- `apps/cli` — local-first CLI client (`schedule-run`, household CRUD,
  dry-run and opt-out commands; PII masked on stdout unless `--show-pii`).
- `apps/web` — self-hosted Hono 5 Web GUI (local or LAN via Docker,
  HTTPS by default via `OPTOUTOS_TLS=auto`, vanilla-JS frontend under
  `apps/web/public/`).

See `docs/DESIGN.md` for architecture and the decision log, and
`docs/ROADMAP.md` for current status and priorities.

## Non-Negotiable Invariants

- **The privacy-minimization gate (`runRemoval()` in
  `packages/core/src/brokers/engine.ts`) is sacred.** A removal request
  (web form or email deletion letter) must never be sent unless a
  local-only, on-device match was confirmed first (score ≥
  `MATCH_CONFIDENCE_THRESHOLD` of `0.6` and `MIN_EVIDENCE_WEIGHT` of
  `0.85`). Search uses minimal PII (`searchFields`); only a confirmed
  match unlocks the fields needed to submit. Cooldown short-circuits
  (`RATE_LIMIT_COOLDOWN`) must fail closed with `transport: "none"` and
  zero PII sent.
- **The repo and audit logs never contain real PII or secrets.** Test
  fixtures use synthetic identities (e.g., Zaphod Beeblebrox, John Smith,
  `@example.com`). Never commit real captured PII, even partially
  redacted. `JsonlRunLogger` must never write PII-shaped URLs, emails,
  or raw candidate fields (including inside `evidence` strings) to
  `.runs.jsonl`. Decrypted household JSON must never pass through CLI
  argv (e.g., `bws --value`). Enforced by
  `packages/core/src/repo-hygiene.test.ts` and Gitleaks in CI.
- **Layering rule (apps must not depend on apps).** `apps/cli` and
  `apps/web` depend ONLY on `packages/core`, never on each other. Any
  logic needed by both surfaces belongs in `packages/core`.
- **Anti-bot vs. paywall-bypass policy split (`THREAT_MODEL.md`).**
  Self-hosted, real-browser solvers (FlareSolverr / Turnstile solver)
  are allowed; paid third-party CAPTCHA APIs (even free tiers) are
  permanently out of scope. Payment paywalls are a separate category —
  never bypassed without explicit user opt-in (`allowPaywallBypass`,
  off by default, configurable via encrypted vault Settings or
  `OPTOUTOS_ALLOW_PAYWALL_BYPASS`).

## Git & PR Workflow (GitHub Flow)

See `CONTRIBUTING.md` for full details:

- **Never commit or push directly to `main`.** A repo hook
  (`.githooks/pre-push`, configured by `npm install`) guards against
  accidental pushes to `main`.
- Branch from synced `main` using `<type>/<short-slug>` (`feat/`,
  `fix/`, `chore/`, `docs/`, `refactor/`, `ci/`), make atomic
  Conventional Commits, open a Pull Request, wait for all CI jobs to
  pass, and squash-merge.

## Contribution Rubric

### What we want

- **Fix real bugs, well.** Reproduce against the live broker or a real
  captured fixture, identify the root cause, and fix the class of bug.
- **Expand broker coverage, including hard brokers.** Per issue #11, no
  broker is permanently dropped for having an unusual shape —
  deprioritize by effort/yield instead.
- **Real live verification over green mocks.** Anything touching a
  broker adapter, encrypted store read/write, email transport, Docker
  runtime, or Web GUI HTTP surface must be exercised for real (real
  HTTP round-trip, real encrypted temp file, real browser/DOM check, or
  real captured fixture), not just mocked unit tests.
- **Behavior contracts over brittle snapshots.** Test invariants and
  relationships rather than freezing incidental details.
- **Keep docs synced in the same PR.** `docs/*.md` is the source of
  truth (`docs/ROADMAP.md`, `docs/DESIGN.md`, `docs/BROKER_STATUS.md`).
  The GitHub wiki (`optoutos.wiki`, separate git remote) drifts
  independently and should be synced after merges that change status or
  coverage.

### What we don't want

- **Removal submitted without a confirmed local match** — no exceptions.
- **Paid third-party CAPTCHA-solving services**, even on free tiers.
- **Bypassing a payment paywall without explicit opt-in.**
- **A match/no-match detector "verified" against only an empty query** —
  validate HTML parsers against both a guaranteed-empty query and a
  common-name query.
- **Hand-editing captured test fixtures** to silence a scanner finding —
  exclude the fixture directory via scanner config instead
  (`.github/codeql-config.yml`, Semgrep `--exclude '**/__fixtures__/**'`).

## Verification Discipline (Non-Negotiable)

- **TDD is required** (`CONTRIBUTING.md`): write the failing test (RED),
  implement the minimal fix (GREEN), and refactor while staying green.
- **Verify all three workspaces** from repo root after any change:
  ```bash
  npm run build && npm run lint && npm run typecheck && npm test
  ```
  If touching `apps/web/public/app.js`, also run
  `node --check apps/web/public/app.js`.
- **Clean-install claims** mean a real `rm -rf node_modules` + fresh
  `npm ci` (or `npm install` when updating dependencies), not a reused
  tree.
- **Check new dependencies for recent CVEs** before pinning — pin past
  known fixes rather than blindly taking `"latest"`.

## Broker Adapters & Request Throttling

- Read `docs/ADAPTER_GUIDE.md` before writing or modifying a broker
  adapter and `docs/BROKER_STATUS.md` for live-verified broker posture.
- `SearchCapability` uses four states: `"working"`,
  `"requires_flaresolverr"`, `"requires_turnstile_solver"`, and
  `"blocked_manual"`.
- Consecutive requests to the same broker or shared-WAF owner family
  (`spokeo` + `thatsthem`; `usphonebook` + `advancedbackgroundchecks`)
  are paced by `BrokerThrottler` (`packages/core/src/brokers/throttler.ts`)
  with jittered gaps and automatic exponential rate-limit cooldowns.
  Tests that run multi-broker/multi-person loops should inject a
  zero-delay `new BrokerThrottler({ minDelayMs: 0, jitterMs: 0 })`
  rather than waiting on default 10–18 s live pacing.

## Email Deletion & Transport (`packages/core/src/email/`)

- Zero-credential `mailto:` / Copy letters remain the default path.
- Optional automated TLS SMTP (`465` TLS / `587` mandatory `STARTTLS`)
  and read-only IMAPS (`993`, `EXAMINE` + `BODY.PEEK`) use zero runtime
  dependencies (`node:net`/`node:tls`), store App Passwords encrypted
  in the household vault only (masked in API/UI responses), and enforce
  rolling 24-hour send caps and reply deduplication.

## Web GUI (`apps/web`)

- Built with Hono 5 + `@hono/node-server` (`apps/web/public/` is a
  no-build vanilla-JS frontend).
- Binds `127.0.0.1:4173` by default; supports Docker/LAN deployment
  (`docs/DOCKER.md`) with default self-signed HTTPS (`OPTOUTOS_TLS=auto`),
  `HttpOnly; SameSite=Strict; Secure` session cookies, strict CSP and
  Origin checks, configurable inactivity auto-lock (which cancels active
  runs), and exponential unlock brute-force backoff.
- Unlock supports Bitwarden Secrets Manager (`BWS_ACCESS_TOKEN`, gated
  on `OPTOUTOS_WEB_UNLOCK_SECRET` when bound to a non-loopback host) and
  direct passphrase fallback (`packages/core/src/web/unlock.ts`).
- Every route touching household data, encrypted settings, or network
  status probes (`?probe=1`) must enforce the unlocked session gate
  (`resolveHouseholdStore()` / `isSessionUnlocked()` in
  `apps/web/src/server.ts`). Never return PII from cooldown/status
  endpoints.

## CI & Security

- `.github/workflows/ci.yml` runs five jobs on every push and PR:
  1. `Security (Audit, Gitleaks, Semgrep)` — `npm audit --omit=dev --audit-level=high`,
     Gitleaks v8.30.1 (`.gitleaks.toml`), and Semgrep OSS SAST.
  2. `Lint, Typecheck, Test` (`packages/core`)
  3. `CLI Lint, Typecheck, Test` (`apps/cli`)
  4. `Web GUI Lint, Typecheck, Test` (`apps/web`)
  5. `Docker Image Build & Smoke Test` — multi-stage CIS-hardened image
     build, Trivy v0.77.0 container scans (blocking on fixed
     HIGH/CRITICAL app-library CVEs), non-root/Playwright check, and
     default-HTTPS + DISA STIG header smoke test.
- All GitHub Actions `uses:` references must be pinned to full 40-char
  commit SHAs (enforced by `packages/core/src/repo-hygiene.test.ts`).
- `.github/workflows/codeql.yml` uses `.github/codeql-config.yml`
  (excluding captured HTML fixtures) and is gated on
  `github.event.repository.private == false` while the repo is private
  on GitHub Free.
- If you add a new `apps/*` or `packages/*` workspace, add its CI job
  in the same PR.

## Project Structure

```
optoutos/
├── packages/core/       — shared engine:
│   └── src/
│       ├── address/         — USPS Pub 28 + opt-in Census address helpers
│       ├── brokers/         — registry, engine, throttler, detection, 12 adapters
│       │   └── __fixtures__/ — captured real-site HTML for cheerio parser tests
│       ├── email/           — privacy-law letters, reply triage, TLS SMTP/IMAPS
│       ├── evidence/        — non-PII evidence types
│       ├── logging/         — PII-stripped JSONL audit logger
│       ├── people/          — encrypted household store, settings, matching, CRUD
│       ├── pii-sources/     — PII source abstractions
│       ├── scheduling/      — recurring schedule-run engine
│       ├── web/             — BWS + passphrase unlock helpers
│       ├── flaresolverr.ts  — FlareSolverr client
│       └── turnstile-*.ts   — Turnstile solver client + page callback helper
├── apps/cli/            — local-first CLI client
├── apps/web/            — Hono 5 Web GUI (public/ = vanilla-JS frontend)
├── docs/                — authoritative documentation:
│                          DESIGN.md, ROADMAP.md, BROKER_STATUS.md,
│                          ADAPTER_GUIDE.md, DOCKER.md, FLARESOLVERR.md,
│                          PEOPLE_STORE.md, REQUIREMENTS.md, SCHEDULING.md,
│                          SECURITY_BENCHMARKS.md, SPIKE_FINDINGS.md
├── Dockerfile           — multi-stage CIS-hardened Playwright container
├── compose.yml          — hardened Compose stack (+ optional solver/CLI profiles)
├── THREAT_MODEL.md      — anti-bot policy, paywall-bypass policy, hard lines
├── SECURITY.md          — security reporting and data-handling guarantees
├── CONTRIBUTING.md      — GitHub Flow, TDD workflow, adapter rules
├── rslint.shared.ts     — shared Rslint rules imported per package
├── .githooks/           — pre-push guard blocking direct pushes to main
├── .gitleaks.toml       — scoped secret-scanner allowlist
└── .github/
    ├── workflows/ci.yml      — Security, Core, CLI, Web, and Docker CI jobs
    ├── workflows/codeql.yml  — CodeQL (active when repo is public)
    ├── codeql-config.yml     — paths-ignore for captured fixtures
    └── dependabot.yml        — npm, Docker, and Actions updates (7-day cooldown)
```

The GitHub wiki (`optoutos.wiki`, separate git remote) is a human-facing
summary of `docs/` — check it for staleness after merges.

## Linting

Rslint (`@rslint/core`), not ESLint/`@typescript-eslint` — TypeScript
7.0's Go-based compiler broke `@typescript-eslint` compatibility. Each
package has its own `rslint.config.ts` co-located with its own
`tsconfig.json` and importing shared rules from root `rslint.shared.ts`.
A single root config referencing files across workspaces silently drops
type-aware rules with no warning (66/69 vs. 69/69 rules). Never
consolidate configs across packages.
