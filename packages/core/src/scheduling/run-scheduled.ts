import type { Page } from "playwright";
import type { PeopleStore } from "../people/store.js";
import { personToPiiProfile } from "../people/person-commands.js";
import { resolveEffectiveSettings } from "../people/settings.js";
import type { BrokerAdapter } from "../brokers/types.js";
import { runRemoval } from "../brokers/engine.js";
import { BrokerThrottler, orderAdaptersForSpacing } from "../brokers/throttler.js";
import { isDue } from "./scheduler.js";
import { JsonlRunLogger } from "../logging/run-logger.js";

export interface RunScheduledChecksOptions {
  store: PeopleStore;
  adapters: BrokerAdapter[];
  page: Page;
  /** Same meaning as RunRemovalOptions.dryRun — passed straight through. */
  dryRun: boolean;
  /**
   * Same meaning as RunRemovalOptions.allowPaywallBypass — passed straight
   * through. Defaults to false (undefined is treated the same as false).
   * Callers (e.g. the CLI) should source this from
   * readAllowPaywallBypassFromEnv() so the setting stays a single global
   * toggle rather than something set differently per scheduled run.
   */
  allowPaywallBypass?: boolean;
  /** Injectable clock for deterministic tests; defaults to the real time. */
  now?: Date;
  /**
   * Optional run-log sink. When omitted, results are still applied to
   * PersonRecord.brokerRunHistory and persisted via store.save(), but no
   * JSONL audit entry is written — callers that want the debug/audit trail
   * (see logging/run-logger.ts) should pass one pointed at a per-household
   * log file.
   */
  logger?: JsonlRunLogger;
  /** Optional shared broker throttler / rate-limit cooldown circuit breaker. */
  throttler?: BrokerThrottler;
}

export interface RunScheduledChecksSummary {
  ranCount: number;
  skippedCount: number;
  errorCount: number;
}

/**
 * Iterate every (person, adapter) pair in the household, run runRemoval()
 * for every pair that isDue() says is due, update each person's
 * brokerRunHistory rollup, persist the household once at the end, and
 * (if a logger is provided) append a non-PII audit entry per run.
 *
 * This is the function a scheduled job (cron/Task Scheduler invoking the
 * CLI, or a future daemon) calls on a recurring cadence — see
 * docs/SCHEDULING.md for the recommended cadence and setup. It deliberately
 * does NOT decide the cadence itself beyond consulting isDue() — the
 * caller's job scheduler decides how OFTEN this function is invoked (e.g.
 * daily), and isDue() decides which pairs actually need work on a given
 * invocation, so running this daily is safe and just becomes a no-op for
 * everything not yet due.
 *
 * A failure in one (person, broker) pair (network error, adapter throwing,
 * etc.) does not stop the rest — see the "continues running remaining
 * pairs even when one adapter throws" test. Each pair's own error, if any,
 * is captured in that pair's logged/rolled-up outcome, not swallowed
 * silently and not allowed to abort the whole run.
 */
export async function runScheduledChecks(
  options: RunScheduledChecksOptions,
): Promise<RunScheduledChecksSummary> {
  const { store, adapters, page, dryRun, allowPaywallBypass, logger } = options;
  const now = options.now ?? new Date();

  const household = await store.load();
  const orderedAdapters = orderAdaptersForSpacing(adapters);
  const throttler =
    options.throttler ??
    new BrokerThrottler(resolveEffectiveSettings(household.settings).brokerThrottle);
  const historyUpdates = new Map<
    string,
    Map<string, { lastRunAt: string; lastStatus: "submitted" | "confirmed" | "no_match_found" | "dry_run_match_found" | "requires_manual_verification" | "failed" }>
  >();
  let ranCount = 0;
  let skippedCount = 0;
  let errorCount = 0;

  for (const person of household.people) {
    for (const adapter of orderedAdapters) {
      if (!isDue(person, adapter.brokerId, now)) {
        skippedCount++;
        continue;
      }

      ranCount++;
      const profile = personToPiiProfile(person, household);

      try {
        const result = await runRemoval(adapter, page, profile, {
          dryRun,
          allowPaywallBypass,
          dismissedCandidates: person.dismissedCandidates,
          throttler,
        });

        if (result.status === "failed") {
          errorCount++;
        }

        const personMap = historyUpdates.get(person.id) ?? new Map();
        personMap.set(adapter.brokerId, {
          lastRunAt: result.timestamp,
          lastStatus: result.status,
        });
        historyUpdates.set(person.id, personMap);

        if (logger) {
          try {
            await logger.record({ personId: person.id, result });
          } catch {
            // Audit log failure must not misclassify a completed broker action or abort remaining pairs.
          }
        }
      } catch (err) {
        // Defense in depth: runRemoval() itself already catches
        // search()/optOut() throwing and returns a "failed" RemovalResult
        // (see engine.ts) — this branch only fires for a genuinely
        // unexpected failure outside that contract (e.g. a bug in this
        // function itself), and must still not abort the remaining pairs.
        errorCount++;
        const timestamp = new Date().toISOString();
        const personMap = historyUpdates.get(person.id) ?? new Map();
        personMap.set(adapter.brokerId, {
          lastRunAt: timestamp,
          lastStatus: "failed",
        });
        historyUpdates.set(person.id, personMap);

        if (logger) {
          try {
            await logger.record({
              personId: person.id,
              result: {
                broker: adapter.brokerId,
                status: "failed",
                timestamp,
                evidence: {},
                error: err instanceof Error ? err.message : String(err),
              },
            });
          } catch {
            // Ignore secondary audit-log failure so remaining scheduled pairs still run.
          }
        }
      }
    }
  }

  // Reload the latest household right before saving and merge only the updated
  // brokerRunHistory rollups so concurrent edits made mid-run survive intact.
  const fresh = await store.load();
  for (const [personId, brokerUpdates] of historyUpdates.entries()) {
    const freshPerson = fresh.people.find((p) => p.id === personId);
    if (!freshPerson) continue;
    for (const [brokerId, update] of brokerUpdates.entries()) {
      freshPerson.brokerRunHistory[brokerId] = {
        ...freshPerson.brokerRunHistory[brokerId],
        lastRunAt: update.lastRunAt,
        lastStatus: update.lastStatus,
      };
    }
  }
  await store.save(fresh);

  return { ranCount, skippedCount, errorCount };
}
