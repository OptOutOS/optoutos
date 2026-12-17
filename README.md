# Abrogare

**Privacy as a Right.**

Free, open-source (AGPL-3.0), local-first personal data-broker removal platform. *(Formerly **OptOutOS** — existing `OPTOUTOS_*` environment variables and `~/.optoutos` encrypted vaults remain supported automatically.)*

### Why the name "Abrogare"?

***Abrogare*** *(Latin: to formally repeal, annul, or revoke by right or law — the root of the English word "abrogate").*

We chose **Abrogare** as a statement of principle: **privacy should be a right, not a favor you ask brokers for or a subscription you rent from a third party.** In practice, outside a few jurisdictions (such as California), most US data brokers face little legal recourse if they relist you later — removals are often temporary until laws change, which is why Abrogare includes scheduled re-checks. The goal is to keep pulling your listings down on your own machine without handing brokers or removal vendors more of your personal data in the process.

---

## Why Abrogare is different — avoiding accidental broker data enrichment

Most commercial data-removal services collect a complete, user-verified profile (addresses, phone numbers, emails, relatives, and aliases) and send broad removal requests across their broker list. Even when done in good faith, mass-sending full, truthful profiles creates an unintended side effect: brokers receive **fresh, user-verified data** — including for people they did not previously list, or for records that were stale or inaccurate. A broker may unlist the profile for a while, only for it to reappear later with **more accurate data** as a byproduct of the removal request itself.

**Abrogare takes a different approach:**

1. **We never send your info to a data broker that does not have you listed.** Every searchable broker is queried first with minimal fields. If no on-device match clears the confidence and evidence gates (`MATCH_CONFIDENCE_THRESHOLD = 0.6`, `MIN_EVIDENCE_WEIGHT = 0.85`), Abrogare fails closed and submits **nothing**. *(For non-public registry or custom brokers with no search interface, Abrogare never sends anything automatically — each request requires explicit user review and transmits strictly minimized name, city/state, and reply-alias fields.)*
2. **We never send more data than the broker already has.** Searches use minimal `searchFields` only, and removal requests disclose strictly what is required to identify and delete the matched listing — never your full address history, extra phone numbers, relatives, or unused aliases.
3. **We never correct a broker's inaccurate or incomplete data.** If a broker holds an outdated address, misspelled name, or partial profile, Abrogare does not supply fresh, verified details that could inadvertently fix or enrich their record as a byproduct of opting out.
4. **Zero central PII server.** Your household's personal data stays in your own local encrypted vault (`AES-256-GCM` + `scrypt`) — never uploaded to a removal vendor's servers.

| Practice | Typical commercial removal services | Abrogare |
|---|---|---|
| **Brokers that don't list you** | Often included in broad removal sweeps | **Never contacted** unless an on-device match clears the gate (or you explicitly opt in for a non-public broker) |
| **Data sent per request** | Often a broad, user-verified profile (addresses, phones, emails, aliases) | **Strictly minimal** — never more than the broker already has or requires to delete the matched record |
| **Side-effect enrichment of stale or wrong records** | Can happen as a byproduct of sending full, truthful removal requests | **Avoided by design** — never sends extra or corrected personal details |
| **Where your household PII lives** | Vendor's central servers (recurring subscription) | **Your own local encrypted vault** (FOSS, local-first, AGPL-3.0) |

---

## Key principles

1. **Zero central PII server.** Your household store is encrypted locally in your vault with AES-256-GCM + `scrypt` (`N=32768`, 32 MiB/derivation).
2. **Search-first, anti-enrichment privacy minimization.** Minimal `searchFields` only, local scoring against your household profile, strict fail-closed confidence (`0.6`) and evidence (`0.85`) gates, and zero disclosure of unused former names or extra household details.
3. **Built-in out-of-the-box challenge handling — zero paid CAPTCHA APIs.** An on-demand, locally run `patchright` browser solver (headed Chromium under ephemeral `Xvfb` with strict SSRF validation and zero access to household vault data) handles Cloudflare JS and Turnstile challenges out of the box on Linux kernels `>= 3.17`, macOS, and Windows. Older NAS kernels (`< 3.17`, such as Synology DS916+) are auto-detected and can use the optional internal FlareSolverr sidecar. Paid third-party CAPTCHA APIs (2Captcha, CapSolver, etc.) are permanently banned.
4. **Hardened by default.** The Web UI defaults to HTTPS (`ABROGARE_TLS=auto` with persisted ECDSA P-256 self-signed cert), loopback binding (`127.0.0.1:4173`), `HttpOnly; SameSite=Strict; Secure` session cookies, 15-minute sliding inactivity auto-lock, strict CSP/Origin guards, and CIS-hardened Docker containers (`USER pwuser`, `cap_drop: [ALL]`, `read_only: true`, `no-new-privileges:true`).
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

- **LAN / NAS deployment (Synology, Unraid, TrueNAS, Linux):** See [docs/DOCKER.md](docs/DOCKER.md) for `ABROGARE_PUBLISH_HOST`, `ABROGARE_ALLOWED_ORIGIN`, persistent `/data` volumes, and Linux kernel `< 3.17` FlareSolverr sidecar fallback.
- **Optional external secrets backends:** Documented in [docs/PEOPLE_STORE.md](docs/PEOPLE_STORE.md) and [docs/DOCKER.md](docs/DOCKER.md) (not required — local passphrase-encrypted vault works out of the box).

### Local Node.js development (Node >= 22.12)

```bash
npm ci
npm run verify   # build, 69-rule Rslint, strict TS7 typecheck, Vitest suite, frontend syntax check
npm run web      # start the Web UI on https://127.0.0.1:4173
```

---

## Architecture

```text
packages/core   — two-tier broker catalog (16 live-search Tier A adapters + 625 official
                  CalPrivacy Data Broker Registry Tier B entries + encrypted custom brokers
                  and exclusions), privacy-minimization removal engine, confidence matcher,
                  built-in patchright + external solver abstractions, encrypted multi-person
                  household vault (AES-256-GCM), automated TLS SMTP / IMAPS legal-
                  deletion email engine, Tier 1 PII-free MCP server, scheduling engine, and
                  PII-free JSONL audit logger
apps/web        — Hono 5 local/LAN HTTPS Web UI (vault unlock, Privacy Command Dashboard
                  with household removal pipeline & unified "Needs You" action queue,
                  household & relationship CRUD, per-person broker view, searchable Two-Tier
                  Broker Directory with CA DROP guidance, custom brokers & exclusions,
                  unattended search-only background scheduler across UI idle auto-lock,
                  Review & Request Transparency modal, "Not me" cross-broker doppelgänger
                  suppression, automated SMTP/IMAPS email deletion, opt-in HTTPS MCP route,
                  and audit log export)
```

---

## Current status (honest)

- **Two-tier broker catalog (641 built-in brokers + unlimited custom brokers):** **16 Tier A US people-search adapters** (**10 live-searchable out of the box**: `advancedbackgroundchecks`, `beenverified`, `instantcheckmate`, `intelius`, `peoplefinders`, `searchpeoplefree`, `spokeo`, `thatsthem`, `truthfinder`, `usphonebook`; **13 with verified compliance emails**), plus **625 Tier B entries** from the official California Privacy Protection Agency (CalPrivacy / CPPA) Data Broker Registry (522 with verified public role-based compliance emails, 103 privacy-portal-only with individual employee addresses excluded from git, sensitive-data/GenAI/law-enforcement disclosure flags, statutory exemption tags, 2024 compliance metrics, Tier A cross-links, and one-click household exclusions).
- **Automated SMTP + IMAPS email deletion** works across Tier A (≥ 60% match-gated), Tier B, and encrypted Custom Brokers (requiring explicit non-public broker acknowledgement and sending strictly minimized identity fields — name, city/state, and reply email only), with per-broker alias generation, daily send caps, reply classification, follow-up/final-notice state machine, and vault-only masked credentials.
- **First-class CalPrivacy / CPPA & California Delete Act compliance:** California deletion letters cite CCPA/CPRA & Delete Act (SB 362 / AB 883; `11 CCR §§ 7021, 7026, 7027, 7612-7621`), automatically invoke `Cal. Civ. Code § 1798.121` Sensitive PI limits for flagged CPPA Registry brokers without expanding disclosed PII, track multi-milestone statutory clocks (10bd receipt ack, 15bd opt-out, 45d/90d deletion, AB 883 30-day DROP cycle), provide encrypted per-person California DROP & `11 CCR §§ 7063/7621` Authorized Agent permission tracking, and export default-redacted regulator complaint evidence packets. See [docs/PRIVACY_COMPLIANCE.md](docs/PRIVACY_COMPLIANCE.md).
- **Maiden / former names & name aliases:** Members can store encrypted `formerNames` (maiden surnames or full previous legal names); name-based adapters run bounded minimal secondary searches under `BrokerThrottler`, local scoring checks both `observedName` and broker-displayed "Also Known As" (`extra.aliases`) without score inflation, and deletion letters never disclose unused former names.
- **Built-in in-app recurring scheduler (opt-in):** Configure recurring search-only re-scans (every 1h to weekly, customizable 7–365 day broker cadence) and read-only IMAPS reply polling directly in **Settings**, with a live sidebar status badge, one-click **Run Due Checks Now**, hardcoded `dryRun: true` safety (never auto-submits opt-outs or sends emails), optional unattended scanning across UI idle auto-lock (`keepRunningWhenLocked`, default on), and immediate abort + full server RAM wipe on manual **Lock**. See [docs/SCHEDULING.md](docs/SCHEDULING.md).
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
| CalPrivacy / CPPA & Delete Act compliance matrix | [docs/PRIVACY_COMPLIANCE.md](docs/PRIVACY_COMPLIANCE.md) |
| Encrypted household store & matching | [docs/PEOPLE_STORE.md](docs/PEOPLE_STORE.md) |
| Writing a new broker adapter | [docs/ADAPTER_GUIDE.md](docs/ADAPTER_GUIDE.md) |
| Roadmap & priorities | [docs/ROADMAP.md](docs/ROADMAP.md) |
| Competitive feature benchmark | [docs/COMPETITIVE_BENCHMARK.md](docs/COMPETITIVE_BENCHMARK.md) |
| Tier 1 PII-free MCP server | [docs/MCP.md](docs/MCP.md) |

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) for the GitHub Flow workflow, strict TDD requirements, risk-tiered Spec-Driven Development (`docs/AI_SDLC.md`), and verification gates.

## License

AGPL-3.0 — see [LICENSE](./LICENSE). Chosen specifically so improvements to privacy and removal tooling remain free and open-source rather than wrapped into closed-source SaaS products.
