# OptOutOS

**A FOSS, local-first engine for removing your personal data from online data brokers.**

Data brokers and "people search" sites republish your name, address, phone number,
relatives, and more — usually sourced from a small handful of aggregators. OptOutOS
automates opting you out of those aggregators, prioritizing **privacy, security, and an
intuitive experience** over convenience shortcuts that require trusting a third party
with your PII.

## Why another one of these?

Most existing tools in this space are either:
- Commercial SaaS (Optery, Incogni, DeleteMe, EasyOptOuts) — closed-source, you must
  trust their servers with your PII.
- Abandoned/thin FOSS scripts — broker lists rot fast; no shared core architecture.

The [Privacy Guides community has explicitly stated](https://discuss.privacyguides.net/t/what-s-the-best-data-removal-service/19652)
that the correct architecture is **local-first**: an app that runs on your own device
and programmatically fills opt-out forms, so your PII never leaves your machine unless
you explicitly choose a self-hosted cloud deployment. OptOutOS is built around that
principle from day one.

## Architecture

```
packages/core     — broker registry, removal engine, PII-source abstraction,
                     Playwright adapters, evidence logging (shared by every surface)
apps/cli          — local-first CLI client (built, working)
apps/web          — local-only web GUI (Hono; built, working)
apps/desktop      — (planned) native wrapper, deferred in favor of the web GUI
apps/cloud        — (scaffolded, de-scoped) Terraform + Lambda container for
                     self-hosted scheduled runs — see docs/DESIGN.md "Local-first pivot"
```

Two deployment modes, one engine:
- **Local-first (default):** PII never leaves your machine. You run the CLI (or later,
  the desktop app) yourself, on your own schedule.
- **Self-hosted cloud (opt-in):** deploy your own isolated AWS stack via Terraform for
  unattended scheduled runs. PII is envelope-encrypted per-deployment (your own KMS
  key); no shared infrastructure between deployments, ever.

## Broker priority list

Starting with the ~12 aggregator-tier brokers identified by Privacy Guides as covering
most smaller people-search sites by resale:

Advanced Background Checks, BeenVerified, CheckPeople, ClustrMaps, InfoTracer,
Intelius, PublicDataUSA, Radaris, Spokeo, That's Them, USPhonebook, Whitepages.

See `packages/core/src/brokers/` for the per-broker config/adapter status.

## Design principles (non-negotiable)

1. **No telemetry, no phone-home, no analytics** in the reference build. Any optional
   network calls (e.g. broker-registry update checks) are opt-in and disclosed.
2. **PII is never logged.** Loggers redact known PII fields at the boundary.
3. **PII source is pluggable**, never hardcoded: local file, environment, a password
   manager (e.g. Bitwarden Secrets Manager), or cloud KMS-encrypted storage.
4. Designed to meet [Privacy Guides' data-removal-service criteria](https://www.privacyguides.org/en/data-broker-removals/#criteria):
   not white-labeled, no data-broker industry affiliation, PII used only for opt-out.
5. **Anti-bot bypass is in scope using real-browser, locally-run solvers only**
   (revised 2026-09-09 — see THREAT_MODEL.md "Anti-bot / CAPTCHA policy"); no
   third-party paid CAPTCHA-solving API is ever used. Email is the last-resort
   removal method, not the primary anti-bot workaround.

## Quick start (Docker / Rancher Desktop — recommended)

```bash
docker compose up -d --build
```

Open **https://127.0.0.1:4173** in your browser (or set `OPTOUTOS_PUBLISH_HOST`, `OPTOUTOS_WEB_PORT`, and `OPTOUTOS_ALLOWED_ORIGIN` to serve over HTTPS on a NAS/LAN IP and custom port). Both encryption at rest (`AES-256-GCM` + `scrypt` or Bitwarden Secrets Manager) and encryption in transit (HTTPS with an auto-generated, persisted ECDSA P-256 self-signed cert in `/data/tls`, or bring-your-own Let's Encrypt / CA PEMs) are enabled by default. The container image bundles Node, matching Playwright Chromium, and the SHA-256-verified Bitwarden Secrets Manager CLI (`bws`), and runs strictly as non-root `pwuser`. See [docs/DOCKER.md](docs/DOCKER.md) for NAS/LAN setup, Let's Encrypt DNS-01 options, Bitwarden Secrets Manager mode, the optional internal-only `--profile flaresolverr` sidecar, and one-shot `schedule-run`.

## Quick start (local Node development)

```bash
npm install
npm run build
npm run web
```

Then open **https://127.0.0.1:4173** in your browser (binds to `127.0.0.1` over HTTPS with an auto-generated, persisted self-signed cert in `~/.optoutos/tls` by default; pass `--tls=off` only behind a local TLS reverse proxy).
- **Local encrypted file (default):** uses `~/.optoutos/household.enc.json` (override with `--store <path>` or `OPTOUTOS_WEB_STORE_PATH`). First launch prompts to create and confirm a passphrase.
- **Bitwarden Secrets Manager:** set `BWS_ACCESS_TOKEN` and `OPTOUTOS_BWS_SECRET_ID` before launching, then click **Unlock Vault** (on non-loopback LAN/NAS origins, also set `OPTOUTOS_WEB_UNLOCK_SECRET`, or set `OPTOUTOS_ALLOW_UNAUTHENTICATED_BWS_LAN=1` only behind an authenticating reverse proxy).
- **Optional local solvers:** set `FLARESOLVERR_URL` (e.g., `http://127.0.0.1:8191`) to unlock Cloudflare-challenged search on Advanced Background Checks (BeenVerified 38-state directory, Spokeo, Intelius, That'sThem, and US Phone Book search directly via headless Chromium without FlareSolverr), and `TURNSTILE_SOLVER_URL` for local Turnstile solving.
- **Run safety:** the Web UI defaults to **Search only (Dry run)** on every screen load and resets after every run; live removal requires switching to Execute (or approving a specific verified record in the Review modal) and checking the explicit confirmation box.

## Status

🚧 Working spike / pre-alpha with a hardened core — not yet an MVP. **5/12
registered brokers** support live direct headless-Chromium search
(BeenVerified 38-state `/people/` directory, Intelius, Spokeo, That'sThem
with local Turnstile-solver support, and US Phone Book), **1** requires
local FlareSolverr (Advanced Background Checks), **4** are verified
manual-only (CheckPeople, InfoTracer, PublicDataUSA, and Whitepages —
honestly reporting `requires_manual_verification` with 0 PII sent), and
**2** are offline/transferred (ClustrMaps DNS-sinkholed to `127.0.0.1`;
Radaris.com transferred under its 2026-08-27 NJ court order). A functional
local Web UI (BWS and passphrase unlock with exponential brute-force
backoff and fail-closed LAN BWS unlock guard, encrypted **Settings** modal
for solvers, paywall bypass, and idle auto-lock, CSP-safe tooltips, full
household and relationship CRUD with offline USPS Pub 28 address
standardization + opt-in US Census Geocoder verification, per-person
authorized-agent capacity roles, per-person broker dashboard, issue #15 run
control with mandatory search-only default, live progress, lock-triggered
run cancellation, Review & Request Transparency modal showing
minimum-evidence-gated match signals, tie warnings, persistent encrypted
**"Not me"** dismissals + cross-broker doppelgänger scoring, exact
sent/withheld fields, targeted per-record takedown, **issue #9
match-gated Email Deletion Letter & Follow-Up workflow** across 9 brokers
with verified compliance emails, 25 privacy-law jurisdictions + California
DROP, local Paste Broker Reply triage, and encrypted request lifecycle
tracking, plus a non-PII audit log viewer) is built and packaged as a
CIS-hardened multi-stage Docker / Rancher Desktop container (`Dockerfile`,
`compose.yml`, `docs/DOCKER.md`, `docs/SECURITY_BENCHMARKS.md`), backed by
**516 passing tests** (including a CI repo-hygiene PII/secret leak-check
guardrail and a live CI CIS-hardened container build, default-HTTPS, and
DISA STIG header smoke test). Zero real removal submissions have completed
end to end yet. See [docs/ROADMAP.md](docs/ROADMAP.md) for the honest
current state and priorities, and the [wiki's Project Status & MVP
page](https://github.com/OptOutOS/optoutos/wiki/Project-Status-and-MVP) for
a human-readable summary.

## Contributing

See [AGENTS.md](AGENTS.md) for the development guide (architecture,
layering rules, verification discipline, what's in/out of scope) —
written for AI coding assistants and human contributors alike.

## License

AGPL-3.0 — see [LICENSE](./LICENSE). Chosen specifically to prevent closed-source SaaS
resale of this project without contributing improvements back.
