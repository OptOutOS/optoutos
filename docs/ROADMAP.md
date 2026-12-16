# Roadmap

Where OptOutOS actually stands, and what's next. Updated 2026-12-14 (Round
19 — full-repo security & concurrency hardening: fail-closed BWS store,
atomic vault writes, reload-merge concurrency safety, CLI/Web parity,
scrubbed evidence/error URLs, fail-closed LAN BWS unlock guard, unlock
brute-force backoff, plus Round 18's BeenVerified 38-state and That'sThem
live search adapters and ClustrMaps offline stub).
This is an honesty document, not a marketing one — see "MVP definition"
below for why this project is **not yet an MVP**, despite substantial
working infrastructure.

## MVP definition (what "done" looks like for v0.1)

An MVP for a data-broker removal tool means: a non-technical-ish user can
install it, add themselves, and have it **actually search AND remove** their
data from a meaningful fraction of the 12 target brokers, unattended,
repeatably. Concretely:

- [x] Real working `search()` for **at least half** (6+/12) of the target
      brokers — ✅ **6/12 reached in Round 18**: **5 direct** (`beenverified`
      38-state `/people/` directory, `intelius`, `spokeo`, `thatsthem` with
      local Turnstile solver fallback, and `usphonebook`) plus
      `advancedbackgroundchecks` with local FlareSolverr.
- [ ] At least one **successful, verified, real removal submission** end to
      end (currently: **zero** — automated web paths either require a live
      confirmed match or fail closed on active CAPTCHA/account gates, and
      the new email deletion workflow has been live-tested through drafting,
      reply triage, and escalation on synthetic data rather than a real
      confirmed removal).
- [x] Email-based removal path built — ✅ done (2026-12-14, Round 15 +
      automated SMTP/IMAP transport, issue #9). Verified compliance emails on
      9/11 registered adapters, 25 privacy-law jurisdictions + California DROP,
      ≥60% match-gated deletion and follow-up letter drafting (manual `mailto:`
      / Copy with zero credentials required, plus optional zero-dependency
      TLS-enforced SMTP sending, per-broker alias routing, daily send caps,
      and read-only IMAPS reply polling with vault-only App Password storage),
      deterministic local reply triage (with negation and shared-domain
      redirect guards), encrypted `BrokerEmailRequest` lifecycle tracking, and
      Section 4 of the Web UI Review modal.
- [x] Scheduled/recurring runs — ✅ done (2026-09-09). `schedule-run` CLI
      command, per-broker cadence (default 100 days, cited from
      privacyguides.org), non-PII JSONL audit log. See docs/SCHEDULING.md.
- [x] A packaged install path that isn't "clone the repo and run npm build"
      — ✅ Docker / Rancher Desktop container shipped (2026-12-14):
      multi-stage `Dockerfile` (`mcr.microsoft.com/playwright:v1.66.0-noble`,
      non-root `pwuser`, SHA-256-verified `bws` CLI v2.1.0), configurable
      `compose.yml` (`OPTOUTOS_PUBLISH_HOST` + `OPTOUTOS_WEB_PORT` defaulting
      to `127.0.0.1:4173`, plus optional internal-only `--profile flaresolverr`
      and `--profile cli` (`schedule-run`) services), **HTTPS by default**
      (`OPTOUTOS_TLS=auto`: persisted ECDSA P-256 self-signed cert in
      `/data/tls` with automatic SAN extraction, bring-your-own Let's Encrypt /
      CA cert via `OPTOUTOS_TLS_CERT`/`OPTOUTOS_TLS_KEY`, or `OPTOUTOS_TLS=off`
      for loopback reverse-proxy termination), opt-in `OPTOUTOS_WEB_HOST` +
      exact-origin `OPTOUTOS_ALLOWED_ORIGIN`, and `docs/DOCKER.md`. (Native
      desktop installer still deferred.)

**Current honest status: working spike / pre-alpha with a hardened core.**
The trust-critical foundation (privacy-minimization gate, encrypted
multi-person storage, anti-bot solver integration, scheduling/logging, CI
repo-hygiene PII/secret leak check, local Web UI with Review & Request
Transparency, match-gated email deletion letters + reply triage, TDD
discipline, and CI/security hygiene) is genuinely solid — but real
end-to-end verified removals on most brokers still remain ahead.

## What's built and verified (as of 2026-12-14, Round 19)

- `packages/core`: broker registry (**all 12 target brokers registered**,
  honestly-reported search/opt-out capabilities, verified `complianceEmail`/
  `legalEntityName`/`complianceSource`/`sharedPortalFamily` metadata on 9/12
  adapters including `privacyrequest@whitepages.com`, ClustrMaps offline stub
  for its DNS `127.0.0.1` sinkhole, and Radaris updated for its 2026-08-27
  NJ court-ordered transfer), removal engine with the privacy-minimization
  gate, minimum-evidence denominator (`MIN_EVIDENCE_WEIGHT = 0.85`),
  fail-closed corroboration guard, ambiguity tie detection, persistent
  encrypted "Not me" dismissals + cross-broker doppelgänger scoring, and
  per-record `candidateId` targeting, multi-person encrypted household store
  (`LocalEncryptedFileStore` with scrypt N=32768 + atomic `0o600` fsync
  writes, and fail-closed `BitwardenSecretsPeopleStore`) with encrypted
  `HouseholdSettings`, reload-and-merge save concurrency safety,
  `authorizationRole` (`self` / `minor_child` / `authorized_adult`),
  relationship-aware scoring, and encrypted `BrokerEmailRequestSchema`
  lifecycle persistence, offline USPS Pub 28 address standardization +
  opt-in US Census Geocoder verification (`address/validate.ts`), shared
  stealth Playwright launcher (`browser.ts`), FlareSolverr/Byparr and
  Turnstile solver integrations with hostname-only error redaction, runtime
  overrides, and SSRF local-only URL validation, **live search for 6/12
  brokers** (`beenverified` 38-state directory, `intelius`, `spokeo`,
  `thatsthem`, `usphonebook`, plus `advancedbackgroundchecks` via
  FlareSolverr), **email deletion & reply-triage engine**
  (`packages/core/src/email/`: `jurisdictions.ts`, `letter-generator.ts`,
  `reply-classifier.ts`), recurring-run scheduling + scrubbed non-PII JSONL
  audit logging (`scheduling/`, `logging/run-logger.ts` with recursive
  evidence-value scrubbing and torn-line recovery), and **CI repo-hygiene
  leak-check guardrail** (`repo-hygiene.test.ts`).
- `apps/cli`: `list-brokers`, `run` (profile-file or household-backed,
  dry-run by default, PII-redacted stdout by default with `--show-pii`
  opt-in, honoring vault settings, dismissals, and run logging), `person
  add/edit/list/link`, `schedule-run` (`--store`, `--broker`, `--execute`,
  honoring vault settings, dismissals, and reload-merge saves).
- `apps/web`: Hono 5 local/LAN Web UI (`127.0.0.1:4173`, `npm run web`)
  with default HTTPS, `HttpOnly; SameSite=Strict; Secure` session cookies,
  configurable inactivity auto-lock (which also cancels in-flight browser
  runs), strict CSP/clickjacking/Origin guards, BWS and passphrase unlock
  with exponential brute-force/scrypt-DoS backoff and fail-closed LAN BWS
  unlock guard (`OPTOUTOS_WEB_UNLOCK_SECRET`), authenticated
  `/api/system/status` probes, encrypted **Settings** modal, household and
  relationship CRUD, per-person broker dashboard, search-only-by-default
  run control, Review & Request Transparency modal, and non-PII audit log
  viewer.
- **Tooling**: linting on **Rslint** (`@rslint/core`) with TypeScript 7.0
  native `.ts` config loading on Node 22.
- CI/security: GitHub Actions CI (`Security` [npm audit, Gitleaks, Semgrep],
  `lint`, `typecheck`, `build`, `node --check public/app.js`, and `test`
  across `packages/core`, `apps/cli`, and `apps/web`, plus CIS-hardened
  Docker image build with Trivy CVE scans, `--cap-drop=ALL --read-only`
  Playwright, default-HTTPS, and DISA STIG header smoke test), Dependabot
  alerts and version updates, deterministic Vitest hygiene/architecture/spec
  harness sensors (`repo-hygiene.test.ts`, `architecture-harness.test.ts`, and
  `spec-harness.test.ts`), and **583 tests passing across 64 test files**
  (454 core + 41 CLI + 88 web). The repository follows GitHub Flow with a
  client-side `.githooks/pre-push` guard and is currently private on GitHub
  Free, so CodeQL is gated on `repository.private == false` (advanced setup
  excluding `__fixtures__/**`, ready if made public) and GitHub branch
  protection / secret scanning are inactive while private.
- Governance docs: README, AGENTS, THREAT_MODEL (incl. ToS risk note and the
  revised anti-bot policy), SECURITY, CONTRIBUTING, REQUIREMENTS, DESIGN,
  AI_SDLC, `specs/` (templates + archived specs), DOCKER, BROKER_STATUS (18
  verification rounds), FLARESOLVERR, PEOPLE_STORE, SCHEDULING, and
  ADAPTER_GUIDE.

## Immediate next steps (in priority order, revised 2026-09-09, Round 8)

1. **Extend the Turnstile solver to more brokers** — it's proven working
   (live-verified against a real EzSolver instance) and wired into
   That'sThem, but That'sThem's live site currently returns a flat
   CloudFront 403 before reaching the Turnstile challenge, so a full live
   proof against a *real* broker page is still pending. A live re-survey
   (BROKER_STATUS.md Round 5) found the other blocked brokers are actually
   IP-banned (Whitepages, CheckPeople) or now account-gated (BeenVerified) —
   neither is a problem the solver can fix. **Re-check That'sThem's
   CloudFront block periodically**, or find a broker with a clean,
   currently-live interactive-Turnstile-only gate as the next real proof
   target.
2. **USPhonebook search parsing** — ✅ done (2026-09-09, Round 7). Real
   search now works for all 3 brokers previously known to be
   FlareSolverr/browser-reachable.
3. **Thread a matched `candidateId` from `search()` into `optOut()`** — a
   real, not-yet-designed change to the `runRemoval()`/engine interface.
   Needed for Spokeo (which requires a broker-issued per-listing URL for
   opt-out) and would generalize to any broker with the same shape.
   Spokeo's `/optout` page itself is currently a flat 403 (Round 8, not a
   solver-fixable challenge) — **hold this work until the page is
   verifiably reachable again**, per an explicit decision not to guess
   selectors against an inaccessible page.
4. **A first real, verified removal submission** — needed to prove the full
   loop works, not just the search+scoring half. Requires either the
   solver to clear an opt-out-page challenge, or the candidateId-threading
   work above for a broker whose opt-out doesn't have an anti-bot gate at
   all.
5. **Scheduling** — ✅ done (2026-09-09). `schedule-run` CLI command,
   per-broker cadence tracked via a compact rollup on PersonRecord, a
   separate non-PII JSONL audit log, and docs/SCHEDULING.md covering
   cron/Task Scheduler setup.
6. **Email-based removal path** — ✅ done (2026-12-14, Round 15 + optional
   SMTP/IMAP transport, issue #9). Shipped with both a zero-credential
   manual `mailto:` / Copy workflow and optional zero-dependency TLS-enforced
   SMTP sending + read-only IMAPS reply polling (Purelymail, Migadu, Fastmail,
   and Custom presets; per-broker alias strategies; daily send caps; vault-only
   App Password storage) across 9 brokers with verified compliance emails, 25
   privacy-law jurisdictions + California DROP, ≥60% match-gated removal
   and follow-up letters (`refuse_id`, `overdue_reminder`, `final_notice`),
   deterministic local reply classification (with negation and shared-domain
   redirect guards), encrypted `BrokerEmailRequest` lifecycle tracking, and
   Section 4 of the Web UI Review modal. Note: email remains a *mechanism*,
   not a scope decision — see the scope policy below.
7. **BeenVerified (account-gated)** — deprioritized by level of effort, not
   out of scope (policy decided 2026-09-10, GitHub issue #11 closed): every
   broker stays on the roadmap regardless of shape, but account-gated
   brokers queue behind lower-effort/higher-yield ones. When this comes up
   in priority order, the open design question is *how* — e.g. whether
   OptOutOS ever accepts a user-supplied already-authenticated
   session/cookie, versus staying permanently manual-only for this specific
   broker while remaining "in scope."
8. **Adapter-authoring kit** — ✅ done (2026-09-10). The stated future-scaling
   lever for going from ~12 to ~200 brokers. Delivered as: (a)
   `packages/core/src/brokers/detection.ts` — a single tested shared
   anti-bot-marker detector, replacing six independently hand-rolled
   versions that had real observed drift between them (found while
   building this); all 7 real adapters migrated to use it, 0 test
   regressions (150 core tests green after the refactor); (b)
   `docs/ADAPTER_GUIDE.md` — the guide `types.ts` referenced by name since
   the project's early days but never actually existed until now, covering
   the 3 proven adapter patterns (direct-Playwright, FlareSolverr-raw-HTML,
   Turnstile-solver) with real code drawn from this codebase, plus the
   fail-closed/verification-discipline rules every adapter must follow.
   Written from 7+ real adapters, not speculatively in advance of having
   any.
9. **Web GUI** — ✅ functional local/LAN HTTPS Web UI shipped (2026-12-11,
   hardened Docker + default HTTPS added 2026-12-14). `apps/web` (Hono 5
   server defaulting to `127.0.0.1:4173` over HTTPS, launched via
   `npm run web` or `docker compose up`) now delivers: BWS and passphrase-prompt unlock, full
   household and relationship CRUD (issue #13 — done), per-person broker
   dashboard with honest search/opt-out capability badges, due status, and
   manual opt-out links (issue #14 — done), **run control with a mandatory
   search-only default, targeted `candidateId` takedown, and explicit live
   confirmation gate** (issue #15 — done), a **Review & Request
   Transparency modal** (all returned candidate records, per-field match
   signals, listing links, exact sent vs. withheld fields, and opt-out
   preview — kept in local RAM only and stripped from audit logs), live job
   progress polling, system/solver readiness pills, and a non-PII JSONL
   audit log viewer. Direct headless-Chromium live search works on Spokeo,
   Intelius, and US Phone Book (plus Advanced Background Checks with local
   FlareSolverr). Shared household commands (`person-commands.ts`), broker
   run orchestration (`run-for-person.ts`), run-log path resolution
   (`runLogPathFor`), broker registry (`registry.ts`), and request throttling
   + rate-limit circuit breaker (`throttler.ts`) all live in `packages/core`,
   shared by both CLI and Web UI.
10. **Broker request throttling and rate-limit cooldowns** — ✅ done
   (2026-12-15). Per-broker and shared-owner-family (`Spokeo` + `That'sThem`;
   `USPhonebook` + `Advanced Background Checks`) jittered pacing (default
   10–18 s), greedy inter-family spacing in `runBrokersForPerson()` and
   `runScheduledChecks()`, 2–4 s jittered pause before state-only fallback
   navigations, automatic exponential circuit-breaker cooldown (`30m → 60m →
   120m` cap) on `WAF_RATE_LIMITED` / HTTP `429` failing closed with
   `RATE_LIMIT_COOLDOWN` (`transport: "none"`, 0 PII sent), encrypted vault +
   env-var configuration, and Settings modal controls + manual cooldown reset.

## Scope policy: no broker is dropped for its shape (2026-09-10)

Every one of the 12 target brokers gets *some* handling path — even if
today that path is "documented as correctly failing closed," not a working
adapter. Brokers with unusual constraints (account-gating, email-only
confirmation, manual-only identity flows) are **deprioritized by level of
effort, never permanently excluded** for being a different shape. See
GitHub issue #11 (closed) for the specific BeenVerified case this policy
was decided against.

## Deferred / explicitly out of scope for now

- `apps/desktop` GUI — not started, no timeline.
- `apps/cloud` Terraform/AWS deployment — scaffolded then de-scoped after
  the local-first pivot (see DESIGN.md #1); revisit only if real demand for
  unattended cloud scheduling emerges that a local cron job can't satisfy.
- Passphrase recovery for `LocalEncryptedFileStore` — deliberately absent
  (see DESIGN.md), but the backup/rotation *runbook* for users is not yet
  written. Should exist before recommending this to anyone non-technical.
- Packaged distribution via npm publish or standalone binary (hardened Docker
  image and Compose stack shipped via `Dockerfile`, `compose.yml`, and
  `docs/DOCKER.md`).

## Process gaps worth closing (not code, but real risk)

Tracked as GitHub issues (label: `backlog`) rather than left as prose here —
see https://github.com/OptOutOS/optoutos/issues?q=is%3Aopen+label%3Abacklog
for the current live list. Snapshot (updated 2026-12-15):

- [#7](https://github.com/OptOutOS/optoutos/issues/7) Recheck Spokeo
  `/optout` reachability; unhold candidateId threading.
- [#8](https://github.com/OptOutOS/optoutos/issues/8) First real, verified
  end-to-end broker removal submission.
- ~~[#9](https://github.com/OptOutOS/optoutos/issues/9) Email-based removal
  path~~ — ✅ shipped (2026-12-14).
- [#10](https://github.com/OptOutOS/optoutos/issues/10) Autonomous/
  background work has no delivery guarantee to `main` — found 2026-09-10
  when 20 orphaned git worktrees (2 with real unmerged work) turned up
  never pushed or reported.

Other standing risks, not yet worth their own issue:

- **Legal/ToS risk**: scraping broker sites for opt-out purposes likely
  violates their Terms of Service even when the intent is benign. Written
  down as an accepted risk in THREAT_MODEL.md.
- **Versioning/release policy**: no CHANGELOG, no semver tags, no publish
  plan. Fine at pre-alpha; will matter once anyone besides the maintainer
  installs this.
- **Decision log / ADRs**: DESIGN.md's "Key decisions" section works for
  now: if the volume of one-off narrower decisions grows, consider
  lightweight per-decision ADR files instead of one growing document.
- **Dependency-version drift between sub-packages**: `apps/cli` and
  `packages/core` each had their own `devDependencies` and drifted out of
  sync across several PRs (TypeScript, ESLint, `@types/node` ranges
  diverged). Fixed 2026-09-09 by moving shared devDependencies to the root
  `package.json`. Lesson: after any dependency bump, do a genuinely clean
  reinstall (`rm -rf node_modules package-lock.json && npm install`)
  before trusting the result — a reused lockfile can mask a real
  `ERESOLVE` conflict (this is exactly how the TypeScript 7 / Rslint issue
  above was discovered).
