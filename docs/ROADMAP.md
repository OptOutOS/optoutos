# Roadmap

Where OptOutOS actually stands, and what's next. Updated 2026-12-15
(PRs #62–#69 — SAST/Gitleaks/Trivy CI hardening, automated TLS SMTP/IMAPS
email transport, solver-backed BeenVerified/InfoTracer search, per-broker
request throttling and cooldowns, Web UI fixes, and repo-native AI SDLC /
Spec-First SDD harness).
This is an honesty document, not a marketing one — see "MVP definition"
below for what still separates pre-alpha from a v0.1 release.

## MVP definition (what "done" looks like for v0.1)

For v0.1, **reliable live search + local match scoring (≥ 60%) + match-gated
email deletion letter generation (and optional automated TLS SMTP/IMAPS
transport)** is the releasable core loop. Automated web-form opt-out
submission is a bonus, not a v0.1 release blocker. Concretely:

- [x] Real working `search()` for **at least half** (6+/12) of the original
      target brokers — ✅ **6/12 reached in Round 18**: **5 direct**
      (`beenverified` 38-state `/people/` directory, `intelius`, `spokeo`,
      `thatsthem` with local Turnstile solver fallback, and `usphonebook`)
      plus `advancedbackgroundchecks` with local FlareSolverr.
- [ ] At least one **successful, verified, real removal submission** end to
      end (Issue `#8`; currently **zero** — the email deletion workflow has
      been verified through drafting, SMTP/IMAPS transport, reply triage, and
      escalation on synthetic data, and needs a live-searchable broker still
      holding a real household record to verify end to end).
- [x] Email-based removal path built — ✅ done (2026-12-14, Round 15 +
      PR `#63` automated SMTP/IMAPS transport; Issue `#9` closed). Verified
      compliance emails on 9/12 registered adapters, 25 privacy-law
      jurisdictions + California DROP, ≥60% match-gated deletion and
      follow-up letter drafting (manual `mailto:` / Copy with zero
      credentials required, plus optional zero-dependency TLS-enforced SMTP
      sending, per-broker alias routing, daily send caps, and read-only
      IMAPS reply polling with vault-only App Password storage),
      deterministic local reply triage (with negation and shared-domain
      redirect guards), encrypted `BrokerEmailRequest` lifecycle tracking,
      and Section 4 of the Web UI Review modal.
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

## Immediate next steps (in priority order, revised 2026-12-15)

1. **Expand live-searchable broker coverage beyond the initial 12** — five of
   the original 12 shortlist entries are dead, transferred, flat-403, or
   account-gated, and users who have already opted out of the 6 working
   search brokers need broader live search coverage to find remaining
   exposures. Run a read-only Lane 0 probe against high-yield US
   people-search aggregators (for example, TruePeopleSearch,
   FastPeopleSearch, CyberBackgroundChecks, FamilyTreeNow, Nuwber,
   PeopleFinders, VoterRecords, and SearchPeopleFree), then build `search()`
   and verified compliance-email metadata for the live-searchable winners
   via Lane 2 Spec-First SDD (`specs/`).
2. **First real, verified end-to-end removal submission (Issue `#8`)** —
   once search finds a live listing for a real profile, verify the full
   search → ≥ 60% match → email deletion draft/SMTP send → IMAPS reply
   triage loop end to end.
3. **Live solver-backed DOM capture for InfoTracer and BeenVerified's
   13-state portal** — PR `#64` wired the Turnstile solver fallback into both
   adapters, and both intentionally fail closed (`UNVERIFIED_RESULT_DOM`)
   until real post-submit search HTML is captured and tested. Verify first
   whether Mullvad VPN IP blocks or Turnstile widgets are the active gate.
4. **Spokeo `/optout` live reachability (Issue `#7`)** — `candidateId` /
   `listingUrl` threading is already shipped across core and Web UI; only
   live reachability and DOM verification of Spokeo's `/optout` form remain.
5. **Self-hosted reCAPTCHA v2 solver evaluation (Issue `#12`)** — lower
   priority now that verified compliance-email deletion covers Advanced
   Background Checks and US Phone Book without solving reCAPTCHA v2.

## Shipped milestone archive (Rounds 7–20)

- **USPhonebook & Spokeo & BeenVerified & That'sThem live search** — ✅ done
  (Rounds 6–18); 6/12 original brokers live-searchable (5 direct +
  Advanced Background Checks via FlareSolverr).
- **Turnstile solver & FlareSolverr integrations** — ✅ done (Rounds 3, 4,
  and PR `#64`).
- **Per-candidate `candidateId` / `listingUrl` threading** — ✅ done across
  `packages/core` and `apps/web`.
- **Scheduled re-runs & scrubbed JSONL audit log** — ✅ done (`schedule-run`,
  `docs/SCHEDULING.md`).
- **Email-based removal path + TLS SMTP/IMAPS transport** — ✅ done
  (Round 15 + PR `#63`; Issue `#9` closed).
- **Shared anti-bot detector & `docs/ADAPTER_GUIDE.md`** — ✅ done
  (`packages/core/src/brokers/detection.ts`).
- **Hardened local/LAN HTTPS Web GUI & Docker Compose packaging** — ✅ done
  (`apps/web`, `Dockerfile`, `compose.yml`, `docs/DOCKER.md`).
- **Broker request throttling & exponential rate-limit cooldowns** — ✅ done
  (PR `#65`, `packages/core/src/throttler.ts`).
- **Repo-native AI SDLC, Spec-First SDD, & deterministic Vitest harnesses**
  — ✅ done (PR `#69`, `docs/AI_SDLC.md`, `specs/`, `npm run verify`).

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
  `/optout` reachability (`candidateId` threading already shipped).
- [#8](https://github.com/OptOutOS/optoutos/issues/8) First real, verified
  end-to-end broker removal submission.
- ~~[#9](https://github.com/OptOutOS/optoutos/issues/9) Email-based removal
  path~~ — ✅ closed (shipped Round 15 + PR `#63`).
- [#12](https://github.com/OptOutOS/optoutos/issues/12) Evaluate
  self-hosted reCAPTCHA v2 solver for Advanced Background Checks /
  US Phone Book opt-out.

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
