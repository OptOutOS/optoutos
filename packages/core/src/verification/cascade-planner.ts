import { listBrokerAdapters } from "../brokers/registry.js";
import type { BrokerAdapter } from "../brokers/types.js";
import { isBrokerExcluded } from "../people/catalog-commands.js";
import type { BrokerVerificationState, Household, PersonRecord } from "../people/types.js";

export interface CascadeSisterTarget {
  brokerId: string;
  brokerName: string;
  currentVerificationState: BrokerVerificationState | null;
  eligibleForCascadeUpdate: boolean;
  skipReason?: string;
}

export interface CascadeSuppressionPlan {
  sourceBrokerId: string;
  sourceBrokerName: string;
  portalName: string | null;
  portalUrl: string | null;
  coveredSisters: CascadeSisterTarget[];
  eligibleCount: number;
  excludedByUserCount: number;
}

export interface ApplyCascadeResult {
  plan: CascadeSuppressionPlan;
  updatedBrokerIds: string[];
  skippedBrokerIds: string[];
}

/** Stronger verification states that cascade propagation MUST NOT overwrite. */
const PROTECTED_STATES: ReadonlySet<BrokerVerificationState> = new Set([
  "verified_gone",
  "reappeared",
  "still_listed",
]);

function normalizePortalKey(portalName: string): string {
  return portalName.trim().toLowerCase();
}

/**
 * Inspects verified `sharedPortalFamily` metadata across Tier A adapters to
 * plan parent-company cascade suppression coverage when a user submits or
 * completes removal on one brand inside a shared suppression portal family.
 */
export function planCascadeSuppression(
  household: Household,
  person: PersonRecord,
  sourceBrokerId: string,
  adapters: readonly BrokerAdapter[] = listBrokerAdapters(),
): CascadeSuppressionPlan {
  const source = adapters.find((adapter) => adapter.brokerId === sourceBrokerId);
  if (!source) {
    throw new Error(`Unknown Tier A broker: ${sourceBrokerId}`);
  }

  const family = source.sharedPortalFamily;
  if (!family) {
    return {
      sourceBrokerId: source.brokerId,
      sourceBrokerName: source.brokerName,
      portalName: null,
      portalUrl: null,
      coveredSisters: [],
      eligibleCount: 0,
      excludedByUserCount: 0,
    };
  }

  const familyKey = normalizePortalKey(family.portalName);
  const coveredSisters: CascadeSisterTarget[] = [];
  let excludedByUserCount = 0;

  for (const candidate of adapters) {
    if (candidate.brokerId === source.brokerId) continue;
    if (!candidate.sharedPortalFamily) continue;
    if (normalizePortalKey(candidate.sharedPortalFamily.portalName) !== familyKey) continue;

    if (isBrokerExcluded(household, candidate.brokerId)) {
      excludedByUserCount += 1;
      continue;
    }

    const existing = person.brokerRunHistory[candidate.brokerId]?.verification;
    const currentState = existing?.state ?? null;

    if (currentState && PROTECTED_STATES.has(currentState)) {
      coveredSisters.push({
        brokerId: candidate.brokerId,
        brokerName: candidate.brokerName,
        currentVerificationState: currentState,
        eligibleForCascadeUpdate: false,
        skipReason: `Already has stronger verification state "${currentState}".`,
      });
      continue;
    }

    coveredSisters.push({
      brokerId: candidate.brokerId,
      brokerName: candidate.brokerName,
      currentVerificationState: currentState,
      eligibleForCascadeUpdate: true,
    });
  }

  coveredSisters.sort((a, b) => a.brokerId.localeCompare(b.brokerId));

  return {
    sourceBrokerId: source.brokerId,
    sourceBrokerName: source.brokerName,
    portalName: family.portalName,
    portalUrl: family.portalUrl ?? null,
    coveredSisters,
    eligibleCount: coveredSisters.filter((s) => s.eligibleForCascadeUpdate).length,
    excludedByUserCount,
  };
}

/**
 * Applies cascade suppression metadata (`verification.state = "cascade_covered"`)
 * onto eligible sister brokers in `person.brokerRunHistory` without mutating
 * brokers that already have stronger independent verification states
 * (`verified_gone`, `reappeared`, `still_listed`). Each sister broker remains
 * independently verifiable on future re-scans.
 */
export function applyCascadeSuppression(
  household: Household,
  person: PersonRecord,
  sourceBrokerId: string,
  options?: {
    adapters?: readonly BrokerAdapter[];
    now?: Date;
    dryRun?: boolean;
  },
): ApplyCascadeResult {
  const plan = planCascadeSuppression(household, person, sourceBrokerId, options?.adapters);
  const nowIso = (options?.now ?? new Date()).toISOString();
  const dryRun = options?.dryRun ?? false;

  const updatedBrokerIds: string[] = [];
  const skippedBrokerIds: string[] = [];

  for (const sister of plan.coveredSisters) {
    if (!sister.eligibleForCascadeUpdate) {
      skippedBrokerIds.push(sister.brokerId);
      continue;
    }
    updatedBrokerIds.push(sister.brokerId);
    if (!dryRun) {
      const prev = person.brokerRunHistory[sister.brokerId];
      person.brokerRunHistory[sister.brokerId] = {
        lastRunAt: prev?.lastRunAt ?? nowIso,
        lastStatus: prev?.lastStatus ?? "submitted",
        ...(prev?.emailRequest ? { emailRequest: prev.emailRequest } : {}),
        verification: {
          state: "cascade_covered",
          verifiedAt: nowIso,
          verificationCount: prev?.verification?.verificationCount ?? 0,
          reappearanceCount: prev?.verification?.reappearanceCount ?? 0,
          cascadeSourceBrokerId: plan.sourceBrokerId,
          ...(plan.portalName ? { cascadePortalName: plan.portalName } : {}),
        },
      };
    }
  }

  return {
    plan,
    updatedBrokerIds,
    skippedBrokerIds,
  };
}
