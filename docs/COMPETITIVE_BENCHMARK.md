# Competitive Feature Benchmark (Verified December 2026)

> **Purpose:** Ground Abrogare feature prioritization in verified, live market data rather than assumptions. Re-verify pricing, broker counts, and acquisitions before citing externally.
> **Last verified:** 2026-12-18 (Waves 1, 2, & 3 shipped through Spec `016c`)

---

## 1. Market Context (Late 2026)

Four structural shifts in 2026 shape where Abrogare competes:

1. **Commercial consolidation:** Surfshark acquired a majority stake in **Optery** (September 2026, putting Optery and Incogni under one parent), Consumer Reports transferred **Permission Slip** to **DeleteMe** (May–July 2026), and **Mozilla Monitor Plus** shut down its broker-removal service.
2. **State bulk-deletion & multi-state public registries matured:** California's **DROP** (Delete Request and Opt-out Platform) opened January 2026, and 600+ registered California data brokers began mandatory processing on **August 1, 2026** (every 45 days; tightening to **30 days on January 1, 2027** under AB 883). Meanwhile, **Oregon DFR** publishes a daily login-free export of ~395–400 licensed brokers, **Texas SOS** publishes ~452 filings (with ~96% populated consumer-rights links plus child-data and breach disclosures), and **Vermont SOS** is mandated to publish a downloadable deletion-URL spreadsheet starting **January 1, 2027**.
3. **Active self-hosted & client-side OSS peer cohort emerged:** Open-source removal tools (`Delistd`, `Fletcher Fortis`, `Doaky/optout`, `Scrubbr`, and `dontcarryanumbrella/optout-tracker`) plus community lists like **BADBOOL** (`yaelwrites/Big-Ass-Data-Broker-Opt-Out-List`) demonstrate clear user expectations: broad multi-state & people-search coverage, state-first onboarding, unified "Needs You" queues, parent-company cascade tracking, and client-side encrypted backup.
4. **AI / MCP integration arrived:** **Optery** launched its enterprise MCP server on December 8, 2026, and **Delistd** ships an experimental Codex `stdio` MCP. Abrogare already leads with a structurally PII-free Tier 1 MCP boundary (Spec 004).

---

## 2. Evaluated Cohort (`n = 15` Active Solutions)

- **Commercial Specialists (7):** Optery ($0 Free Basic; $39–$249/yr, 375–635+ sites), Incogni ($95.88–$179.88/yr, 420+ brokers, Deloitte ISAE 3000), DeleteMe ($129/yr+, 91 Std / 969 total; owns Permission Slip), Kanary ($250–$500/yr), Privacy Bee (~$96–$804/yr, 577–1,400+ sites), OneRep ($100–$191/yr, 318–877 sites), EasyOptOuts ($19.99/yr, 200+ sites).
- **Commercial Local / Bundled (3):** DuckDuckGo Personal Information Removal (on-device local engine; proxies confirmation emails for 72h), Aura ($144/yr+, 425–525+ sites + ID/credit/VPN), Cloaked ($120/yr, 1,000+ sites + alias/masking).
- **Open-Source / Self-Hosted (5):** Delistd (`drumandbytes/delistd`, formerly `eraser`, Go/Docker, MIT, 1,346 email/form brokers), Fletcher Fortis (`deanayoung3-droid/fletcher-fortis`, Python/Docker, MIT, 430+ Chromium-scanned sites, screenshots, e-sign PoA, "Needs you" queue), Doaky/optout (`Doaky/optout`, Python/uv, AGPL-3.0, ~600+ CA registry brokers, 7-step plan, AG complaint drafts), Scrubbr (`jamessk22/Scrubbr`, Python/SQLite, MIT, 130 US brokers, Playwright + IMAP), DrCaiola/optout (static localStorage tracker + state letters).

---

## 3. Feature Prevalence Rack-and-Stack (`n = 15`)

| Rank | Feature | Category | Comm. | OSS | Total | Abrogare Status (at Spec `016c`) | Priority |
|---:|---|---|---:|---:|---:|---|---|
| 1 | Per-broker status & lifecycle dashboard | Core Workflow | 10/10 | 5/5 | **15/15 (100%)** | Shipped (Privacy Command Dashboard + per-person views) | **Wave 1 (Spec 009 ✅)** |
| 2 | Broad broker catalog (100–1,300+ sites, public + registry) | Coverage | 10/10 | 5/5 | **15/15 (100%)** | Shipped (47 Tier A + 749 multi-state CA/OR/TX/VT Tier B + custom brokers) | **Wave 1 (Specs 005/013/014 ✅)** |
| 3 | Automated recurring re-scans & re-submissions | Automation | 10/10 | 4/5 | **14/15 (93%)** | Shipped (unattended search-only in-app scheduler across UI auto-lock + IMAPS reply sync + removal verification; opt-outs stay human-reviewed) | **Wave 1 (Specs 006/009/016c ✅)** |
| 4 | Automated submission (email and/or web form) | Automation | 10/10 | 4/5 | **14/15 (93%)** | Shipped & verified via deterministic local mock-broker full-loop E2E (SMTP/IMAPS + Playwright); live real-person submission tracked opportunistically in `#8` | **Wave 1/2 (Spec 016c ✅)** |
| 5 | Inbound reply triage + confirmation-link handling | Automation | 10/10 | 4/5 | **14/15 (93%)** | Shipped (IMAPS triage + domain-verified confirmation-link extraction + 1-click UI execution + fail-closed opt-in `confirmLinksAutomatically`) | **Wave 2 (Specs 015/016c ✅)** |
| 6 | Multi-identifier profiles (maiden/former names & aliases, past addresses, phones, emails) | Core Workflow | 10/10 | 4/5 | **14/15 (93%)** | Shipped (`formerNames` bounded search + AKA scoring + USPS Pub 28 / Census validation) | **Wave 1 (Spec 008 ✅)** |
| 7 | Guided first-run onboarding wizard & non-tech install | Onboarding / UX | 10/10 | 3/5 | **13/15 (87%)** | Guided state-first Onboarding Plan shipped (`Spec 016/016b ✅`); 1-click non-Docker desktop installer next (`Spec 017`) | **Wave 3 ✅ / Spec 017** |
| 8 | Periodic progress digests / notifications / summary reports | Reporting & Trust | 10/10 | 2/5 | **12/15 (80%)** | Shipped (zero-PII Markdown/JSON progress digest UI + Tier 1 MCP + RFC 5545 `.ics` check-ins) | **Wave 2/3 (Specs 015/016/016b ✅)** |
| 9 | Live people-search exposure scanning & match scoring | Discovery | 9/10 | 2/5 | **11/15 (73%)** | Shipped (21/47 Tier A live-searchable; best-in-class scoring & "Not me") | **Spec 014 ✅** |
| 10 | Multi-person / household / family support | Core Workflow | 8/10 | 2/5 | **10/15 (67%)** | Shipped (incl. `minor_child` / `authorized_adult` & `15 U.S.C. § 1681c-1(j)` freeze letters) | Keep |
| 11 | Re-scan verification of removal (`verified_gone` vs. `reappeared`) | Reporting & Trust | 8/10 | 2/5 | **10/15 (67%)** | Shipped (manual & unattended scheduled re-scans promote `verified_gone` / flag `reappeared` & `still_listed`) | **Wave 2 (Specs 015/016c ✅)** |
| 12 | Jurisdiction-aware legal deletion letters & deadlines | Legal & Escalation | 5/10 | 5/5 | **10/15 (67%)** | Shipped (27 jurisdictions — 19 US state statutes currently in force + LA & OK effective Jan 1, 2027 — + first-class CPPA/CCPA/CPRA/Delete Act + DROP tracker) | **Wave 1 (Spec 007 ✅)** |
| 13 | Custom / ad-hoc broker additions & live list updates | Coverage | 7/10 | 3/5 | **10/15 (67%)** | Shipped (custom brokers + multi-state registry fusion) | **Wave 1 (Specs 005/013 ✅)** |
| 14 | Unified "Needs You" human-action queue | Onboarding / UX | 4/10 | 4/5 | **8/15 (53% / 80% OSS)** | Shipped (Privacy Command Dashboard + filterable Needs You action queue with direct deep links) | **Wave 1 (Spec 009 ✅)** |
| 15 | Authorized-agent e-signature / PoA flow | Legal & Escalation | 7/10 | 1/5 | **8/15 (53%)** | Partial (`authorizationRole` + `11 CCR §§ 7063/7621` letter generator + Protected Consumer freeze letter) | Later |
| 16 | Local-first zero-custody PII & encryption at rest | Privacy & Security | 1/10 | 5/5 | **6/15 (40%)** | Shipped (scrypt+AES-256-GCM vault & proofs, BWS, HTTPS, CIS) | Core Moat |
| 17 | Parent-company / network cascade suppression | Coverage | 4/10 | 2/5 | **6/15 (40%)** | Shipped (20 verified families + 1-click UI cascade sibling tracking) | **Wave 2 (Specs 013/015/016b ✅)** |
| 18 | Regulatory escalation & downloadable evidence packet | Legal & Escalation | 2/10 | 4/5 | **6/15 (40% / 80% OSS)** | Shipped (default-redacted Markdown/JSON/printable HTML complaint packets + CPPA statutory clocks) | **Wave 1/2 (Specs 007/015/016b ✅)** |
| 19 | Breach / dark-web monitoring or account-deletion links | Adjacent Extras | 5/10 | 1/5 | **6/15 (40%)** | Out-of-Scope | Skip |
| 20 | Before-and-after screenshot proof | Reporting & Trust | 3/10 | 2/5 | **5/15 (33%)** | Shipped (`EncryptedProofStore` AES-256-GCM + AAD PNG capture on match/verified_gone/reappeared + Web UI Proof Viewer) | **Wave 2 (Specs 015/016c ✅)** |
| 21 | Search-engine de-indexing, Maps blur, biometrics, & Privacy Shield | Adjacent Extras | 5/10 | 0/5 | **5/15 (33%)** | Shipped (22 official HTTPS Privacy Shield modules: Google/Bing/Street View, PimEyes/FaceCheck with ID-redaction cautions, 5 credit freezes, DMAchoice/CatalogChoice/Valpak/DAA, Healthcare NPI, State ACP, minor freeze letters) | **Wave 3 (Specs 016/016b/016c ✅)** |
| 22 | Per-broker email aliasing / spam-source attribution | Privacy & Security | 3/10 | 2/5 | **5/15 (33%)** | Shipped (`aliases.ts`) | Keep |
| 23 | Broker hygiene: "Asks too much" skip-list, 1-click exclude, site health | Coverage | 2/10 | 3/5 | **5/15 (33%)** | Shipped (per-household exclude/restore + "Asks too much" & regulated filters) | **Wave 1 (Spec 005 ✅)** |
| 24 | Credit monitoring, ID insurance, VPN/AV, card/phone masking, AI scrubbing | Adjacent Extras | 4/10 | 0/5 | **4/15 (27%)** | Out-of-Scope | Skip |
| 25 | Encrypted backup / export & restore in UI | Privacy & Security | n/a | 2/5 | **2/5 (40% OSS)** | Shipped (OWASP scrypt + AES-256-GCM backup export + mandatory dry-run restore preview in Web UI) | **Wave 3 (Specs 016/016b ✅)** |
| 26 | MCP / AI-assistant integration | Ecosystem | 1/10 | 1/5 | **2/15 (13%)** | Shipped (only PII-free Tier 1 MCP) | Core Moat |

---

## 4. Prioritized Parity Waves (Synced with [`docs/VISION.md`](./VISION.md))

- **Shipped Foundation (`Specs 001–012`):**
  1. **Spec 005 — Two-Tier Broker Catalog (✅ shipped, PR `#92`):** Tier A live-search adapters + Tier B 625-broker official California Data Broker Registry JSON catalog + user custom brokers + household exclusion / "Asks too much" & regulated-exemption skip-list + CPPA CSV refresh.
  2. **Spec 006 — Built-in In-App Scheduler (✅ shipped, PR `#93`):** Zero-dependency in-app recurring search-only re-scans + read-only IMAPS reply sync, vault-persisted settings, Settings UI + sidebar badge, fail-closed vault-lock abort, and MCP dashboard summary visibility.
  3. **Spec 007 — First-Class CPPA, CCPA/CPRA, & California Delete Act Compliance (✅ shipped, PR `#94`):** Multi-clock statutory deadlines, CA DROP encrypted tracker + AB 883 cycle countdown, § 1798.121 Sensitive PI opt-in gated on CA residency, `11 CCR §§ 7063/7621` authorized-agent letter, and default-redacted regulator evidence packets.
  4. **Spec 008 — Maiden / Former Names & Name Aliases (✅ shipped, PR `#95`):** Encrypted `formerNames` array, bounded minimal secondary searches, broker `extra.aliases` corroboration without score inflation, and zero-leak email letter minimization.
  5. **Spec 009 — Privacy Command Dashboard, Unified "Needs You" Inbox, & Unattended Scheduler (✅ shipped, PR `#96`):** Household-wide executive dashboard, filterable cross-household "Needs You" action queue with one-click deep links, per-member health cards, and unattended search-only scheduling across UI inactivity auto-lock.
  6. **Spec 010 — Rebrand to Abrogare ("Privacy as a Right.") (✅ shipped, PR `#97`):** Full `ABROGARE_*` env/CLI/MCP/Docker/TLS identity with backward-compatible `OPTOUTOS_*` fallback.
  7. **Spec 011 — Anti-Enrichment & Observed-Only Disclosure Gate (✅ shipped, PR `#98`):** Structural enforcement that Tier A removal forms and emails transmit strictly broker-observed fields plus a reply alias.
  8. **Spec 012 — Built-In Local ONNX reCAPTCHA v2 Solver & Optional FOSS Sidecar (✅ shipped, Issue `#12`):** Zero-API CPU ONNX tile classifier (`onnxruntime-node` + SHA-256-pinned 14-class `recaptcha_cls_s.onnx` pre-baked in Docker) plus optional self-hosted FOSS sidecar (`ABROGARE_RECAPTCHA_SOLVER_URL`) with DNS-rebinding SSRF guards, paid-CAPTCHA bans, lockout fail-closed, and live `4/5` Google demo verification.
- **Shipped Waves 2 & 3 (`Specs 013–016c` — see [`docs/VISION.md`](./VISION.md)):**
  - **Spec 013 (✅ Shipped, PR `#103`):** Multi-State Statutory Registry Fusion (CA + OR DFR + TX SOS + VT 2027 hook → `749` official Tier B brokers) + `20` verified parent-company cascade families.
  - **Spec 014 (✅ Shipped, PR `#104`):** Declarative Tier A Adapter Expansion (`16` → `47` active live-verified people-search brokers; `21` live-searchable, `41` verified compliance emails).
  - **Spec 015 (✅ Shipped, PR `#105`):** Re-scan verification (`verified_gone` / `reappeared`), confirmation-link primitives, AES-256-GCM + AAD proof format, parent-company cascade suppression, zero-PII digests, and printable HTML regulator complaint packets.
  - **Spec 016 & 016b (✅ Shipped, PRs `#106` & `#110`):** State-first Guided Onboarding Plan, Encrypted Backup/Restore with Dry-Run Preview, RFC 5545 zero-PII `.ics` calendar, interactive Privacy Shield UI, and real Playwright Chromium HTTPS E2E.
  - **Spec 016c (✅ Shipped):** End-to-end IMAPS confirmation-link extraction + 1-click UI execution + fail-closed opt-in auto-confirm, `EncryptedProofStore` automated before/after/reappearance PNG capture + authenticated Web UI Proof Viewer, complete 22-module Wave 3 Privacy Shield catalog + `15 U.S.C. § 1681c-1(j)` Protected Consumer minor freeze letter generator, and deterministic local mock-broker full-loop E2E in CI.
- **Next Milestone:**
  - **Spec 017 (Mass-Market Zero-Knowledge Distribution):** 1-click Desktop Companion app (no Docker required) + free Zero-Knowledge E2EE Cloud Sync & Signed Daily Catalog/Adapter Update Hub (`AGPL-3.0`, donation/grant-funded).
- **Explicitly Out-of-Scope:** Paid SaaS paywalls, credit monitoring, identity-theft insurance, VPN/antivirus, dark-web breach feeds, paid CAPTCHA-solver farms, cloud audio-transcription APIs, and social-media/AI-chatbot scrubbing.
