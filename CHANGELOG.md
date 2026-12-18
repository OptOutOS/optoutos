# Changelog

## [0.0.2](https://github.com/abrogare/abrogare/compare/v0.0.1...v0.0.2) (2026-12-18)


### Features

* add CI leak-check guardrail and match-gated email deletion workflow ([#9](https://github.com/abrogare/abrogare/issues/9)) ([043cd93](https://github.com/abrogare/abrogare/commit/043cd932d7d103ae48f537ca30a2a1e783825b1f))
* add Docker / Rancher Desktop container packaging and opt-in host/origin config ([5c9e9a5](https://github.com/abrogare/abrogare/commit/5c9e9a5647d82c5ea59442f33c9de8e3f6bd2c3c))
* **address:** add offline USPS Pub 28 standardization and opt-in US Census Geocoder verification ([#56](https://github.com/abrogare/abrogare/issues/56)) ([082cdd2](https://github.com/abrogare/abrogare/commit/082cdd27b91ef4c2e08a96e7b7d742ce3a455480))
* **brokers:** BeenVerified & That'sThem live search, ClustrMaps stub, and recon fixes ([#60](https://github.com/abrogare/abrogare/issues/60)) ([c89ab3b](https://github.com/abrogare/abrogare/commit/c89ab3beec102992addce68dc42260bd73030274))
* **brokers:** declarative Tier A adapter engine & 47-broker expansion (Spec 014) ([#104](https://github.com/abrogare/abrogare/issues/104)) ([eec52a5](https://github.com/abrogare/abrogare/commit/eec52a55c5ff9fdf822be30880ee111326cb2896))
* **brokers:** expand live search coverage with 4 new US broker adapters (Spec 002) ([#71](https://github.com/abrogare/abrogare/issues/71)) ([ad689bf](https://github.com/abrogare/abrogare/commit/ad689bf7e942efb889115d2153f3ea3d5b1820e0))
* **brokers:** Turnstile callback support and solver-backed search for InfoTracer & BeenVerified ([#64](https://github.com/abrogare/abrogare/issues/64)) ([f6c751a](https://github.com/abrogare/abrogare/commit/f6c751a3cc4838e7fa79296708870da9a7eb494d))
* built-in in-app scheduler for search-only re-scans and IMAPS reply sync (Spec 006) ([#93](https://github.com/abrogare/abrogare/issues/93)) ([096d5f4](https://github.com/abrogare/abrogare/commit/096d5f4fa8e08a5d997ea2b8d9b729cdd7ce5e2c))
* **catalog:** multi-state statutory registry fusion & 749-broker master catalog (Spec 013) ([#103](https://github.com/abrogare/abrogare/issues/103)) ([ba9af98](https://github.com/abrogare/abrogare/commit/ba9af98e636e78d3a969aa7cf44654ed72f7de9e))
* **ci,docs:** add multi-arch GHCR publish workflow and refresh README & SECURITY.md for public launch ([#80](https://github.com/abrogare/abrogare/issues/80)) ([bc00036](https://github.com/abrogare/abrogare/commit/bc000365c98e1ad5eb0990c3e2c6f520cba9c59e))
* **core,web,docker:** built-in out-of-the-box Cloudflare/Turnstile solver (Spec 003) & That'sThem 2026 DOM fix ([#76](https://github.com/abrogare/abrogare/issues/76)) ([4547ef7](https://github.com/abrogare/abrogare/commit/4547ef77a394814932efa912ea5eecec0bf4d332))
* **core,web:** Spec 016c Waves 2 & 3 completion — IMAPS confirmation links, encrypted proofs, 22-module Privacy Shield, & mock-broker E2E ([#115](https://github.com/abrogare/abrogare/issues/115)) ([df57b06](https://github.com/abrogare/abrogare/commit/df57b064e4d910b4e10ceba7a94cda26c502b51c))
* **core:** improve relative-based candidate matching across middle initials and wrong ages ([#81](https://github.com/abrogare/abrogare/issues/81)) ([0e81deb](https://github.com/abrogare/abrogare/commit/0e81deb1b3301a9e12ec7e049c8aa3736a34e401))
* **dashboard:** Privacy Command Dashboard, Needs You inbox, & unattended scheduler (Spec 009) ([#96](https://github.com/abrogare/abrogare/issues/96)) ([179b5a4](https://github.com/abrogare/abrogare/commit/179b5a4f97c0a05d05b7bac9283181d4cb79285c))
* **docker:** support configurable OPTOUTOS_PUBLISH_HOST, custom port, and explicit LAN HTTP origins ([458d7a1](https://github.com/abrogare/abrogare/commit/458d7a1bdad78c28cda50354d582d1493f4a7e8e))
* **email:** add household authorizationRole (self, minor_child, authorized_adult) for truthful deletion letters ([#57](https://github.com/abrogare/abrogare/issues/57)) ([df6171f](https://github.com/abrogare/abrogare/commit/df6171fd526380a80a575bc7fef143559c3f37db))
* **email:** automated TLS SMTP sending, per-broker aliases, and read-only IMAPS reply polling ([#63](https://github.com/abrogare/abrogare/issues/63)) ([73b4510](https://github.com/abrogare/abrogare/commit/73b4510c37e293e68cccbaa6f723cdfa1b08d0c0))
* first-class CalPrivacy / CPPA, CCPA/CPRA, and California Delete Act compliance (Spec 007) ([#94](https://github.com/abrogare/abrogare/issues/94)) ([b4253ea](https://github.com/abrogare/abrogare/commit/b4253eaef10febf0c000175923f872a0f783c1ed))
* maiden / former names & name aliases with bounded search and AKA scoring (Spec 008) ([#95](https://github.com/abrogare/abrogare/issues/95)) ([e9b9dd4](https://github.com/abrogare/abrogare/commit/e9b9dd4311eb27dcfcf77b71413ff0e5d90d3b31))
* **matching:** add persistent 'Not me' dismissals and cross-broker doppelgänger scoring ([#52](https://github.com/abrogare/abrogare/issues/52)) ([b914be6](https://github.com/abrogare/abrogare/commit/b914be6331f4ef1368c155aff6e8c77b8e166f33))
* **mcp:** add Tier 1 PII-free MCP server (stdio + opt-in HTTP, Spec 004) ([#89](https://github.com/abrogare/abrogare/issues/89)) ([2c1fb41](https://github.com/abrogare/abrogare/commit/2c1fb4146a3198842fe2bcb0c37361ea88f2e93b))
* **onboarding:** guided onboarding, encrypted backup/restore, zero-PII .ics calendar, & Privacy Shield (Spec 016) ([#106](https://github.com/abrogare/abrogare/issues/106)) ([4bf99e5](https://github.com/abrogare/abrogare/commit/4bf99e582f8bb935845c0f62c1bc4ab9e946401e))
* per-broker request throttling, family spacing, and rate-limit cooldown circuit breaker ([#65](https://github.com/abrogare/abrogare/issues/65)) ([452d435](https://github.com/abrogare/abrogare/commit/452d4359e7df3e2277ae575f551a990d83e76fc7))
* **privacy:** Anti-Enrichment & Observed-Only Disclosure Gate (Spec 011) ([#98](https://github.com/abrogare/abrogare/issues/98)) ([5e695bb](https://github.com/abrogare/abrogare/commit/5e695bb828b7ff22933e97ccccf9eb5aeab4d5da))
* **sdlc:** add repo-native AI SDLC, Spec-First SDD, and deterministic harness ([#69](https://github.com/abrogare/abrogare/issues/69)) ([6e31fc7](https://github.com/abrogare/abrogare/commit/6e31fc7640c2ca1528e74a5d460398e42a3f05c2))
* **security:** enforce CIS Docker & DISA ASD STIG hardening and solver resilience ([#53](https://github.com/abrogare/abrogare/issues/53)) ([fb3974b](https://github.com/abrogare/abrogare/commit/fb3974ba597c7a9a249fe57a222ff5aa32103e61))
* **site:** add zero-backend abrogare.org static website & GitHub Pages workflow (Spec 018) ([#119](https://github.com/abrogare/abrogare/issues/119)) ([bc9212c](https://github.com/abrogare/abrogare/commit/bc9212c9ef0f3cc6268b0977da8dadf3ce8090e0))
* **solver:** Spec 012 — built-in local ONNX reCAPTCHA v2 solver & optional FOSS sidecar ([#101](https://github.com/abrogare/abrogare/issues/101)) ([f62d515](https://github.com/abrogare/abrogare/commit/f62d515e6a57625c521e2988154c096920731656)), refs [#12](https://github.com/abrogare/abrogare/issues/12)
* **spokeo:** validate listing URL and fail closed on lazy reCAPTCHA v2 ([#90](https://github.com/abrogare/abrogare/issues/90)) ([ed5c83a](https://github.com/abrogare/abrogare/commit/ed5c83a649504a48c6a916c7984e6a13ce937134))
* **sync:** add free zero-knowledge E2EE BYO sync & Ed25519 signed catalog manifest (Spec 017) ([#120](https://github.com/abrogare/abrogare/issues/120)) ([d712716](https://github.com/abrogare/abrogare/commit/d71271654a28e2e50b9d3a42b36f43b86fc22583))
* **tls:** enable HTTPS by default with persisted self-signed certs and BYO PEM support ([#51](https://github.com/abrogare/abrogare/issues/51)) ([9ff2e00](https://github.com/abrogare/abrogare/commit/9ff2e0036b70beb9e6c632a3aac8d2ea1a1b488d))
* two-tier broker catalog (625 CalPrivacy registry + custom brokers + Directory UI) ([#92](https://github.com/abrogare/abrogare/issues/92)) ([6d113f5](https://github.com/abrogare/abrogare/commit/6d113f56d1e6b349f406b878ef8f66b0cf98926c))
* **verification:** full-loop verification, proof artifacts, cascade suppression, & escalation (Spec 015) ([#105](https://github.com/abrogare/abrogare/issues/105)) ([5035dc7](https://github.com/abrogare/abrogare/commit/5035dc7300768a107d21755a8dbbb9c9fdcdc70d))
* **web:** add encrypted Settings modal (solvers, paywall bypass, timeout) and accessible tooltips ([#55](https://github.com/abrogare/abrogare/issues/55)) ([ac45753](https://github.com/abrogare/abrogare/commit/ac45753fceccc0079c7e8a01062a36f3c0cd78ec))
* **web:** Spec 016b consumer UI parity & Playwright Chromium HTTPS E2E ([#110](https://github.com/abrogare/abrogare/issues/110)) ([14d94c3](https://github.com/abrogare/abrogare/commit/14d94c35d529fcd91954687fc296d656ef8fc80a))


### Bug Fixes

* **ci:** avoid pipefail SIGPIPE with grep -q and smoke-test LAN origin in Docker CI ([5734490](https://github.com/abrogare/abrogare/commit/5734490cc2546cda6a2d9522e16748adea6afe08))
* **ci:** free runner disk space before multi-arch GHCR build ([#82](https://github.com/abrogare/abrogare/issues/82)) ([4f058c2](https://github.com/abrogare/abrogare/commit/4f058c2f347e8e5840091da887b88083c698fe08))
* **core,web,docker:** guard built-in solver on Linux kernels &lt; 3.17 and pass OPTOUTOS_BUILTIN_SOLVER in compose ([#78](https://github.com/abrogare/abrogare/issues/78)) ([1719c9f](https://github.com/abrogare/abrogare/commit/1719c9f00e50304186c77f07165225c31adbb84a)), refs [#77](https://github.com/abrogare/abrogare/issues/77)
* **docker:** default solver sidecar LOG_LEVEL to error to prevent PII search URLs in container logs ([#116](https://github.com/abrogare/abrogare/issues/116)) ([fb57247](https://github.com/abrogare/abrogare/commit/fb57247e91f87e8b5d5ef82ebd7ac5d3db15d7c1))
* **docker:** install tzdata, trim onnxruntime-node bloat, verify FlareSolverr deadline, & enrich system status ([#109](https://github.com/abrogare/abrogare/issues/109)) ([1e147e4](https://github.com/abrogare/abrogare/commit/1e147e47303b126b6b50b5e6ffb4dd5fdd604e0b))
* **docker:** lock Dockerfile Playwright image to exact playwright@1.66.0 with CI regression test ([2122b5c](https://github.com/abrogare/abrogare/commit/2122b5cc0eaea420849f6e9aca6e010d6472fd5b))
* **docker:** pass TZ environment variable to abrogare service in compose.yml ([#102](https://github.com/abrogare/abrogare/issues/102)) ([276e29c](https://github.com/abrogare/abrogare/commit/276e29c49ce753944ef14558df97a1b1b9df5370))
* **intelius,web:** handle clean 404 empty pages and add PII-free audit export ([#74](https://github.com/abrogare/abrogare/issues/74)) ([f0d2ace](https://github.com/abrogare/abrogare/commit/f0d2ace3bffa7199165b5a28eab60b9516bb4246))
* **matching:** enforce minimum evidence denominator and corroboration gate ([#54](https://github.com/abrogare/abrogare/issues/54)) ([7e6b180](https://github.com/abrogare/abrogare/commit/7e6b180a58667ad20eba112d3fa77f93bee1022b))
* **security:** harden store durability, concurrency, CLI/Web parity, and PII redaction ([#61](https://github.com/abrogare/abrogare/issues/61)) ([81a2b2e](https://github.com/abrogare/abrogare/commit/81a2b2e5ed5e609575795428fcba30f6608e1bdd))
* **security:** resolve 15 CodeQL security-extended alerts across core and web ([#87](https://github.com/abrogare/abrogare/issues/87)) ([83bd00c](https://github.com/abrogare/abrogare/commit/83bd00c8f1ef326ed775b1111641cf1ab2ede797))
* **tls:** use NODE_EXTRA_CA_CERTS in healthcheck and in-memory certs in TLS round-trip tests ([#91](https://github.com/abrogare/abrogare/issues/91)) ([99703d0](https://github.com/abrogare/abrogare/commit/99703d09019ed0e1f5a9709840d091888b6388c1))
* **web,docker:** fix Settings modal styling and support OPTOUTOS_DATA_DIR bind mounts ([#59](https://github.com/abrogare/abrogare/issues/59)) ([c8c6341](https://github.com/abrogare/abrogare/commit/c8c63410694a7699ec31a1a2b6de0f9619b40524))
* **web:** avoid awkward possessive apostrophe-s in relationship preview ([#67](https://github.com/abrogare/abrogare/issues/67)) ([cd1f479](https://github.com/abrogare/abrogare/commit/cd1f47904ef1005504de5590f0d22cfafcc116a0))
* **web:** clarify relationship direction, refresh status after unlock, and fix Needs Solver filter ([#66](https://github.com/abrogare/abrogare/issues/66)) ([38def92](https://github.com/abrogare/abrogare/commit/38def92d0e3731bafe4c2edee849c7ecf64c0c84))


### Documentation

* **status:** sync README and ROADMAP to Round 17 (PRs [#52](https://github.com/abrogare/abrogare/issues/52)-[#57](https://github.com/abrogare/abrogare/issues/57), 467 tests) ([#58](https://github.com/abrogare/abrogare/issues/58)) ([74a50b6](https://github.com/abrogare/abrogare/commit/74a50b62392b77f767518acf5b476aebdbc3cd74))
* **vision:** FOSS zero-knowledge vision, acknowledgments, and Specs 012-017 plan ([#99](https://github.com/abrogare/abrogare/issues/99)) ([8e32a1c](https://github.com/abrogare/abrogare/commit/8e32a1c58be277507f6aca32a56c19f91f84f19f))
