# OptOutOS

**Free, open-source (AGPL-3.0), local-first personal data broker removal tool.**

Commercial data-removal services charge recurring subscriptions and require handing your most sensitive personal information to a central cloud server. OptOutOS flips that model: your household's personal data stays encrypted on your own device (or in your own Bitwarden Secrets Manager vault), broker searches send only the minimum fields needed to check whether a listing exists, and **no removal request is ever sent unless an on-device match clears the confidence gate**.

---

## Key principles

1. **Zero central PII server.** Your household store is encrypted locally with AES-256-GCM + `scrypt` (`N=32768`, 32 MiB/derivation) or stored in your own Bitwarden Secrets Manager vault.
2. **Search-first privacy minimization.** OptOutOS never proactively sends your full personal information to a broker that does not list you. Searches use minimal `searchFields` only, score candidates locally against your household profile, and **fail closed** below the 60% confidence threshold (`MIN_EVIDENCE_WEIGHT = 0.85`).
3. **Built-in out-of-the-box challenge handling — zero paid CAPTCHA APIs.** An on-demand, locally run `patchright` browser solver (headed Chromium under ephemeral `Xvfb` with strict SSRF validation and zero access to household vault data) handles Cloudflare JS and Turnstile challenges out of the box on Linux kernels `>= 3.17`, macOS, and Windows. Older NAS kernels (`< 3.17`, such as Synology DS916+) are auto-detected and can use the optional internal FlareSolverr sidecar. Paid third-party CAPTCHA APIs (2Captcha, CapSolver, etc.) are permanently banned.
4. **Hardened by default.** The Web UI defaults to HTTPS (`OPTOUTOS_TLS=auto` with persisted ECDSA P-256 self-signed cert), loopback binding (`127.0.0.1:4173`), `HttpOnly; SameSite=Strict; Secure` session cookies, 15-minute sliding inactivity auto-lock, strict CSP/Origin guards, and CIS-hardened Docker containers (`USER pwuser`, `cap_drop: [ALL]`, `read_only: true`, `no-new-privileges:true`).
5. **PII-free audit logs.** Run logs (`.runs.jsonl`) and one-click **Copy Summary / Export JSON** exports store only UUIDs, broker slugs, statuses, timestamps, candidate counts, and scores — never names, addresses, phones, emails, or profile URLs.

---

## Quick start (Docker — recommended)

Pull the prebuilt multi-arch (`linux/amd64` + `linux/arm64`) container image from GitHub Container Registry and start the hardened Web UI on `https://127.0.0.1:4173`:

```bash
docker compose pull && docker compose up -d
```

Or build locally from source:

```bash
docker compose up -d --build
```

Open `https://127.0.0.1:4173` in your browser, create or unlock your encrypted household store, add your household members (and link relationships), and run a **Search Only** scan across all live-searchable brokers.

- **LAN / NAS deployment (Synology, Unraid, TrueNAS, Linux):** See [docs/DOCKER.md](docs/DOCKER.md) for `OPTOUTOS_PUBLISH_HOST`, `OPTOUTOS_ALLOWED_ORIGIN`, persistent `/data` volumes, and Linux kernel `< 3.17` FlareSolverr sidecar fallback.
- **Bitwarden Secrets Manager (`bws`) backend:** Supported natively alongside local passphrase-encrypted stores (`docs/DOCKER.md`, `docs/PEOPLE_STORE.md`).

### Local Node.js development (Node >= 22.12)

```bash
npm ci
npm run verify   # build, 69-rule Rslint, strict TS7 typecheck, Vitest suite, frontend syntax check
npm run web      # start the Web UI on https://127.0.0.1:4173
```

---

## Architecture

```text
packages/core   — broker registry (16 US brokers), privacy-minimization removal engine,
                  confidence matcher, built-in patchright + external solver abstractions,
                  encrypted multi-person household store (AES-256-GCM / BWS),
                  automated TLS SMTP / IMAPS legal-deletion email engine,
                  scheduling engine, and PII-free JSONL audit logger
apps/web        — Hono 5 local/LAN HTTPS Web UI (vault unlock, household & relationship CRUD,
                  per-person broker dashboard, search-only-by-default run control,
                  Review & Request Transparency modal, "Not me" cross-broker doppelgänger
                  suppression, automated SMTP/IMAPS email deletion, and audit log export)
```

---

## Current status (honest)

- **16 US data brokers registered**, **10 live-searchable out of the box** (`advancedbackgroundchecks`, `beenverified`, `instantcheckmate`, `intelius`, `peoplefinders`, `searchpeoplefree`, `spokeo`, `thatsthem`, `truthfinder`, `usphonebook`), and **13 brokers with verified compliance email addresses** for CCPA/CPRA, VCDPA, CPA, CTDPA, TDPSA, and GDPR/UK-GDPR deletion letters.
- **Automated SMTP + IMAPS email deletion** is implemented with per-broker alias generation, daily send caps, reply classification, follow-up/final-notice state machine, and vault-only masked credentials.
- **Search-only dry run is the default.** Interactive web-form opt-out automation and first real end-to-end removal verification remain tracked in [docs/ROADMAP.md](docs/ROADMAP.md) and [docs/BROKER_STATUS.md](docs/BROKER_STATUS.md).

---

## Documentation

| Topic | Document |
|---|---|
| Docker, NAS/LAN HTTPS, & kernel requirements | [docs/DOCKER.md](docs/DOCKER.md) |
| Built-in solver & optional FlareSolverr sidecar | [docs/FLARESOLVERR.md](docs/FLARESOLVERR.md) |
| Broker coverage & live verification evidence | [docs/BROKER_STATUS.md](docs/BROKER_STATUS.md) |
| Architecture & design decisions | [docs/DESIGN.md](docs/DESIGN.md) |
| Threat model & anti-bot policy | [THREAT_MODEL.md](THREAT_MODEL.md) |
| Security policy & vulnerability reporting | [SECURITY.md](SECURITY.md) |
| CIS Docker & DISA STIG hardening matrix | [docs/SECURITY_BENCHMARKS.md](docs/SECURITY_BENCHMARKS.md) |
| Encrypted household store & matching | [docs/PEOPLE_STORE.md](docs/PEOPLE_STORE.md) |
| Writing a new broker adapter | [docs/ADAPTER_GUIDE.md](docs/ADAPTER_GUIDE.md) |
| Roadmap & priorities | [docs/ROADMAP.md](docs/ROADMAP.md) |

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) for the GitHub Flow workflow, strict TDD requirements, risk-tiered Spec-Driven Development (`docs/AI_SDLC.md`), and verification gates.

## License

AGPL-3.0 — see [LICENSE](./LICENSE). Chosen specifically so improvements to privacy and removal tooling remain free and open-source rather than wrapped into closed-source SaaS products.
