# Privacy & Statutory Compliance Matrix (CalPrivacy / CPPA, CCPA/CPRA, California Delete Act)

Abrogare treats **CalPrivacy / California Privacy Protection Agency (CPPA)**, **CCPA/CPRA**, and **California Delete Act (SB 362 / AB 883)** compliance as a first-class audited engineering pillar alongside [CIS Docker Benchmark & DISA ASD STIG hardening](SECURITY_BENCHMARKS.md) and PII minimization.

> **Not legal advice & jurisdictional scoping:** Abrogare is local-first, self-hosted software with zero telemetry, no hosted cloud processing, and no sale or sharing of personal information. In its default single-household deployment, Abrogare itself is not a regulated "business" or "data broker" under `Cal. Civ. Code §§ 1798.140(d), 1798.99.80(c)`. Controls that apply only to regulated businesses, registered data brokers, or hosted multi-tenant SaaS operators are explicitly marked **N/A — Self-Hosted** rather than overstated. Users exercising legal rights should confirm applicability to their state and household.

---

## 1. CCPA / CPRA Core Consumer Rights & Statutory Deadlines

| Statute / Regulation | Requirement | Status | Implementation & Verification in Abrogare |
|---|---|---|---|
| **Cal. Civ. Code § 1798.105** | Right to Delete personal information — including inferences and cascade to service providers & contractors | **Implemented** | `packages/core/src/email/jurisdictions.ts` (`CALIFORNIA_DEMAND`) and `letter-generator.ts` explicitly demand deletion of personal data (including inferences), cascade to service providers and contractors, and ongoing suppression against re-sale/re-sharing. Verified in `packages/core/src/email/letter-generator.test.ts`. |
| **Cal. Civ. Code § 1798.120; 11 CCR § 7026(f)** | Right to Opt Out of Sale/Sharing within **15 business days** | **Implemented** | `jurisdictions.ts` (`optOutBusinessDays: 15`) and `cppa-compliance.ts` (`addBusinessDaysUtc`, `computeStatutoryDeadlines`) compute and surface the 15-business-day deadline independently of the 45-day deletion window. Verified in `packages/core/src/email/cppa-compliance.test.ts`. |
| **Cal. Civ. Code § 1798.121; 11 CCR § 7027** | Right to Limit Use & Disclosure of Sensitive Personal Information (precise geolocation, biometrics, government IDs, reproductive health, minors, etc.) | **Implemented** | `extractSensitivePiCategories()` + `buildSensitivePiClause()` automatically invoke `§ 1798.121 / 11 CCR § 7027` in California letters whenever a broker's bundled CPPA Registry disclosures (`TierBBrokerDisclosures`) flag Sensitive PI categories — **without adding any user PII to the letter** and without firing for non-CA residents. Verified against the live bundled CPPA registry in `letter-generator.test.ts` & `apps/web/src/cppa-routes.test.ts`. |
| **Cal. Civ. Code § 1798.130(a)(2); 11 CCR § 7021(a)–(b)** | **10 business days** to confirm receipt, **45 calendar days** to complete deletion, up to **90 calendar days** maximum extension with notice | **Implemented** | `computeStatutoryDeadlines()` computes all four milestones (`confirmReceiptDueAt`, `optOutDueAt`, `deletionDueAt`, `extendedDeadlineAt`) with per-milestone overdue flags (`ackOverdue`, `optOutOverdue`, `deletionOverdue`) surfaced on `/api/dashboard`, `/api/people/:id/dashboard`, and the Web UI Email Review modal. |
| **Cal. Civ. Code § 1798.130(a)(3); 11 CCR § 7060** | Data minimization & verification boundary — never send government ID, SSN, DOB, or street address unnecessarily | **Implemented** | `letter-generator.ts` sends strictly minimized identity fields (name, city/state, reply email/alias) and exposes explicit `fieldsIncluded` / `valuesIncluded` / `fieldsWithheld` transparency disclosures; built-in `refuse_id` follow-up template declines unlawful ID/PII escalation demands. |
| **Cal. Civ. Code § 1798.100(c); 11 CCR § 7002** | Data minimization & purpose limitation for local household vault & logs | **Implemented** | Encrypted AES-256-GCM + `scrypt` (`N=32768`) vault (`packages/core/src/people/crypto.ts`), PII-free `.runs.jsonl` audit log, PII-free Tier 1 MCP (`packages/core/src/mcp/pii-boundary.ts`), and automated leak scanning in `packages/core/src/repo-hygiene.test.ts`. |
| **11 CCR § 7063** | Authorized Agent written permission requirement for adult household members | **Implemented** | `PersonRecordSchema` tracks `authorizationRole`, `writtenPermissionOnFile`, `authorizedAgentName`, `authorizedAgentEmail`, `authorizedAgentTradeName`, and `writtenPermissionSignedAt` inside the encrypted vault; `generateAuthorizedAgentPermissionLetter()` & `GET /api/people/:id/authorized-agent-permission` produce a printable written permission template citing `11 CCR §§ 7063 & 7621`. |
| **Cal. Civ. Code § 1798.140(d)** | Business-side privacy notices, DSAR intake portals, & enterprise GPC ingestion | **N/A — Self-Hosted** | Abrogare runs locally for household self-defense and does not operate a consumer-facing business or collect personal data from external visitors. |

---

## 2. California Delete Act (SB 362 / AB 883; Cal. Civ. Code §§ 1798.99.80–1798.99.89 & 11 CCR §§ 7612–7621)

| Statute / Regulation | Requirement | Status | Implementation & Verification in Abrogare |
|---|---|---|---|
| **Cal. Civ. Code § 1798.99.80–82** | Official California Data Broker Registry tracking & disclosures | **Implemented** | Bundled CPPA Data Broker Registry catalog (`packages/core/data/ca-registry-catalog.json`, 625 Tier B entries + Sensitive PI disclosure flags + `cppaBrokerId` linking into Tier A adapters via `resolveBrokerTarget()`). |
| **Cal. Civ. Code § 1798.99.86; 11 CCR § 7612** | Continuous suppression — once deleted, brokers must suppress future re-collection/re-sale rather than re-acquiring profiles | **Implemented** | California Tier A and Tier B letters cite `Cal. Civ. Code §§ 1798.99.80-89; 11 CCR §§ 7612-7621` and explicitly require ongoing suppression; recurring search-only scheduler (`docs/SCHEDULING.md`) detects re-listing regressions automatically. |
| **Cal. Civ. Code § 1798.99.86 (SB 362 / AB 883)** | **DROP deletion cycle tightening**: 45-day cycle in 2026 → **30-day cycle** effective January 1, 2027 (AB 883) | **Implemented** | `getActiveDropCycleDays(now)` automatically transitions from `45` to `30` days at `2027-01-01T00:00:00.000Z` (`AB_883_EFFECTIVE_UTC_MS`), reflected in the Dashboard DROP Tracker, `summarizeHouseholdCompliance()`, and Tier 1 MCP `abrogare_get_dashboard_summary`. |
| **11 CCR § 7614(b)(2)** | Official DROP broker status codes (`record_deleted`, `record_opted_out_of_sale`, `record_exempted`, `record_not_found`) | **Implemented** | `DropTrackingSchema` (`packages/core/src/people/types.ts`) and `updatePersonDropTracking()` (`person-commands.ts`) validate strictly against the official 11 CCR § 7614(b)(2) codes (plus `submitted`) and persist exclusively in the encrypted vault via `PUT /api/people/:id/drop-tracking`. |
| **11 CCR § 7620(a), (d)** | California residency verification & **45-day amend/cancel lock** after DROP submission | **Implemented** | `DropTracking` records `residencyVerified` and auto-computes `canAmendOrCancelAt = computeDropAmendUnlockAt(submittedAt)` (`+45 days`), surfaced in the Web UI `#ca-drop-panel` alongside a direct link to `https://consumer.drop.privacy.ca.gov/`. |
| **11 CCR § 7621(b)** | Authorized agent identity & trade-name disclosure in DROP filings | **Implemented** | Vault-only `authorizedAgentName`, `authorizedAgentTradeName`, and `dropTracking.authorizedAgentDisclosed` fields, plus explicit `11 CCR § 7621(b)` checklist language in the printable permission template. |
| **Cal. Civ. Code § 1798.99.86(a)(1)** | Programmatic automated submission directly into California DROP | **Partial / Manual Link** | CalPrivacy DROP requires interactive consumer residency verification via `consumer.drop.privacy.ca.gov` and provides no public unauthenticated submission API. Abrogare deliberately keeps DROP filing human-initiated and tracks submission, lock dates, and official broker status codes locally. |
| **Cal. Civ. Code § 1798.99.86(e)** | Triennial independent audit of registered data brokers (effective Jan 1, 2028) | **N/A — Self-Hosted** | Applies exclusively to registered data brokers, not to self-hosted consumer privacy tools. |

---

## 3. Regulator Complaint Evidence & Multi-State / International Escalation

| Capability | Status | Implementation & Verification in Abrogare |
|---|---|---|
| **One-click CalPrivacy / CPPA & Multi-Regulator Evidence Packet** | **Implemented** | `buildRegulatorComplaintPacket()` (`packages/core/src/email/cppa-compliance.ts`) and `GET /api/people/:id/brokers/:brokerId/complaint-packet` compile a structured enforcement evidence packet (request ref, broker legal entity & `cppaBrokerId`, verified compliance email, send-time jurisdiction, statutory deadline audit, refusal count, current lifecycle state, and regulator filing URL). |
| **Default-redacted export & `Cache-Control: no-store`** | **Implemented** | Exports omit consumer name, email, city/state, and raw email/ticket identifiers (`messageId`, `brokerTicketId`, `lastReplyMessageId`) by default (`includePersonalDetails=false`). Explicit opt-in (`includePersonalDetails=true`) adds only name, reply email, city/state, and transport IDs needed for filing — **never** street address, phone, DOB, or raw broker reply bodies. All endpoints return `Cache-Control: no-store`, require authenticated session (`401`), and fail closed (`423`) when locked. |
| **Multi-State & International Statutory Coverage** | **Implemented** | 27 jurisdictions (`us-ca` + 20 other US state privacy statutes — 19 currently in force plus `us-la` LDPA and `us-ok` OKCDPA auto-activating on their `2027-01-01` effective date — US federal FTC fallback, UK GDPR/ICO, EU GDPR/EDPB, Canada PIPEDA/OPC, Quebec Law 25/CAI) in `packages/core/src/email/jurisdictions.ts`. |
| **Non-PII Tier 1 MCP Compliance Summary** | **Implemented** | `abrogare_get_dashboard_summary` exposes strictly aggregate non-PII counts (`californiaResidentsCount`, `dropSubmittedCount`, `overdueAckCount`, `overdueOptOutCount`, `overdueDeletionCount`, `activeDropCycleDays`) verified against the zero-PII boundary in `packages/core/src/mcp/server.test.ts`. |

---

## 4. Verification Commands

Run the full automated privacy & CPPA compliance test suite locally from the repository root:

```bash
npm run verify
```

Targeted suites:
- Core CPPA clocks, Sensitive PI auto-clauses, DROP tracking, permission template, and complaint packets: `npx vitest run packages/core/src/email/cppa-compliance.test.ts packages/core/src/email/letter-generator.test.ts packages/core/src/email/jurisdictions.test.ts`
- Non-PII MCP compliance summary: `npx vitest run packages/core/src/mcp/server.test.ts`
- Web API auth/lock/no-store enforcement & accessible UI wiring: `npx vitest run apps/web/src/cppa-routes.test.ts`
- Repo hygiene & PII/registry leak scanner: `npx vitest run packages/core/src/repo-hygiene.test.ts`
