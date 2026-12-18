import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/server";
import type { Page } from "playwright";
import { launchStealthBrowserPage } from "../browser.js";
import {
  getBrokerAdapter,
  listBrokerIds,
} from "../brokers/registry.js";
import { resolveActiveTierBCatalog } from "../brokers/catalog.js";
import { isBrokerExcluded } from "../people/catalog-commands.js";
import { runRemoval } from "../brokers/engine.js";
import { BrokerThrottler } from "../brokers/throttler.js";
import type { BrokerAdapter } from "../brokers/types.js";
import {
  getBuiltinSolverUnavailableReason,
  isBuiltinSolverAvailable,
  isBuiltinSolverEnabled,
} from "../builtin-solver.js";
import {
  fetchBrokerRepliesViaImap,
  type FetchedImapReply,
  type ImapReplyQuery,
  type ImapTransportConfig,
} from "../email/imap-transport.js";
import { syncBrokerRepliesViaImap } from "../email/email-service.js";
import { JsonlRunLogger, sanitizeErrorText } from "../logging/run-logger.js";
import {
  resolveEffectiveSettings,
  resolveEmailTransportRuntimeConfig,
} from "../people/settings.js";
import { saveBrokerEmailRequest } from "../people/person-commands.js";
import { MATCH_CONFIDENCE_THRESHOLD } from "../brokers/matching.js";
import type { PeopleStore } from "../people/store.js";
import type { Household, PersonRecord } from "../people/types.js";
import { countDueBrokerPairs, getRecheckIntervalDays, isDue } from "../scheduling/scheduler.js";
import { summarizeHouseholdCompliance } from "../email/cppa-compliance.js";
import { buildHouseholdDashboard } from "../dashboard/summary.js";
import { buildZeroPiiProgressDigest } from "../verification/progress-digest.js";
import {
  McpPiiBoundaryError,
  assertNoPiiInMcpOutput,
  buildOpaquePersonMap,
  sanitizeAuditEvidenceForMcp,
  sanitizeEmailRequestForMcp,
  scoreToBand,
  type MatchScoreBand,
} from "./pii-boundary.js";

/**
 * Exhaustive list of Tier 1 PII-free MCP tools exposed by Abrogare (Spec 004).
 * Tier 2 (PII-bearing match review, email dispatch, and opt-out submission) is
 * intentionally excluded so external LLMs cannot exfiltrate household PII or
 * perform irreversible external broker actions.
 */
export const ABROGARE_MCP_TIER1_TOOLS = [
  "abrogare_list_brokers",
  "abrogare_get_system_status",
  "abrogare_get_dashboard_summary",
  "abrogare_get_progress_digest",
  "abrogare_get_audit_log",
  "abrogare_run_due_checks",
  "abrogare_sync_email_replies",
] as const;

export const MCP_MAX_TOOL_INPUT_ELEMENTS = 1000;

export interface UnlockedMcpContext {
  store: PeopleStore;
  logPath: string;
}

export interface AbrogareMcpDeps {
  /** Returns the unlocked household store + run-log path, or null when locked. */
  getUnlockedContext: () => UnlockedMcpContext | null;
  /** Optional fallback run-log path readable even while the vault is locked. */
  getLockedLogPath?: () => string | null;
  /** Optional broker adapter override for deterministic tests. */
  getAdapter?: (brokerId: string) => BrokerAdapter | undefined;
  /** Optional Playwright page provider override for deterministic tests. */
  withBrowserPage?: <T>(fn: (page: Page) => Promise<T>) => Promise<T>;
  /** Optional IMAP fetcher override for deterministic tests. */
  fetchImapRepliesFn?: (
    config: ImapTransportConfig,
    query: ImapReplyQuery,
  ) => Promise<FetchedImapReply[]>;
  /** Optional shared broker throttler instance. */
  throttler?: BrokerThrottler;
  /** Optional clock override for deterministic tests. */
  now?: () => Date;
  /** Optional environment override for status inspection. */
  env?: NodeJS.ProcessEnv;
}

function textResult(payload: unknown): {
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

function errorResult(code: string, message: string): {
  isError: true;
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({ error: code, message: sanitizeErrorText(message) }),
      },
    ],
  };
}

function safePayloadResult<T>(payload: T, household: Household | null): {
  isError?: true;
  content: Array<{ type: "text"; text: string }>;
} {
  try {
    const checked = assertNoPiiInMcpOutput(payload, household);
    return textResult(checked);
  } catch (err) {
    if (err instanceof McpPiiBoundaryError) {
      return errorResult(
        "pii_boundary_blocked",
        "Response blocked by Abrogare PII boundary guard.",
      );
    }
    return errorResult("internal_error", "Unexpected error while validating MCP output.");
  }
}

async function defaultWithBrowserPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
  const session = await launchStealthBrowserPage();
  try {
    return await fn(session.page);
  } finally {
    await session.close();
  }
}

async function recordBrokerRunSummary(
  store: PeopleStore,
  personId: string,
  brokerId: string,
  lastRunAt: string,
  lastStatus: string,
): Promise<void> {
  const household = await store.load();
  const people: PersonRecord[] = household.people.map((p) => {
    if (p.id !== personId) return p;
    const prev = p.brokerRunHistory[brokerId];
    return {
      ...p,
      brokerRunHistory: {
        ...p.brokerRunHistory,
        [brokerId]: {
          ...prev,
          lastRunAt,
          lastStatus,
        },
      },
    };
  });
  await store.save({ ...household, people });
}

/**
 * Constructs a fresh, Tier 1 strictly PII-free Abrogare `McpServer`.
 * For HTTP Streamable transports, callers MUST invoke this per request so no
 * session state is shared across clients (CVE-2026-111767 / CVE-2026-111768).
 */
export function createAbrogareMcpServer(deps: AbrogareMcpDeps): McpServer {
  const server = new McpServer(
    {
      name: "abrogare",
      version: "0.0.1",
    },
    {
      maxToolInputElements: MCP_MAX_TOOL_INPUT_ELEMENTS,
    },
  );

  const resolveAdapter = deps.getAdapter ?? getBrokerAdapter;
  const withBrowserPage = deps.withBrowserPage ?? defaultWithBrowserPage;
  const getNow = deps.now ?? (() => new Date());
  const env = deps.env ?? process.env;
  const throttler = deps.throttler ?? new BrokerThrottler({ now: () => getNow().getTime() });

  // 1. abrogare_list_brokers (zero PII; works locked or unlocked)
  server.registerTool(
    "abrogare_list_brokers",
    {
      title: "List Registered Data Brokers",
      description:
        "Lists all registered Abrogare data broker adapters and their search, opt-out, and verified compliance-email capabilities. Contains zero PII and works even when the vault is locked.",
      inputSchema: z.object({}).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const ctx = deps.getUnlockedContext();
      const household = ctx ? await ctx.store.load() : null;
      const tierBCatalog = resolveActiveTierBCatalog(household);
      const brokers = listBrokerIds().map((brokerId) => {
        const adapter = resolveAdapter(brokerId);
        return {
          brokerId,
          brokerName: adapter?.brokerName ?? brokerId,
          method: adapter?.method ?? "form",
          searchSupported: typeof adapter?.search === "function",
          searchCapability: adapter?.searchCapability ?? "blocked_manual",
          optOutCapability: adapter?.optOutCapability ?? "manual_captcha",
          complianceEmail: adapter?.complianceEmail ?? null,
          sharedPortalFamily: adapter?.sharedPortalFamily ?? null,
          recheckIntervalDays: getRecheckIntervalDays(brokerId),
        };
      });
      const catalogSummary = {
        tierACount: brokers.length,
        tierBCount: tierBCatalog.recordCount,
        tierBEmailableCount: tierBCatalog.entries.filter((e) => Boolean(e.complianceEmail)).length,
        tierBLastModified: tierBCatalog.lastModified,
        stateCounts: {
          ca: tierBCatalog.entries.filter((e) => e.registries.includes("ca")).length,
          tx: tierBCatalog.entries.filter((e) => e.registries.includes("tx")).length,
          or: tierBCatalog.entries.filter((e) => e.registries.includes("or")).length,
          vt: tierBCatalog.entries.filter((e) => e.registries.includes("vt")).length,
          multiState: tierBCatalog.entries.filter((e) => e.registries.length >= 2).length,
        },
        priorityCounts: {
          critical: tierBCatalog.entries.filter((e) => e.priorityTier === "critical").length,
          high: tierBCatalog.entries.filter((e) => e.priorityTier === "high").length,
          standard: tierBCatalog.entries.filter((e) => e.priorityTier === "standard").length,
          low: tierBCatalog.entries.filter((e) => e.priorityTier === "low").length,
        },
        breachedCount: tierBCatalog.entries.filter(
          (e) => (e.txDisclosures?.securityBreaches ?? 0) > 0,
        ).length,
        childDataCount: tierBCatalog.entries.filter(
          (e) => e.disclosures.minors || Boolean(e.txDisclosures?.dataOfKnownChild),
        ).length,
        cascadeHubCount: tierBCatalog.entries.filter((e) => Boolean(e.parentFamilyId)).length,
        sources: (tierBCatalog.sources ?? []).map((src) => ({
          state: src.state,
          agency: src.agency,
          status: src.status,
          lastModified: src.lastModified,
          rawRecordCount: src.rawRecordCount,
        })),
        customBrokerCount: household ? (household.customBrokers?.length ?? 0) : null,
        excludedBrokerCount: household ? (household.excludedBrokers?.length ?? 0) : null,
      };
      return safePayloadResult({ count: brokers.length, brokers, catalogSummary }, household);
    },
  );

  // 2. abrogare_get_system_status (zero PII; works locked or unlocked)
  server.registerTool(
    "abrogare_get_system_status",
    {
      title: "Get Abrogare System Status",
      description:
        "Reports vault lock state, built-in and external anti-bot solver readiness, and boolean email transport readiness without exposing credentials, URLs, or PII.",
      inputSchema: z.object({}).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const ctx = deps.getUnlockedContext();
      let household: Household | null = null;
      if (ctx) {
        household = await ctx.store.load();
      }
      const effective = resolveEffectiveSettings(household?.settings, env);
      const mailRuntime = resolveEmailTransportRuntimeConfig(household?.settings, env);
      const builtinEnabled = household?.settings?.builtinSolverEnabled ?? isBuiltinSolverEnabled(env);
      const payload = {
        tier: "tier1_pii_free" as const,
        vaultUnlocked: ctx !== null,
        brokerCount: listBrokerIds().length,
        peopleCount: household ? household.people.length : null,
        solvers: {
          builtinEnabled,
          builtinAvailable: isBuiltinSolverAvailable(),
          builtinUnavailableReason: getBuiltinSolverUnavailableReason() ?? null,
          externalFlaresolverrConfigured: Boolean(effective.flaresolverrUrl),
          externalTurnstileConfigured: Boolean(effective.turnstileSolverUrl),
        },
        emailTransport: {
          smtpConfigured: mailRuntime.smtpConfigured,
          imapConfigured: mailRuntime.imapConfigured,
        },
      };
      return safePayloadResult(payload, household);
    },
  );

  // 3. abrogare_get_dashboard_summary (strictly opaque person keys; zero PII)
  server.registerTool(
    "abrogare_get_dashboard_summary",
    {
      title: "Get PII-Free Household Dashboard Summary",
      description:
        "Summarizes per-broker coverage, due re-checks, and statutory email request deadlines across household members identified strictly by opaque keys (person_1, person_2, ...) with zero PII.",
      inputSchema: z
        .object({
          personKey: z
            .string()
            .regex(/^person_[1-9]\d{0,3}$/)
            .optional()
            .describe("Optional opaque person key such as person_1."),
        })
        .strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ personKey }) => {
      const ctx = deps.getUnlockedContext();
      if (!ctx) {
        return errorResult("vault_locked", "Household vault is locked; unlock Abrogare first.");
      }
      const household = await ctx.store.load();
      const now = getNow();
      const personMap = buildOpaquePersonMap(household);
      const brokerIds = listBrokerIds();

      let overdueEmailRequests = 0;
      let totalDueChecks = 0;

      const peopleSummaries = [];
      for (const person of household.people) {
        const opaque = personMap.get(person.id);
        if (!opaque) continue;
        if (personKey && opaque.personKey !== personKey) continue;

        const statusCounts: Record<string, number> = {};
        let dueBrokersCount = 0;
        const brokers = brokerIds.map((brokerId) => {
          const history = person.brokerRunHistory[brokerId];
          const due = isDue(person, brokerId, now);
          if (due) {
            dueBrokersCount += 1;
            totalDueChecks += 1;
          }
          const lastStatus = history?.lastStatus ?? "never_run";
          statusCounts[lastStatus] = (statusCounts[lastStatus] ?? 0) + 1;

          const emailReq = history?.emailRequest
            ? sanitizeEmailRequestForMcp(history.emailRequest, now)
            : null;
          if (emailReq?.isOverdue) {
            overdueEmailRequests += 1;
          }

          return {
            brokerId,
            lastRunAt: history?.lastRunAt ?? null,
            lastStatus,
            isDue: due,
            recheckIntervalDays: getRecheckIntervalDays(brokerId),
            emailRequest: emailReq,
          };
        });

        const tierASet = new Set(brokerIds);
        let tierBTracked = 0;
        let customTracked = 0;
        let registryPending = 0;
        let registryDone = 0;
        let registryOverdue = 0;
        for (const [trackedId, history] of Object.entries(person.brokerRunHistory)) {
          if (tierASet.has(trackedId) || !history.emailRequest) continue;
          const sanitized = sanitizeEmailRequestForMcp(history.emailRequest, now);
          if (trackedId.startsWith("custom-")) {
            customTracked += 1;
          } else {
            tierBTracked += 1;
          }
          if (
            sanitized.state === "done_claimed" ||
            sanitized.state === "no_record"
          ) {
            registryDone += 1;
          } else {
            registryPending += 1;
          }
          if (sanitized.isOverdue) {
            registryOverdue += 1;
            overdueEmailRequests += 1;
          }
        }

        peopleSummaries.push({
          personKey: opaque.personKey,
          personRef: opaque.personRef,
          dueBrokersCount,
          statusCounts,
          brokers,
          registryRequests: {
            totalTracked: tierBTracked + customTracked,
            tierBTracked,
            customTracked,
            pendingCount: registryPending,
            doneCount: registryDone,
            overdueCount: registryOverdue,
          },
        });
      }

      if (personKey && peopleSummaries.length === 0) {
        return errorResult("person_not_found", "Requested opaque personKey was not found.");
      }

      const effective = resolveEffectiveSettings(household.settings);
      const activeSchedulerBrokers =
        effective.scheduler.includeBrokerIds.length > 0
          ? brokerIds.filter((id) => effective.scheduler.includeBrokerIds.includes(id))
          : brokerIds;
      const duePairsCount = countDueBrokerPairs(
        household,
        activeSchedulerBrokers,
        now,
        effective.scheduler.recheckIntervalDays,
      );

      const filteredHousehold = personKey
        ? {
            ...household,
            people: household.people.filter(
              (person) => personMap.get(person.id)?.personKey === personKey,
            ),
          }
        : household;
      const compliance = summarizeHouseholdCompliance(filteredHousehold, now);
      const dashboard = buildHouseholdDashboard(filteredHousehold, {
        tierABrokerIds: brokerIds,
        recheckIntervalDays: effective.scheduler.recheckIntervalDays,
        now,
      });

      return safePayloadResult(
        {
          generatedAt: now.toISOString(),
          peopleCount: peopleSummaries.length,
          brokerCount: brokerIds.length,
          totalDueChecks,
          overdueEmailRequests,
          pipeline: dashboard.pipeline,
          needsYou: {
            total: dashboard.totals.needsYou,
            bySeverity: dashboard.needsYouBySeverity,
            byCategory: dashboard.needsYouByCategory,
          },
          compliance,
          scheduler: {
            enabled: effective.scheduler.enabled,
            tickIntervalMinutes: effective.scheduler.tickIntervalMinutes,
            recheckIntervalDays: effective.scheduler.recheckIntervalDays,
            syncImapReplies: effective.scheduler.syncImapReplies,
            keepRunningWhenLocked: effective.scheduler.keepRunningWhenLocked,
            duePairsCount,
          },
          people: peopleSummaries,
        },
        household,
      );
    },
  );

  // 4. abrogare_get_audit_log (non-PII JSONL run history)
  server.registerTool(
    "abrogare_get_audit_log",
    {
      title: "Read Non-PII Audit Run Log",
      description:
        "Reads the most recent non-PII run audit entries from Abrogare's JSONL log, mapping store person IDs to opaque person keys.",
      inputSchema: z
        .object({
          limit: z.number().int().min(1).max(100).default(25),
          brokerId: z
            .string()
            .regex(/^[a-z0-9_-]{1,64}$/)
            .optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ limit, brokerId }) => {
      const ctx = deps.getUnlockedContext();
      const logPath = ctx?.logPath ?? deps.getLockedLogPath?.() ?? null;
      if (!logPath) {
        return errorResult("vault_locked", "Audit log path unavailable while vault is locked.");
      }

      let household: Household | null = null;
      let personMap = new Map<string, { personKey: string; personRef: string }>();
      if (ctx) {
        household = await ctx.store.load();
        personMap = buildOpaquePersonMap(household);
      }

      if (brokerId && brokerId.startsWith("custom-")) {
        return errorResult(
          "invalid_broker_id",
          "Filtering by individual custom broker IDs is prohibited on Tier 1 MCP; use 'custom_broker' instead.",
        );
      }

      const logger = new JsonlRunLogger(logPath);
      const allEntries = await logger.readAll();
      const normalized = allEntries.map((entry) => ({
        entry,
        safeBroker: entry.broker.startsWith("custom-") ? "custom_broker" : entry.broker,
      }));
      const filtered = brokerId
        ? normalized.filter((item) => item.safeBroker === brokerId)
        : normalized;
      const sliced = filtered.slice(-limit).reverse();

      const entries = sliced.map(({ entry, safeBroker }) => {
        const mapped = personMap.get(entry.personId);
        return {
          personKey: mapped?.personKey ?? `ref_${entry.personId.slice(0, 8)}`,
          broker: safeBroker,
          status: entry.status,
          timestamp: entry.timestamp,
          evidence: sanitizeAuditEvidenceForMcp(entry.evidence),
          error: entry.error ? sanitizeErrorText(entry.error) : null,
        };
      });

      return safePayloadResult({ count: entries.length, entries }, household);
    },
  );

  // 5. abrogare_run_due_checks (HARDCODED dryRun: true; zero PII in results)
  server.registerTool(
    "abrogare_run_due_checks",
    {
      title: "Run Dry-Run Due Broker Checks",
      description:
        "Runs search-only (dryRun: true enforced) due checks for one opaque person key or all household members, returning only aggregate candidate counts and confidence bands with zero PII. Never submits opt-out forms or sends emails.",
      inputSchema: z
        .object({
          personKey: z
            .string()
            .regex(/^person_[1-9]\d{0,3}$/)
            .optional(),
          brokerIds: z
            .array(z.string().regex(/^[a-z0-9_-]{1,64}$/))
            .max(32)
            .optional(),
          force: z.boolean().default(false),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ personKey, brokerIds, force }) => {
      const ctx = deps.getUnlockedContext();
      if (!ctx) {
        return errorResult("vault_locked", "Household vault is locked; unlock Abrogare first.");
      }

      const household = await ctx.store.load();
      const effectiveSettings = resolveEffectiveSettings(household.settings, process.env);
      const now = getNow();
      const personMap = buildOpaquePersonMap(household);
      const registeredSet = new Set(listBrokerIds());

      const targetBrokerIds = brokerIds && brokerIds.length > 0
        ? brokerIds.filter((id) => registeredSet.has(id))
        : listBrokerIds();

      if (brokerIds && brokerIds.length > 0 && targetBrokerIds.length !== brokerIds.length) {
        return errorResult("invalid_broker_id", "One or more requested brokerIds are not registered.");
      }

      const targetPeople = household.people.filter((p) => {
        const opaque = personMap.get(p.id);
        return opaque && (!personKey || opaque.personKey === personKey);
      });

      if (personKey && targetPeople.length === 0) {
        return errorResult("person_not_found", "Requested opaque personKey was not found.");
      }

      const results: Array<{
        personKey: string;
        brokerId: string;
        status: string;
        candidatesFound: number;
        eligibleMatchCount: number;
        bestScoreBand: MatchScoreBand;
        skippedDueReason?: string;
        error?: string;
      }> = [];

      const logger = new JsonlRunLogger(ctx.logPath);

      await withBrowserPage(async (page) => {
        for (const person of targetPeople) {
          const opaque = personMap.get(person.id)!;

          for (const brokerId of targetBrokerIds) {
            const adapter = resolveAdapter(brokerId);
            if (!adapter) continue;

            if (isBrokerExcluded(household, brokerId)) {
              results.push({
                personKey: opaque.personKey,
                brokerId,
                status: "skipped_excluded",
                candidatesFound: 0,
                eligibleMatchCount: 0,
                bestScoreBand: "none",
                skippedDueReason: "excluded",
              });
              continue;
            }

            if (!force && !isDue(person, brokerId, now)) {
              results.push({
                personKey: opaque.personKey,
                brokerId,
                status: "skipped_not_due",
                candidatesFound: 0,
                eligibleMatchCount: 0,
                bestScoreBand: "none",
                skippedDueReason: "not_due",
              });
              continue;
            }

            try {
              const run = await runRemoval(
                adapter,
                page,
                { ...person, relatives: [] },
                {
                  dryRun: true, // HARDCODED: Tier 1 MCP NEVER submits opt-outs.
                  strictNameOnlySearch: effectiveSettings.strictNameOnlySearch,
                  dismissedCandidates: person.dismissedCandidates,
                  throttler,
                },
              );

              const scored = run.scoredCandidates ?? [];
              const candidatesFound = scored.length;
              const eligibleMatchCount = scored.filter(
                (m) => !m.dismissed && m.score >= MATCH_CONFIDENCE_THRESHOLD,
              ).length;
              const topScore = scored.reduce(
                (max, m) => (m.dismissed ? max : Math.max(max, m.score)),
                0,
              );

              await recordBrokerRunSummary(
                ctx.store,
                person.id,
                brokerId,
                run.timestamp,
                run.status,
              );
              await logger.record({ personId: person.id, result: run }).catch(() => undefined);

              results.push({
                personKey: opaque.personKey,
                brokerId,
                status: run.status,
                candidatesFound,
                eligibleMatchCount,
                bestScoreBand: scoreToBand(topScore),
              });
            } catch (err) {
              results.push({
                personKey: opaque.personKey,
                brokerId,
                status: "error",
                candidatesFound: 0,
                eligibleMatchCount: 0,
                bestScoreBand: "none",
                error: sanitizeErrorText(err instanceof Error ? err.message : String(err)),
              });
            }
          }
        }
      });

      return safePayloadResult(
        {
          dryRun: true,
          checkedAt: now.toISOString(),
          resultsCount: results.length,
          results,
        },
        household,
      );
    },
  );

  // 6. abrogare_sync_email_replies (read-only IMAPS reply classification; zero PII)
  server.registerTool(
    "abrogare_sync_email_replies",
    {
      title: "Sync Broker Email Replies via IMAP",
      description:
        "Polls configured IMAPS inbox for replies to previously tracked deletion requests, classifies their status, and returns strictly non-PII state transitions keyed by opaque personKey, brokerId, and request ref.",
      inputSchema: z
        .object({
          personKey: z
            .string()
            .regex(/^person_[1-9]\d{0,3}$/)
            .optional(),
          brokerId: z
            .string()
            .regex(/^[a-z0-9_-]{1,64}$/)
            .optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ personKey, brokerId }) => {
      const ctx = deps.getUnlockedContext();
      if (!ctx) {
        return errorResult("vault_locked", "Household vault is locked; unlock Abrogare first.");
      }

      const household = await ctx.store.load();
      const mailRuntime = resolveEmailTransportRuntimeConfig(household.settings, env);
      if (!mailRuntime.imapConfigured) {
        return errorResult(
          "imap_not_configured",
          "IMAP reply polling is not configured in Abrogare settings.",
        );
      }

      const now = getNow();
      const personMap = buildOpaquePersonMap(household);
      const fetchFn = deps.fetchImapRepliesFn ?? fetchBrokerRepliesViaImap;
      const logger = new JsonlRunLogger(ctx.logPath);

      let checkedRequests = 0;
      let updatedCount = 0;
      const updates: Array<{
        personKey: string;
        brokerId: string;
        ref: string;
        newRepliesCount: number;
        previousState: string;
        newState: string;
        replyCategory: string | null;
      }> = [];

      for (const person of household.people) {
        const opaque = personMap.get(person.id);
        if (!opaque) continue;
        if (personKey && opaque.personKey !== personKey) continue;

        for (const [entryBrokerId, history] of Object.entries(person.brokerRunHistory)) {
          if (brokerId && entryBrokerId !== brokerId) continue;
          const existing = history.emailRequest;
          if (!existing) continue;
          const adapter = resolveAdapter(entryBrokerId);
          if (!adapter?.complianceEmail) continue;

          checkedRequests += 1;
          const synced = await syncBrokerRepliesViaImap({
            transport: mailRuntime,
            brokerComplianceEmail: adapter.complianceEmail,
            existingRequest: existing,
            now,
            fetchFn,
          });

          if (synced.newRepliesCount > 0 && synced.classification) {
            updatedCount += 1;
            await saveBrokerEmailRequest(ctx.store, person.id, entryBrokerId, synced.updatedRequest);
            await logger
              .record({
                personId: person.id,
                result: {
                  broker: entryBrokerId,
                  status: "submitted",
                  timestamp: synced.updatedRequest.lastUpdatedAt,
                  evidence: {
                    method: "email",
                    transport: "imap",
                    replyClass: synced.classification.category,
                    ref: existing.ref,
                  },
                },
              })
              .catch(() => undefined);

            updates.push({
              personKey: opaque.personKey,
              brokerId: entryBrokerId,
              ref: existing.ref,
              newRepliesCount: synced.newRepliesCount,
              previousState: existing.state,
              newState: synced.updatedRequest.state,
              replyCategory: synced.classification.category,
            });
          }
        }
      }

      return safePayloadResult(
        {
          syncedAt: now.toISOString(),
          checkedRequests,
          updatedCount,
          updates,
        },
        household,
      );
    },
  );

  // 7. abrogare_get_progress_digest (strictly zero-PII household removal & verification digest)
  server.registerTool(
    "abrogare_get_progress_digest",
    {
      title: "Get Zero-PII Household Privacy Digest",
      description:
        "Returns a strictly zero-PII household removal, re-scan verification, reappearance, and statutory compliance digest (JSON + Markdown) safe for automated monitoring and AI summaries.",
      inputSchema: z.object({}).strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const ctx = deps.getUnlockedContext();
      if (!ctx) {
        return errorResult("vault_locked", "Household vault is locked; unlock Abrogare first.");
      }
      const household = await ctx.store.load();
      const now = getNow();
      const effective = resolveEffectiveSettings(household.settings, env);
      const digest = buildZeroPiiProgressDigest(household, {
        recheckIntervalDays: effective.scheduler.recheckIntervalDays,
        now,
      });
      return safePayloadResult(digest, household);
    },
  );

  return server;
}
