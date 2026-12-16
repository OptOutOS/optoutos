---
id: "001"
title: "AI-native SDLC, Spec-First SDD workflow, and deterministic architecture/spec harness"
status: implemented
lane: full
created: "2026-12-15"
updated: "2026-12-15"
pr: "" # filled on merge
---

# Spec 001: AI-Native SDLC, Spec-First SDD Workflow, and Deterministic Harness

> **Lifecycle rule:** Active specs in `specs/` govern one in-flight change.
> Before merge, archive this file to `specs/archive/` with `status: implemented`
> and fold durable decisions into `docs/DESIGN.md` / `docs/ROADMAP.md`.

## Problem & Outcome

- **Problem:** OptOutOS enforces strict TDD and leak scanning, but its broader
  AI-assisted development lifecycle has four gaps: (1) no risk-tiered
  Spec-First SDD contract before multi-file or security-boundary changes;
  (2) key architectural invariants (workspace layering, per-package Rslint
  isolation, and CI workspace coverage) exist only as prose rather than
  deterministic CI sensors; (3) `AGENTS.md` grew into a 236-line overview with
  a static file tree and lacked an explicit code-over-stale-doc precedence
  rule; and (4) contributors lack a single local `npm run verify` command.
- **Outcome:** A zero-dependency, repo-native AI SDLC (`docs/AI_SDLC.md`,
  `specs/`, trimmed prescriptive `AGENTS.md`, updated `CONTRIBUTING.md` and PR
  Evidence Packet, `npm run verify`) backed by deterministic Vitest harness
  sensors that enforce layering, Rslint isolation, CI parity, doc-path
  freshness, and spec-to-test traceability on every build.

## Non-Goals

- Installing external SDD CLI frameworks (`spec-kit`, `OpenSpec`, `BMAD`, or
  `Kiro`) or adding any npm/Python runtime dependencies.
- Maintaining permanent narrative mirrors of every existing feature in `specs/`
  (executable tests and canonical `docs/` remain the living source of truth).
- Changing runtime behavior of broker adapters, encrypted stores, CLI commands,
  or Web GUI routes.

## Invariants Checked

- [x] Privacy-minimization gate unchanged (`packages/core/src/brokers/engine.ts` untouched)
- [x] Zero real PII or secrets in repo, `.runs.jsonl`, error URLs, or CLI argv
- [x] Layering preserved (`apps/*` depend only on `packages/core`) — now mechanically enforced
- [x] Anti-bot vs. paywall-bypass policy preserved (`THREAT_MODEL.md` untouched)
- [x] Zero new production or dev dependencies added (`package-lock.json` unchanged)

## Acceptance Criteria

- **AC-1:** WHILE any workspace exists under `packages/*` or `apps/*`, THE
  SYSTEM SHALL fail tests if an app workspace depends on or imports another app
  workspace, or if `packages/core` depends on or imports any `apps/*` workspace.
- **AC-2:** WHILE the repository uses Rslint, THE SYSTEM SHALL fail tests if a
  root `rslint.config.*` file exists or if any workspace lacks its own
  `tsconfig.json` and `rslint.config.ts` importing `rslint.shared.ts`.
- **AC-3:** WHEN any workspace exists under `packages/*` or `apps/*`, THE
  SYSTEM SHALL fail tests if `.github/workflows/ci.yml` does not include a job
  referencing that workspace's `working-directory`.
- **AC-4:** WHEN `AGENTS.md`, `CONTRIBUTING.md`, `specs/README.md`, or
  `docs/AI_SDLC.md` cites a repo-relative path in backticks, THE SYSTEM SHALL
  fail tests if that referenced path does not exist in the repository.
- **AC-5:** WHEN a spec file exists in `specs/` or `specs/archive/`, THE SYSTEM
  SHALL validate required YAML frontmatter fields and SHALL fail tests if an
  active spec in `specs/` has `status: implemented` or `superseded`, or if an
  archived spec in `specs/archive/` has `status: draft` or `approved`.
- **AC-6:** WHEN a spec file is validated, THE SYSTEM SHALL require numbered
  `AC-N` acceptance criteria containing prescriptive `SHALL` or `SHALL NOT`
  wording and SHALL fail tests if any unresolved `[OPEN:` or
  `[NEEDS CLARIFICATION` marker appears when `status` is `approved` or
  `implemented`.
- **AC-7:** WHEN a spec file has `status: implemented`, THE SYSTEM SHALL fail
  tests if any declared `AC-N` lacks a mapped test file in `## Verification`,
  if any mapped test file does not exist on disk, or if the mapped test file
  does not contain that `AC-N` identifier.
- **AC-8:** WHEN a contributor runs `npm run verify` from the repository root,
  THE SYSTEM SHALL run workspace build, lint, typecheck, all tests (including
  the architecture and spec harnesses), and `node --check apps/web/public/app.js`,
  exiting non-zero if any check fails.
- **AC-9:** WHILE OptOutOS enforces its anti-bot policy and clean production
  builds, THE SYSTEM SHALL fail tests if any package manifest includes a
  third-party CAPTCHA-solving API or bypass plugin, if any workspace
  `tsconfig.json` or emitted `dist/` directory leaks test/harness files, or if
  `.github/workflows/ci.yml` omits a non-commented `node --check` syntax check
  for `public/app.js`.
- **AC-10:** WHILE the repository uses GitHub Issues for Stage-0 AI SDLC
  intake, THE SYSTEM SHALL ship `.github/ISSUE_TEMPLATE/config.yml`,
  `.github/ISSUE_TEMPLATE/feature.yml`, and `.github/ISSUE_TEMPLATE/bug.yml`
  that classify work lanes (`Lane 0` / `Lane 1` / `Lane 2`) and prohibit
  pasting real PII or credentials into issues.

## Boundaries & Failure Modes

- **Pre-conditions:** Node >= 22.12, git tracked/working-tree files present,
  existing workspace layout (`packages/core`, `apps/cli`, `apps/web`).
- **Post-conditions:** All existing 571 tests plus new harness tests pass
  locally via `npm run verify` and in all 5 hosted GitHub Actions CI jobs;
  production `packages/core/dist` output contains zero test/harness code.
- **Failure / undefined cases:** Relative imports escaping workspace boundaries
  (`../../apps/web/...`), placeholder paths in docs (`specs/<NNN>-<slug>.md`,
  `packages/core/src/...test.ts`, globs like `apps/*`), CRLF vs. LF line endings
  on Windows/Linux, and YAML frontmatter with inline comments.

## Open Questions

- None.

## Plan (Bounded Blast Radius)

- **Files to touch:**
  - `specs/README.md`, `specs/_templates/change.md`, `specs/_templates/bug.md`,
    `specs/archive/001-ai-sdlc-and-spec-harness.md` — SDD workflow and templates
  - `docs/AI_SDLC.md` — canonical AI-native SDLC playbook
  - `docs/DESIGN.md` — Decision #13 recording rationale for repo-native SDD + harness
  - `AGENTS.md` — trim to ~100-line prescriptive map + code-precedence rule
  - `CONTRIBUTING.md`, `.github/pull_request_template.md`,
    `.github/ISSUE_TEMPLATE/{config,feature,bug}.yml`, `.github/workflows/ci.yml` —
    intake forms, risk-tiered lanes, PR Evidence Packet, and CI frontend syntax parity
  - `package.json` — add single-command `npm run verify` script
  - `packages/core/tsconfig.json` — exclude `src/**/__test-*.ts` helpers from `dist/`
  - `packages/core/src/architecture-harness.test.ts` — AC-1, AC-2, AC-3, AC-4, AC-8, AC-9, AC-10
  - `packages/core/src/spec-harness.test.ts` — AC-5, AC-6, AC-7
- **Ordered TDD slices:**
  1. Write RED tests for `architecture-harness.test.ts` (AC-1..AC-4, AC-8) and
     `spec-harness.test.ts` (AC-5..AC-7), confirm RED failure on missing
     `docs/AI_SDLC.md`, `package.json#scripts.verify`, and unarchived spec.
  2. Implement `docs/AI_SDLC.md`, `AGENTS.md`, `CONTRIBUTING.md`,
     `.github/pull_request_template.md`, and `package.json` (`verify`).
  3. Archive `specs/001-ai-sdlc-and-spec-harness.md` to
     `specs/archive/001-ai-sdlc-and-spec-harness.md` with `status: implemented`
     and run `npm run verify` to confirm GREEN.

## Verification

| Criterion | Test File | Independent / Live Oracle |
| --- | --- | --- |
| AC-1 | `packages/core/src/architecture-harness.test.ts` | Synthetic cross-app `package.json` + TS import violation fixtures + live repo scan |
| AC-2 | `packages/core/src/architecture-harness.test.ts` | Synthetic root-config / missing-workspace-config fixtures + live repo scan |
| AC-3 | `packages/core/src/architecture-harness.test.ts` | Synthetic missing-CI-job fixture + live `.github/workflows/ci.yml` scan |
| AC-4 | `packages/core/src/architecture-harness.test.ts` | Synthetic broken doc-path fixture + live scan of all 4 governance docs |
| AC-5 | `packages/core/src/spec-harness.test.ts` | Synthetic misfiled/malformed frontmatter fixtures + live `specs/` scan |
| AC-6 | `packages/core/src/spec-harness.test.ts` | Synthetic weak-wording & `[OPEN: ...]` fixtures + live `specs/` scan |
| AC-7 | `packages/core/src/spec-harness.test.ts` | Synthetic ghost-test & uncited-AC fixtures + live `specs/archive/` scan |
| AC-8 | `packages/core/src/architecture-harness.test.ts` | Real execution of `npm run verify` from repo root + hosted GitHub Actions CI |
| AC-9 | `packages/core/src/architecture-harness.test.ts` | Synthetic banned-dependency, dist-leak, and commented-CI fixtures + live repo & `dist/` scan |
| AC-10 | `packages/core/src/architecture-harness.test.ts` | Live validation of `.github/ISSUE_TEMPLATE/{config,feature,bug}.yml` |
