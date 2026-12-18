# Roadmap

Where Abrogare actually stands, and what's next. Updated 2026-12-18
(PRs #62–#110 + Specs `005`–`016c` — SAST/Gitleaks/Trivy/CodeQL
`security-extended` hardening, automated TLS SMTP/IMAPS email transport,
built-in `patchright` Cloudflare & Turnstile solver, per-broker request
throttling and cooldowns, Tier 1 PII-free MCP server (`stdio` + opt-in TLS
Streamable HTTP, Spec `004`), Two-Tier Multi-State Broker Catalog with **749**
official US Data Broker Registry entries fused clean-room from CA CPPA (`625`),
TX SOS (`433`), & OR DFR (`399`) + VT Act 138 (`2027-01-01`) parser hook,
deterministic priority tiers, TX breach/child-data flags, verified parent-company
cascade families, and encrypted custom brokers & exclusions (Specs `005`/`013`),
built-in opt-in recurring scheduler (Spec `006`),
first-class CalPrivacy / CPPA & California Delete Act compliance
(`docs/PRIVACY_COMPLIANCE.md`, Spec `007`), former/maiden-name aliases
(Spec `008`), Privacy Command Dashboard & Needs You Inbox (Spec `009`),
rebrand to Abrogare (Spec `010`), Anti-Enrichment & Observed-Only Disclosure
Gate (Spec `011`), Built-In Local ONNX reCAPTCHA v2 Solver & Optional FOSS
Sidecar (`onnxruntime-node` + SHA-256-pinned 14-class tile classifier,
Spec `012`), Declarative Tier A Adapter Engine expanding to **47 active Tier A
adapters** (**22 live-searchable** of 31 active public people-search sites,
13 family-cascade/paywalled, 9 WAF/CAPTCHA-gated, 3 offline; **41 verified
compliance emails**, Spec `014`), Full-Loop Verification, Encrypted Before/After
Screenshot Proofs, Domain-Verified IMAPS Confirmation-Link Execution,
Parent-Company Cascade Suppression, Printable HTML Regulator Packets, &
Zero-PII Progress Digests (Specs `015`/`016c`), Consumer UX Parity, Encrypted
Backup/Restore with Dry-Run Preview, Zero-PII `.ics` Check-Ins, Full 22-Module
Direct Defenses with Protected Consumer Freeze Letters, Real Playwright Chromium
HTTPS E2E, & Deterministic Local Mock-Broker Full-Loop E2E (Specs
`016`/`016b`/`016c`), 15-competitor benchmark (`docs/COMPETITIVE_BENCHMARK.md`),
FOSS Zero-Knowledge Vision (`docs/VISION.md`), repo-native AI SDLC /
Spec-First SDD harness, the zero-backend `abrogare.org` public static website
generator (`scripts/build-site.mjs` + `.github/workflows/deploy-pages.yml`,
Spec `018`), and **Spec `017` Free Zero-Knowledge E2EE Sync (BYO Folder /
WebDAV / S3 SigV4) + Ed25519 Signed Catalog Update Manifest**, and **Spec `019`
Native Tauri 2 Desktop Packaging + Cross-Platform CI Build Matrix**; **Waves 1,
2, & 3 + static site + Zero-Knowledge E2EE Sync + Native Tauri 2 Desktop
packaging complete — ready for `v0.1.0` release**).
This is an honesty document, not a marketing one — see "MVP definition"
below for what still separates pre-alpha from a v0.1 release.

## MVP definition (what "done" looks like for v0.1)

For v0.1, **reliable live search + local match scoring (≥ 60%) + match-gated
email deletion letter generation (and optional automated TLS SMTP/IMAPS
transport)** is the releasable core loop. Automated web-form opt-out
submission is a bonus, not a v0.1 release blocker. Concretely:

- [x] Real working `search()` for **at least half** (6+/12) of the original
      target brokers — ✅ **21/47 Tier A adapters live-searchable out of the box**
      (10 hand-crafted + 11 live-verified declarative adapters added in Spec `014`),
      backed by Playwright and the **built-in on-demand `patchright` Cloudflare &
      Turnstile solver** (Spec `003`, default ON with zero external sidecar
      containers; external `FLARESOLVERR_URL` / `TURNSTILE_SOLVER_URL` remain
      optional overrides): `addresses`, `advancedbackgroundchecks`, `allpeople`,
      `anywho`, `beenverified`, `cyberbackgroundchecks`, `freepeopledirectory`,
      `instantcheckmate`, `intelius`, `mylife`, `peoplefinders`,
      `searchpeoplefree`, `smartbackgroundchecks`, `spokeo`, `thatsthem`,
      `truthfinder`, `usapeoplesearch`, `usphonebook`, `ussearch`, `veripages`,
      and `zabasearch` (plus `infotracer` Turnstile-backed path).
- [ ] At least one **successful, verified, real removal submission** end to
      end (Issue `#8`; currently **zero** — the email deletion workflow has
      been verified through drafting, SMTP/IMAPS transport, reply triage, and
      escalation on synthetic data, and needs a live-searchable broker still
      holding a real household record to verify end to end).
- [x] Email-based removal path built — ✅ done (2026-12-14, Round 15 +
      PR `#63` automated SMTP/IMAPS transport; Issue `#9` closed). Verified
      compliance emails on **41/47 registered Tier A adapters**, 25 privacy-law
      jurisdictions + California DROP, ≥60% match-gated deletion and
      follow-up letter drafting (manual `mailto:` / Copy with zero
      credentials required, plus optional zero-dependency TLS-enforced SMTP
      sending, per-broker alias routing, daily send caps, and read-only
      IMAPS reply polling with vault-only App Password storage),
      deterministic local reply triage (with negation and shared-domain
      redirect guards), encrypted `BrokerEmailRequest` lifecycle tracking,
      and Section 4 of the Web UI Review modal.
- [x] Scheduled/recurring runs — ✅ done (`2026-09-09` core engine + `2026-12-17`
      Spec `006` built-in in-app scheduler). Zero-dependency `InAppScheduler`
      with opt-in Web UI Settings controls, sidebar status badge, hardcoded
      search-only (`dryRun: true`) due re-checks, read-only IMAPS reply sync,
      fail-closed vault-lock abort, per-household cadence override (7–365 days;
      default 100 days), and non-PII `.runs.jsonl` entries tagged
      `evidence.scheduled: true`. See [docs/SCHEDULING.md](docs/SCHEDULING.md).
- [x] A packaged install path that isn't "clone the repo and run npm build"
      — ✅ Docker / Rancher Desktop container shipped (2026-12-14):
      multi-stage `Dockerfile` (`mcr.microsoft.com/playwright:v1.66.0-noble`,
      non-root `pwuser`, SHA-256-verified `bws` CLI v2.1.0), configurable
      `compose.yml` (`ABROGARE_PUBLISH_HOST` + `ABROGARE_WEB_PORT` defaulting
      to `127.0.0.1:4173`, plus optional internal-only `--profile flaresolverr`
      and `--profile cli` (`schedule-run`) services), **HTTPS by default**
      (`ABROGARE_TLS=auto`: persisted ECDSA P-256 self-signed cert in
      `/data/tls` with automatic SAN extraction, bring-your-own Let's Encrypt /
      CA cert via `ABROGARE_TLS_CERT`/`ABROGARE_TLS_KEY`, or `ABROGARE_TLS=off`
      for loopback reverse-proxy termination), opt-in `ABROGARE_WEB_HOST` +
      exact-origin `ABROGARE_ALLOWED_ORIGIN`, and `docs/DOCKER.md`. (Native
      desktop installer still deferred.)

**Current honest status: working spike / pre-alpha with a hardened core.**
The trust-critical foundation (privacy-minimization gate, encrypted
multi-person storage, anti-bot solver integration, scheduling/logging, CI
repo-hygiene PII/secret leak check, local Web UI with Review & Request
Transparency, match-gated email deletion letters + reply triage, TDD
discipline, and CI/security hygiene) is genuinely solid — but real
end-to-end verified removals on most brokers still remain ahead.

## What's built and verified (as of 2026-12-15, Round 21)

- `packages/core`: broker registry (**16 brokers registered** — all 12
  original shortlist brokers plus `peoplefinders`, `searchpeoplefree`,
  `truthfinder`, and `instantcheckmate` added in Spec `002`, with
  honestly-reported search/opt-out capabilities, verified `complianceEmail`/
  `legalEntityName`/`complianceSource`/`sharedPortalFamily` metadata on
  **13/16** adapters including `privacyrequest@whitepages.com`, ClustrMaps
  offline stub for its DNS `127.0.0.1` sinkhole, and Radaris updated for its
  2026-08-27 NJ court-ordered transfer), removal engine with the
  privacy-minimization gate, minimum-evidence denominator
  (`MIN_EVIDENCE_WEIGHT = 0.85`), fail-closed corroboration guard, ambiguity
  tie detection, persistent encrypted "Not me" dismissals + cross-broker
  doppelgänger scoring, and per-record `candidateId` targeting, multi-person
  encrypted household store (`LocalEncryptedFileStore` with scrypt N=32768 +
  atomic `0o600` fsync writes, and fail-closed `BitwardenSecretsPeopleStore`)
  with encrypted `HouseholdSettings`, reload-and-merge save concurrency
  safety, `authorizationRole` (`self` / `minor_child` / `authorized_adult`),
  relationship-aware scoring, and encrypted `BrokerEmailRequestSchema`
  lifecycle persistence, offline USPS Pub 28 address standardization +
  opt-in US Census Geocoder verification (`address/validate.ts`), shared
  stealth Playwright launcher (`browser.ts`), FlareSolverr/Byparr and
  Turnstile solver integrations with hostname-only error redaction, runtime
  overrides, and SSRF local-only URL validation, **live search for 10/16
  brokers** (`beenverified` 38-state directory, `instantcheckmate`,
  `intelius`, `peoplefinders`, `searchpeoplefree`, `spokeo`, `thatsthem`,
  `truthfinder`, and `usphonebook` directly via Playwright, plus
  `advancedbackgroundchecks` via FlareSolverr), **email deletion &
  reply-triage engine** (`packages/core/src/email/`: `jurisdictions.ts`,
  `letter-generator.ts`, `reply-classifier.ts`, `smtp-transport.ts`,
  `imap-transport.ts`, `email-service.ts`), shared-family request throttling
  and exponential cooldowns (`throttler.ts`, including `family:peopleconnect`
  across `intelius` + `truthfinder` + `instantcheckmate`), recurring-run
  scheduling + scrubbed non-PII JSONL audit logging (`scheduling/`,
  `logging/run-logger.ts` with recursive evidence-value scrubbing and
  torn-line recovery), and **CI repo-hygiene leak-check guardrail**
  (`repo-hygiene.test.ts`).
- `apps/web`: Hono 5 local/LAN Web UI (`127.0.0.1:4173`, `npm run web`)
  with default HTTPS, `HttpOnly; SameSite=Strict; Secure` session cookies,
  configurable inactivity auto-lock (which also cancels in-flight browser
  runs), strict CSP/clickjacking/Origin guards, BWS and passphrase unlock
  with exponential brute-force/scrypt-DoS backoff and fail-closed LAN BWS
  unlock guard (`ABROGARE_WEB_UNLOCK_SECRET`), authenticated
  `/api/system/status` probes, encrypted **Settings** modal, household and
  relationship CRUD, per-person broker dashboard, search-only-by-default
  run control, Review & Request Transparency modal, automated SMTP/IMAPS
  email deletion, and non-PII audit log viewer + Copy Summary / Export JSON.
  *(The standalone `apps/cli` wrapper was retired so Abrogare ships one
  cohesive Web UI surface backed by `@abrogare/core`.)*
- **Tooling**: linting on **Rslint** (`@rslint/core`) with TypeScript 7.0
  native `.ts` config loading on Node 22.
- CI/security: GitHub Actions CI (`Security` [actionlint, zizmor, npm audit,
  Gitleaks, Semgrep], `lint`, `typecheck`, `build`, frontend `node --check`,
  and `test` across `packages/core` and `apps/web`, plus CIS-hardened
  Docker image build with Trivy CVE scans, `--cap-drop=ALL --read-only`
  Playwright/patchright, default-HTTPS, and DISA STIG header smoke test),
  CodeQL (`javascript-typescript` and `actions`, excluding `__fixtures__/**`),
  Abrogare's maintainer-triggered release engine (`scripts/cut-release.mjs` +
  `.github/workflows/release.yml`, grouping changes by Abrogare domain chapter
  with live catalog SHA-256 digests and driving signed multi-arch GHCR image
  tags with SLSA provenance + keyless Cosign — zero noisy bot PRs), weekly
  zero-PII 5-pillar `catalog-integrity.yml` audits (`scripts/catalog-integrity.mjs`),
  Dependabot alerts and version
  updates, Secret Scanning + Push Protection, Private Vulnerability Reporting,
  GitHub Discussions, and deterministic Vitest hygiene/architecture/spec
  harness sensors (`repo-hygiene.test.ts`, `architecture-harness.test.ts`, and
  `spec-harness.test.ts`). The repository is public on GitHub with an active
  `Protect main` ruleset enforcing PR-only squash merges and 5 required status
  checks (Verify, Security, Docker, CodeQL JS/TS, and CodeQL Actions) alongside
  a client-side `.githooks/pre-push` guard.
- Governance docs: README, AGENTS, THREAT_MODEL (incl. ToS risk note and the
  revised anti-bot policy), SECURITY, CONTRIBUTING, REQUIREMENTS, DESIGN,
  AI_SDLC, `specs/` (templates + archived specs), DOCKER, BROKER_STATUS (21
  verification rounds), FLARESOLVERR, PEOPLE_STORE, SCHEDULING, and
  ADAPTER_GUIDE.

## Immediate next steps (in priority order, revised 2026-12-15)

1. **First real, verified end-to-end removal submission (Issue `#8`)** —
   redeploy to a self-hosted container with the 4 new live-searchable adapters
   (`peoplefinders`, `searchpeoplefree`, `truthfinder`, and
   `instantcheckmate`), search a real household profile to find a live
   listing, and verify the full search → ≥ 60% match → email deletion
   draft/SMTP send → IMAPS reply triage loop end to end.
2. **Next search expansion wave (Turnstile-gated brokers)** — VoterRecords,
   TruePeopleSearch, FamilyTreeNow, SmartBackgroundChecks, and
   PeopleSearchNow serve Cloudflare Turnstile challenges; once a local
   Turnstile solver or FlareSolverr is running alongside the container, probe and add
   their `search()` adapters via Lane 2 Spec-First SDD.
3. **Live solver-backed DOM capture for InfoTracer and BeenVerified's
   13-state portal** — confirmed live on 2026-12-15 that InfoTracer's
   `/optout/` is HTTP 200 and BeenVerified's `/svc/optout` is a Cloudflare
   Turnstile challenge (not a flat VPN IP block). Capture real post-submit
   search HTML with a live Turnstile solver to replace
   `UNVERIFIED_RESULT_DOM`.
4. **Spokeo `/optout` live DOM verification (Issue `#7`)** — confirmed live
   on 2026-12-15 that `spokeo.com/optout` is back to HTTP 200 with live
   `url` and `email` inputs (`candidateId` threading is already shipped).
5. **Self-hosted reCAPTCHA v2 solver evaluation (Issue `#12`)** — lower
   priority now that verified compliance-email deletion covers Advanced
   Background Checks and US Phone Book without solving reCAPTCHA v2.

## Shipped milestone archive (Rounds 7–21)

- **Expanded live search coverage (Spec 002)** — ✅ done (2026-12-15);
  added `peoplefinders`, `searchpeoplefree`, `truthfinder`, and
  `instantcheckmate` (16 registered, 10 live-searchable, 13 verified
  compliance emails, shared `family:peopleconnect` throttling).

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

- `apps/desktop` GUI — shipped via Spec `019` (Tauri 2 thin native wrapper
  supervising the local loopback `@abrogare/web` engine; code signing / notarization
  keys queued for public release channels).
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
see https://github.com/abrogare/abrogare/issues?q=is%3Aopen+label%3Abacklog
for the current live list. Snapshot (updated 2026-12-15):

- [#7](https://github.com/abrogare/abrogare/issues/7) Recheck Spokeo
  `/optout` reachability (`candidateId` threading already shipped).
- [#8](https://github.com/abrogare/abrogare/issues/8) First real, verified
  end-to-end broker removal submission.
- ~~[#9](https://github.com/abrogare/abrogare/issues/9) Email-based removal
  path~~ — ✅ closed (shipped Round 15 + PR `#63`).
- [#12](https://github.com/abrogare/abrogare/issues/12) Evaluate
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
