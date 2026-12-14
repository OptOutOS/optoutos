import type { Page } from "playwright";
import type { PeopleStore } from "../people/store.js";
import { personToPiiProfile } from "../people/person-commands.js";
import type { BrokerAdapter, RemovalResult } from "./types.js";
import type { MatchScoreResult } from "./matching.js";
import { runRemoval } from "./engine.js";
import { isDue } from "../scheduling/scheduler.js";
import type { JsonlRunLogger } from "../logging/run-logger.js";

export type BrokerRunResult = RemovalResult & { matchDetails?: MatchScoreResult };

export interface BrokerRunProgressEvent {
  brokerId: string;
  brokerName: string;
  index: number;
  total: number;
  phase: "starting" | "completed" | "skipped";
  result?: BrokerRunResult;
}

export interface RunBrokersForPersonOptions {
  store: PeopleStore;
  personId: string;
  adapters: BrokerAdapter[];
  page: Page;
  /**
   * Defaults to true (search-only / dry-run). Callers must pass dryRun:false
   * explicitly to allow optOut() submission after a confirmed local match.
   */
  dryRun?: boolean;
  /** When true, skips brokers whose recheck interval has not yet elapsed. */
  dueOnly?: boolean;
  /** Passed straight through to runRemoval(); defaults to false. */
  allowPaywallBypass?: boolean;
  /** Optional explicit user-approved candidateId to target when dryRun:false. */
  candidateId?: string;
  /** Injectable clock for deterministic tests; defaults to now. */
  now?: Date;
  /** Optional non-PII JSONL audit log sink. */
  logger?: JsonlRunLogger;
  /** Optional progress hook for UI/CLI streaming feedback. */
  onProgress?: (event: BrokerRunProgressEvent) => void;
}

export interface RunBrokersForPersonSummary {
  personId: string;
  dryRun: boolean;
  results: BrokerRunResult[];
  skippedBrokers: string[];
  ranCount: number;
  skippedCount: number;
  errorCount: number;
}

/**
 * Runs one or more broker adapters for a single household member through the
 * mandatory runRemoval() privacy-minimization gate, updates that person's
 * brokerRunHistory rollup in the encrypted store, and optionally appends to
 * the non-PII JSONL run logger.
 *
 * Shared engine helper used by apps/web (issue #15 run control) and any
 * future surface — keeps all run orchestration inside packages/core.
 */
export async function runBrokersForPerson(
  options: RunBrokersForPersonOptions,
): Promise<RunBrokersForPersonSummary> {
  const {
    store,
    personId,
    adapters,
    page,
    dryRun = true,
    dueOnly = false,
    allowPaywallBypass = false,
    candidateId,
    logger,
    onProgress,
  } = options;
  const now = options.now ?? new Date();

  const household = await store.load();
  const person = household.people.find((p) => p.id === personId);
  if (!person) {
    throw new Error(`Person not found: ${personId}`);
  }

  const profile = personToPiiProfile(person, household);
  const results: BrokerRunResult[] = [];
  const skippedBrokers: string[] = [];
  let ranCount = 0;
  let skippedCount = 0;
  let errorCount = 0;

  for (let i = 0; i < adapters.length; i++) {
    const adapter = adapters[i];
    if (dueOnly && !isDue(person, adapter.brokerId, now)) {
      skippedCount++;
      skippedBrokers.push(adapter.brokerId);
      onProgress?.({
        brokerId: adapter.brokerId,
        brokerName: adapter.brokerName,
        index: i,
        total: adapters.length,
        phase: "skipped",
      });
      continue;
    }

    onProgress?.({
      brokerId: adapter.brokerId,
      brokerName: adapter.brokerName,
      index: i,
      total: adapters.length,
      phase: "starting",
    });

    ranCount++;
    let result: BrokerRunResult;
    try {
      result = await runRemoval(adapter, page, profile, {
        dryRun,
        allowPaywallBypass,
        candidateId,
        dismissedCandidates: person.dismissedCandidates,
      });
    } catch (err) {
      result = {
        broker: adapter.brokerId,
        status: "failed",
        timestamp: new Date().toISOString(),
        evidence: {},
        error: err instanceof Error ? err.message : String(err),
      };
    }

    if (result.status === "failed") {
      errorCount++;
    }

    person.brokerRunHistory[adapter.brokerId] = {
      ...person.brokerRunHistory[adapter.brokerId],
      lastRunAt: result.timestamp,
      lastStatus: result.status,
    };
    results.push(result);

    if (logger) {
      try {
        await logger.record({ personId: person.id, result });
      } catch {
        // Audit log failure must not drop persisted broker outcomes or abort remaining brokers.
      }
    }

    onProgress?.({
      brokerId: adapter.brokerId,
      brokerName: adapter.brokerName,
      index: i,
      total: adapters.length,
      phase: "completed",
      result,
    });
  }

  if (ranCount > 0) {
    await store.save(household);
  }

  return {
    personId,
    dryRun,
    results,
    skippedBrokers,
    ranCount,
    skippedCount,
    errorCount,
  };
}
