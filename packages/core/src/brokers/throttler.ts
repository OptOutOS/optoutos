import { SearchBlockedError, type BrokerAdapter, type RemovalResult } from "./types.js";

/** Default minimum gap between consecutive requests to the same broker or shared-owner family. */
export const DEFAULT_BROKER_MIN_DELAY_MS = 10_000;
/** Default random jitter window added on top of minDelayMs (10-18s total gap). */
export const DEFAULT_BROKER_JITTER_MS = 8_000;
/** Default initial cooldown after WAF_RATE_LIMITED / HTTP 429 / "Too many requests". */
export const DEFAULT_RATE_LIMIT_COOLDOWN_MINUTES = 30;
/** Hard cap for exponential backoff on repeated rate-limit hits (30m -> 60m -> 120m). */
export const MAX_RATE_LIMIT_COOLDOWN_MINUTES = 120;

const RATE_LIMIT_TEXT_RE = /\btoo many requests\b|\bhttp\s*429\b|\brate[\s_-]*limit(?:ed|ing)?\b|\bunusual activity\b/i;

/**
 * Explicit family map for verified shared-owner / shared-WAF broker groups so
 * hitting one broker paces and cools down its sibling even when called via
 * lightweight stubs.
 */
const KNOWN_BROKER_FAMILIES: Record<string, string> = {
  spokeo: "family:spokeo",
  thatsthem: "family:spokeo",
  usphonebook: "family:mtalley",
  advancedbackgroundchecks: "family:mtalley",
  intelius: "family:peopleconnect",
  truthfinder: "family:peopleconnect",
  instantcheckmate: "family:peopleconnect",
};

function slugifyFamily(name: string): string {
  const replaced = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  let start = 0;
  let end = replaced.length;
  while (start < end && replaced.charCodeAt(start) === 45) start += 1;
  while (end > start && replaced.charCodeAt(end - 1) === 45) end -= 1;
  return replaced.slice(start, end);
}

/**
 * Resolves the throttle/cooldown bucket for a broker adapter. Brokers sharing
 * a legal owner or WAF/portal family share one bucket so Abrogare never hammers
 * Spokeo + That'sThem or USPhonebook + Advanced Background Checks back-to-back.
 */
export function resolveThrottleFamilyKey(adapter: Pick<BrokerAdapter, "brokerId" | "sharedPortalFamily" | "legalEntityName">): string {
  const known = KNOWN_BROKER_FAMILIES[adapter.brokerId];
  if (known) return known;

  const portalName = adapter.sharedPortalFamily?.portalName?.trim();
  if (portalName) {
    const slug = slugifyFamily(portalName);
    if (slug) return `family:${slug}`;
  }

  const legal = adapter.legalEntityName?.trim();
  if (legal) {
    const slug = slugifyFamily(legal);
    if (slug) return `family:${slug}`;
  }

  return `broker:${adapter.brokerId}`;
}

/**
 * Reorders adapters via greedy round-robin across throttle families so
 * same-family brokers (e.g., Spokeo + That'sThem, USPhonebook + ABC) are
 * maximally separated within a pass, while preserving the exact input order
 * whenever adapters belong to distinct families.
 */
export function orderAdaptersForSpacing<T extends Pick<BrokerAdapter, "brokerId" | "sharedPortalFamily" | "legalEntityName">>(
  adapters: readonly T[],
): T[] {
  if (adapters.length <= 2) return [...adapters];

  const bucketOrder: string[] = [];
  const buckets = new Map<string, T[]>();
  for (const adapter of adapters) {
    const key = resolveThrottleFamilyKey(adapter);
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
      bucketOrder.push(key);
    }
    list.push(adapter);
  }

  // Fast path: all distinct families -> preserve exact caller order
  if (bucketOrder.length === adapters.length) {
    return [...adapters];
  }

  const result: T[] = [];
  let remaining = adapters.length;
  while (remaining > 0) {
    for (const key of bucketOrder) {
      const list = buckets.get(key);
      if (list && list.length > 0) {
        result.push(list.shift()!);
        remaining--;
      }
    }
  }
  return result;
}

/**
 * Returns true when an error or RemovalResult indicates upstream rate limiting
 * (HTTP 429, WAF_RATE_LIMITED, or explicit "Too many requests" / unusual
 * activity text). Never treats our own `RATE_LIMIT_COOLDOWN` as a new hit.
 */
export function isRateLimitOutcome(outcome: unknown): boolean {
  if (outcome instanceof SearchBlockedError) {
    if (outcome.code === "RATE_LIMIT_COOLDOWN") return false;
    if (outcome.code === "WAF_RATE_LIMITED" || outcome.code === "RATE_LIMITED") return true;
    return RATE_LIMIT_TEXT_RE.test(outcome.reason);
  }

  if (outcome && typeof outcome === "object" && "evidence" in outcome) {
    const res = outcome as Partial<RemovalResult>;
    const evidence = res.evidence as Record<string, unknown> | undefined;
    const blockedCode = typeof evidence?.blockedCode === "string" ? evidence.blockedCode : "";
    if (blockedCode === "RATE_LIMIT_COOLDOWN") return false;
    if (blockedCode === "WAF_RATE_LIMITED" || blockedCode === "RATE_LIMITED") return true;
    const reason = typeof evidence?.reason === "string" ? evidence.reason : "";
    if (reason && RATE_LIMIT_TEXT_RE.test(reason)) return true;
    if (typeof res.error === "string" && RATE_LIMIT_TEXT_RE.test(res.error)) return true;
  }

  return false;
}

export interface BrokerThrottleConfig {
  minDelayMs: number;
  jitterMs: number;
  cooldownMinutes: number;
  maxCooldownMinutes?: number;
}

export interface BrokerThrottlerOptions extends Partial<BrokerThrottleConfig> {
  now?: () => number;
  random?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export interface ActiveCooldownInfo {
  familyKey: string;
  brokerId: string;
  untilIso: string;
  remainingSeconds: number;
  strikes: number;
}

interface FamilyCooldownState {
  brokerId: string;
  untilMs: number;
  strikes: number;
}

function defaultAbortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(new Error("Broker throttle wait aborted."));
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Broker throttle wait aborted."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Shared per-broker and per-family request pacer and rate-limit circuit
 * breaker. Keeps zero PII (only family keys, broker IDs, and timestamps).
 */
export class BrokerThrottler {
  private minDelayMs: number;
  private jitterMs: number;
  private cooldownMinutes: number;
  private maxCooldownMinutes: number;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private readonly sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;

  private readonly lastRequestAt = new Map<string, number>();
  private readonly cooldowns = new Map<string, FamilyCooldownState>();

  constructor(options: BrokerThrottlerOptions = {}) {
    this.minDelayMs = Math.max(0, options.minDelayMs ?? DEFAULT_BROKER_MIN_DELAY_MS);
    this.jitterMs = Math.max(0, options.jitterMs ?? DEFAULT_BROKER_JITTER_MS);
    this.cooldownMinutes = Math.max(0, options.cooldownMinutes ?? DEFAULT_RATE_LIMIT_COOLDOWN_MINUTES);
    this.maxCooldownMinutes = Math.max(
      this.cooldownMinutes,
      options.maxCooldownMinutes ?? MAX_RATE_LIMIT_COOLDOWN_MINUTES,
    );
    this.nowFn = options.now ?? (() => Date.now());
    this.randomFn = options.random ?? (() => Math.random());
    this.sleepFn = options.sleep ?? defaultAbortableSleep;
  }

  updateConfig(config: Partial<BrokerThrottleConfig>): void {
    if (config.minDelayMs !== undefined) {
      this.minDelayMs = Math.max(0, config.minDelayMs);
    }
    if (config.jitterMs !== undefined) {
      this.jitterMs = Math.max(0, config.jitterMs);
    }
    if (config.cooldownMinutes !== undefined) {
      this.cooldownMinutes = Math.max(0, config.cooldownMinutes);
      this.maxCooldownMinutes = Math.max(this.cooldownMinutes, MAX_RATE_LIMIT_COOLDOWN_MINUTES);
    }
    if (config.maxCooldownMinutes !== undefined) {
      this.maxCooldownMinutes = Math.max(this.cooldownMinutes, config.maxCooldownMinutes);
    }
  }

  getConfig(): Required<BrokerThrottleConfig> {
    return {
      minDelayMs: this.minDelayMs,
      jitterMs: this.jitterMs,
      cooldownMinutes: this.cooldownMinutes,
      maxCooldownMinutes: this.maxCooldownMinutes,
    };
  }

  checkCooldown(
    adapter: Pick<BrokerAdapter, "brokerId" | "sharedPortalFamily" | "legalEntityName">,
  ): { active: boolean; familyKey: string; untilIso?: string; remainingMs?: number; strikes: number } {
    const familyKey = resolveThrottleFamilyKey(adapter);
    const entry = this.cooldowns.get(familyKey);
    if (!entry) {
      return { active: false, familyKey, strikes: 0 };
    }
    const remainingMs = entry.untilMs - this.nowFn();
    if (remainingMs <= 0) {
      return { active: false, familyKey, strikes: entry.strikes };
    }
    return {
      active: true,
      familyKey,
      untilIso: new Date(entry.untilMs).toISOString(),
      remainingMs,
      strikes: entry.strikes,
    };
  }

  /**
   * Enforces active cooldown (failing closed with zero PII sent) and paces
   * requests to the same broker or shared-owner family using jittered delay.
   */
  async beforeRequest(
    adapter: Pick<BrokerAdapter, "brokerId" | "brokerName" | "searchUrl" | "sharedPortalFamily" | "legalEntityName">,
    signal?: AbortSignal,
  ): Promise<void> {
    if (signal?.aborted) {
      throw new Error("Broker throttle wait aborted.");
    }

    const status = this.checkCooldown(adapter);
    if (status.active && status.untilIso && status.remainingMs !== undefined) {
      const waitMinutes = Math.max(1, Math.ceil(status.remainingMs / 60_000));
      throw new SearchBlockedError(
        "RATE_LIMIT_COOLDOWN",
        `${adapter.brokerName} is in automatic rate-limit cooldown until ${status.untilIso} (~${waitMinutes} min remaining) to avoid extending an IP/WAF block — did not send PII.`,
        { transport: "none", targetUrl: adapter.searchUrl },
      );
    }

    const prevAt = this.lastRequestAt.get(status.familyKey);
    if (prevAt !== undefined && (this.minDelayMs > 0 || this.jitterMs > 0)) {
      const jitter = this.jitterMs > 0 ? Math.floor(this.randomFn() * this.jitterMs) : 0;
      const targetGapMs = this.minDelayMs + jitter;
      const elapsedMs = Math.max(0, this.nowFn() - prevAt);
      const waitMs = targetGapMs - elapsedMs;
      if (waitMs > 0) {
        await this.sleepFn(waitMs, signal);
      }
    }

    this.lastRequestAt.set(status.familyKey, this.nowFn());
  }

  /**
   * Records the outcome of a broker request. Rate-limit responses trip or
   * escalate the family cooldown exponentially; healthy outcomes reset strikes.
   */
  recordOutcome(
    adapter: Pick<BrokerAdapter, "brokerId" | "sharedPortalFamily" | "legalEntityName">,
    outcome: unknown,
  ): void {
    const familyKey = resolveThrottleFamilyKey(adapter);

    // Never let our own cooldown error inflate strikes or modify lastRequestAt.
    if (outcome instanceof SearchBlockedError && outcome.code === "RATE_LIMIT_COOLDOWN") {
      return;
    }
    if (
      outcome &&
      typeof outcome === "object" &&
      "evidence" in outcome &&
      (outcome as Partial<RemovalResult>).evidence?.blockedCode === "RATE_LIMIT_COOLDOWN"
    ) {
      return;
    }

    const nowMs = this.nowFn();
    this.lastRequestAt.set(familyKey, nowMs);

    if (isRateLimitOutcome(outcome)) {
      if (this.cooldownMinutes <= 0) return;
      const prev = this.cooldowns.get(familyKey);
      const strikes = (prev?.strikes ?? 0) + 1;
      const backoffMinutes = Math.min(
        this.maxCooldownMinutes,
        this.cooldownMinutes * Math.pow(2, strikes - 1),
      );
      this.cooldowns.set(familyKey, {
        brokerId: adapter.brokerId,
        untilMs: nowMs + backoffMinutes * 60_000,
        strikes,
      });
      return;
    }

    // Non-rate-limited completion clears prior strike history so future single
    // rate-limit events start back at the base cooldown.
    this.cooldowns.delete(familyKey);
  }

  /** Returns all currently active cooldowns (non-PII, safe for status APIs and UI). */
  getActiveCooldowns(): ActiveCooldownInfo[] {
    const nowMs = this.nowFn();
    const out: ActiveCooldownInfo[] = [];
    for (const [familyKey, state] of this.cooldowns.entries()) {
      const remainingMs = state.untilMs - nowMs;
      if (remainingMs > 0) {
        out.push({
          familyKey,
          brokerId: state.brokerId,
          untilIso: new Date(state.untilMs).toISOString(),
          remainingSeconds: Math.ceil(remainingMs / 1000),
          strikes: state.strikes,
        });
      }
    }
    return out;
  }

  /** Clears one or all active cooldowns (e.g., after rotating VPN exit IP). */
  clearCooldowns(familyKey?: string): void {
    if (familyKey) {
      this.cooldowns.delete(familyKey);
    } else {
      this.cooldowns.clear();
    }
  }
}
