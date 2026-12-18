# Abrogare — Product Vision & Master Plan

> *"Privacy as a Right."* — Free, zero-knowledge, donation-funded open-source software (`AGPL-3.0`) built to become the go-to personal data-broker removal product for everyone, not just homelab operators.
>
> **Status:** Strategic roadmap updated 2026-12-18. Describes both shipped foundations (`Specs 001–016c` — Waves 1, 2, & 3 complete) and the next planned milestone (`Spec 017`). Check [`docs/BROKER_STATUS.md`](./BROKER_STATUS.md) and [`docs/ROADMAP.md`](./ROADMAP.md) for what is shipped today vs. planned.

---

## 1. Mission & Core Commitments

1. **Free, OSI-Approved FOSS Forever (`AGPL-3.0`):**
   - No user is ever charged for Abrogare. Keeping **`AGPL-3.0`** guarantees that no commercial competitor can fork Abrogare into a closed-source paid SaaS, while preserving eligibility for non-dilutive privacy grants (**NLnet NGI0 Commons Fund**, **Open Technology Fund**, **Mozilla Technology Fund**) and mainstream Linux/desktop package ecosystems.
   - Ongoing infrastructure, domains, code signing, and CI costs are designed to be covered through voluntary community donations (**GitHub Sponsors**, **Liberapay**, **Open Collective** with optional 501(c)(3) fiscal sponsorship) and privacy-tech grants.
2. **Zero-Knowledge by Architecture (Local-First Today, Client-Side E2EE Always):**
   - Abrogare servers **never** receive plaintext household PII, broker findings, or credentials.
   - **Self-Hosted (Shipped Today):** Runs 100% locally via Docker, Linux/home servers, or CLI with scrypt + AES-256-GCM encryption at rest, HTTPS in transit, and zero telemetry.
   - **Future Hosted Model (Hybrid Zero-Knowledge — Spec 017):** Rather than traditional server-side SaaS scraping (which forces the cloud operator to decrypt PII in RAM and triggers datacenter IP bans), Abrogare pairs a **1-click Desktop / Local Companion App** (running `packages/core` locally on the user's device and residential IP) with a **free Zero-Knowledge E2EE Cloud Sync & Signed Catalog Hub**. The hosted hub stores only client-side encrypted vault blobs and pushes daily signed broker-selector, registry, and ONNX model updates — costing pennies per thousand users while remaining mathematically zero-knowledge even under compromise or subpoena.
3. **Anti-Enrichment & Observed-Only Disclosure (Non-Negotiable):**
   - Never submit a removal request to a searchable broker unless a local match clears `MATCH_CONFIDENCE_THRESHOLD` (`0.6`) and `MIN_EVIDENCE_WEIGHT` (`0.85`).
   - Send strictly broker-observed fields plus a reply alias — never hand a data broker fresher addresses, legal names, phone numbers, or emails than it already published (`Spec 011`).
4. **Zero Paid or Cloud CAPTCHA APIs:**
   - Paid CAPTCHA farms (`2Captcha`, `Anti-Captcha`, `CapSolver`, `CapMonster`, `Scrappey`) and cloud audio-transcription APIs (e.g., Meta `wit.ai`) are permanently forbidden and mechanically blocked in CI. All Cloudflare, Turnstile, and reCAPTCHA v2 solving runs locally in-process (`patchright` + `onnxruntime-node`) or through an optional self-hosted FOSS sidecar.

---

## 2. Clean-Room Universal Broker & Privacy Coverage Strategy

To make Abrogare genuinely comprehensive while preserving pure `AGPL-3.0` licensing across the entire repository:

- **Zero `CC BY-NC-SA` Copy-Paste:** Community lists such as Yael Grauer's **Big Ass Data Broker Opt-Out List (BADBOOL)** and **`dontcarryanumbrella/optout-tracker`** are licensed `CC BY-NC-SA 4.0` (legally incompatible with `AGPL-3.0`). Abrogare **never** copies prose or data tables from those repositories. Instead, we maintain Abrogare's own **clean-room, live-verified catalog and adapters** under `AGPL-3.0`, independently verifying domains, URLs, selectors, compliance contacts, and corporate trees, and crediting community researchers prominently in [`ACKNOWLEDGMENTS.md`](../ACKNOWLEDGMENTS.md).
- **Multi-State Statutory Data Broker Registry Fusion (Public Domain Government Data — *shipped, Spec `013`*):**
  - **California (CalPrivacy / CPPA):** `625` registered brokers — *shipped (`Spec 005`)*.
  - **Oregon (DFR — ORS 646A.593):** `399` active licensed brokers (`DATA-00XXX`) fused from the daily public tab-delimited export.
  - **Texas (SOS — Bus. & Com. Code Ch. 510):** `433` filings fused with role-filtered compliance emails, consumer-rights links, known-child flags, and prior-year security breach counts.
  - **Vermont (SOS — 9 V.S.A. § 2446 & Act 138):** Parser and `vt-*` fusion hook ready for Vermont's statutory downloadable deletion-URL spreadsheet taking effect **January 1, 2027**.
  - Deduplicating CA + OR + TX (+ VT) yields **`749` official registered Tier B brokers** (`765` total built-in with `16` Tier A adapters), with `454` multi-state entries, `574` verified public role compliance emails, deterministic priority tiers, and `20` verified parent-company cascade families.
- **Full People-Search Coverage & Parent-Company Cascades:**
  - Expand Tier A live-verified search + removal adapters from `16` to **`45+` active people-search sites** using a declarative, fixture-tested adapter kit so dozens of sites stay maintainable.
  - Encode **parent-company cascade trees** (Intelius / PeopleConnect 19-brand suppression, BeenVerified / PeopleLooker / PeopleSmart, Whitepages / 411, Spokeo / FreePeopleDirectory, SmartBackgroundChecks / PeopleFinders) so suppressing a parent tracks every subsidiary automatically.
  - Tag **dark patterns and jurisdiction gates** cleanly (`id_required`, `phone_required`, `paywalled`, `state_law_only` — including brokers that restrict address removals to residents of states with comprehensive privacy laws).
- **Complete Privacy Shield (Non-Broker Guided Modules):**
  - Search-engine de-indexing (Google *Results About You* and Bing removal).
  - Biometric / face-search opt-outs (`PimEyes`, `FaceCheck.id`, with explicit ID-redaction safety instructions).
  - Five-bureau credit freezes (`Equifax`, `Experian`, `TransUnion`, `Innovis`, `ChexSystems`, plus minor / incapacitated-adult freeze letter generator).
  - Direct mail, telemarketing, prescreened credit, and ad opt-outs (`OptOutPrescreen`, `Do Not Call`, `DMAchoice`, `CatalogChoice`, `Valpak`, `DAA AboutAds`).
  - Special-circumstance resources (Healthcare NPI `OpenNPI` / `Doximity` and state Address Confidentiality Programs).

---

## 3. Ordered Master Roadmap (`Specs 012–017`)

Each milestone unlocks the next cleanly without rework:

| Spec | Title | Core Unlock |
| --- | --- | --- |
| **Spec 012** *(✅ Shipped, PR `#101`)* | **Built-In Local ONNX reCAPTCHA v2 Solver + Optional FOSS Sidecar** | Unblocks both `search()` and `optOut()` on reCAPTCHA v2 sites locally via `onnxruntime-node` + SHA-256-pinned AGPL-3.0 14-class tile classifier (`VeyraAgent/recaptcha_cls_s.onnx`, `19.5 MB`, `4/5` live solves in 7.5–38.5s) + optional internal Compose sidecar (`ABROGARE_RECAPTCHA_SOLVER_URL`). Zero paid or cloud APIs. |
| **Spec 013** *(✅ Shipped, PR `#103`)* | **Multi-State Statutory Registry Fusion & Clean-Room Master Catalog** | Deduplicated CA + OR + TX (+ VT 2027 hook) statutory catalog (`749` official Tier B brokers / `796` total built-in with Spec 014), deterministic priority tiers, TX breach & child-data flags, and `20` verified parent-company cascade families. |
| **Spec 014** *(✅ Shipped, PR `#104`)* | **Declarative Tier A Adapter Engine & 47-Broker Expansion** | Zod-validated declarative adapter engine (`packages/core/src/brokers/declarative-adapter.ts`, `card` / `jsonld_person` / `narrative` parsers, Playwright + built-in Patchright solver + honest fail-closed blocked transport) expanding Tier A from **16 → 47 active US people-search adapters** (**22 live-searchable** of 31 active public people-search sites, **41 verified compliance emails**), all independently live-probed `2026-12-17`. |
| **Spec 015** *(✅ Shipped, PR `#105`)* | **Full-Loop Verification, Proof Artifacts, Cascade Suppression, & Escalation (Wave 2)** | Automated re-scan verification (`verified_gone` / `reappeared` / `still_listed`) overriding self-reported `done_claimed` in the Action Queue, domain-bound SSRF-hardened IMAPS confirmation-link verifier, AES-256-GCM + AAD encrypted before/after proof bundles, parent-company cascade auto-suppression (`POST /api/people/:id/brokers/:brokerId/cascade`), standalone printable HTML/PDF regulator complaint packets (`?format=html`, state AG / CA CPPA + FTC guidance), and strictly zero-PII household progress digests (`GET /api/digest` + Tier 1 MCP `abrogare_get_progress_digest`). |
| **Spec 016** *(✅ Shipped, PR `#106`)* | **Intuitive Consumer UX, Encrypted Vault Backup/Restore, Zero-PII Calendar Check-Ins, & Direct Defenses** | State-first Guided Onboarding Plan (`GET /api/onboarding/plan` auto-detecting CA DROP + statutory setup), portable OWASP scrypt + AES-256-GCM encrypted backup/restore with `dryRun` preview (`POST /api/backup/export`, `POST /api/backup/restore`), RFC 5545 strictly zero-PII repeating `.ics` check-in calendar (`GET /api/calendar/checkins.ics`), and official HTTPS-only Direct Defenses ledger (Equifax, Experian, TransUnion, Innovis, ChexSystems, OptOutPrescreen, FTC Do Not Call, LexisNexis, CA DROP, FTC IdentityTheft.gov). |
| **Spec 016b** *(✅ Shipped, PR `#110`)* | **Consumer Web UI Parity & Playwright Chromium E2E Harness** | Full browser UI parity for every Spec 015/016 workflow (Overview Guided Setup & Protection Plan, Zero-PII Proof Digest & `.ics` download, interactive Direct Defenses view with persisted toggles, Encrypted Vault Backup & two-step Dry-Run Restore, Printable HTML Regulator Complaint & Cascade Siblings modal actions), zero-`innerHTML` DOM construction (`apps/web/public/consumer-ux.js`), stale KPI cleanup, and deterministic real-Chromium HTTPS E2E test harness (`apps/web/src/ui-e2e.test.ts`). |
| **Spec 016c** *(✅ Shipped, PR `#115`)* | **Waves 2 & 3 End-to-End Completion & Deterministic Mock-Broker E2E** | Closes the final four Wave 2 & 3 end-to-end gaps: (1) domain-verified IMAPS confirmation-link extraction, 1-click Web UI execution (`POST /api/people/:id/brokers/:brokerId/confirm-link/execute`), and fail-closed opt-in `confirmLinksAutomatically` setting; (2) encrypted AES-256-GCM + AAD Playwright before/after/reappearance screenshot proof store (`EncryptedProofStore`), authenticated proof routes with `Content-Security-Policy: default-src 'none'`, and inline Web UI Proof Viewer; (3) complete 22-module Direct Defenses catalog (Google Results About You, Street View home blur, Bing removal, PimEyes/FaceCheck with ID-redaction cautions, CatalogChoice/Valpak/DMAchoice with honest `$6/10yr` fee badge, DAA WebChoices, Healthcare NPI, State ACP, and vault-local `15 U.S.C. § 1681c-1(j)` Protected Consumer minor/adult credit freeze letter generator); and (4) deterministic local mock-broker full-loop E2E test in CI (`apps/web/src/wave2-3-e2e.test.ts`). |
| **Spec 017** *(✅ Shipped, PR `#120`)* | **Free Zero-Knowledge E2EE Sync (BYO Storage) & Ed25519 Signed Catalog Manifest** | Pure-Node AES-256-GCM + OWASP scrypt + HKDF-SHA256 zero-knowledge sync with AAD-authenticated revision headers, deterministic offline conflict merge, pluggable BYO Folder / WebDAV / pure-TS S3 SigV4 transports, authenticated `/api/sync/*` routes + Web UI controls, and offline Ed25519 anti-rollback catalog manifest verifier (`$0` forever, zero Abrogare server). |
| **Spec 018** *(✅ Shipped, PR `#119`)* | **Zero-Backend `abrogare.org` Public Static Website** | Zero-dependency static site generator (`scripts/build-site.mjs`, GitHub Pages workflow) publishing live `@abrogare/core`-derived 796-broker directory, 22 Direct Defenses ledger, and architecture docs with zero trackers/CDNs/cookies. |
| **Spec 019** *(✅ Shipped, PR `#126`)* | **Native Tauri 2 Desktop Installer Packaging & 3-OS CI Matrix** | Thin Rust Tauri 2 desktop wrapper (`apps/desktop/src-tauri/`) supervising an ephemeral loopback `127.0.0.1:0` Node host (`apps/web/src/desktop-host.ts`) with Windows Job Object / Unix process-group containment, strict loopback CSP + `tauri-plugin-opener` external HTTPS handoff, `ABROGARE_DATA_DIR` vault persistence, pure-Node icon/resource staging, and SHA-pinned Ubuntu/Windows/macOS build matrix. |
