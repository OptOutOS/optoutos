import type { Household, PrivacyShieldEntry } from "../people/types.js";

export type PrivacyShieldCategory =
  | "credit_freeze"
  | "prescreened_offers"
  | "telemarketing_mail"
  | "specialty_bureaus"
  | "government_portals";

export interface PrivacyShieldModule {
  id: string;
  category: PrivacyShieldCategory;
  title: string;
  summary: string;
  officialUrl: string;
  estimatedMinutes: number;
  cost: "free";
  /** Optional US state scope (e.g. "CA" for California DROP). */
  stateScope?: string;
  recommendedReviewDays?: number;
}

export interface PrivacyShieldModuleWithStatus extends PrivacyShieldModule {
  completed: boolean;
  completedAt: string | null;
  notes: string | null;
  nextReviewAt: string | null;
}

export interface PrivacyShieldSummary {
  totalModules: number;
  completedCount: number;
  completionPct: number;
  modules: PrivacyShieldModuleWithStatus[];
}

/**
 * Clean-room curated catalog of official, free, HTTPS-only non-broker privacy
 * defenses that complement people-search data broker removals.
 */
export const PRIVACY_SHIELD_MODULES: readonly PrivacyShieldModule[] = [
  {
    id: "freeze-equifax",
    category: "credit_freeze",
    title: "Equifax Credit Security Freeze",
    summary:
      "Freeze your Equifax credit file for free under federal law (15 U.S.C. § 1681c-1) to block unauthorized new-account credit inquiries.",
    officialUrl: "https://www.equifax.com/personal/credit-report-services/credit-freeze/",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "freeze-experian",
    category: "credit_freeze",
    title: "Experian Credit Security Freeze",
    summary:
      "Place a free federal security freeze on your Experian credit file and save your PIN/account recovery details in your password manager.",
    officialUrl: "https://www.experian.com/freeze/center.html",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "freeze-transunion",
    category: "credit_freeze",
    title: "TransUnion Credit Security Freeze",
    summary:
      "Place a free federal security freeze on your TransUnion credit file (distinct from paid 'Credit Lock' upsells).",
    officialUrl: "https://www.transunion.com/credit-freeze",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "freeze-innovis",
    category: "credit_freeze",
    title: "Innovis Credit Security Freeze",
    summary:
      "Freeze the fourth US consumer credit bureau (Innovis), often missed by basic checklists.",
    officialUrl: "https://www.innovis.com/personal/securityFreeze",
    estimatedMinutes: 4,
    cost: "free",
  },
  {
    id: "freeze-chexsystems",
    category: "credit_freeze",
    title: "ChexSystems Banking Security Freeze",
    summary:
      "Freeze your ChexSystems deposit-account consumer file to prevent fraudulent checking and savings accounts.",
    officialUrl: "https://www.chexsystems.com/security-freeze/place-freeze",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "optout-prescreen",
    category: "prescreened_offers",
    title: "OptOutPrescreen (Credit & Insurance Offers)",
    summary:
      "Official joint consumer bureau portal to stop firm credit card and insurance mailings for 5 years (online) or permanently (mail).",
    officialUrl: "https://www.optoutprescreen.com/",
    estimatedMinutes: 3,
    cost: "free",
    recommendedReviewDays: 1825,
  },
  {
    id: "ftc-do-not-call",
    category: "telemarketing_mail",
    title: "FTC National Do Not Call Registry",
    summary:
      "Register household phone numbers with the official US FTC National Do Not Call Registry (never expires once verified).",
    officialUrl: "https://www.donotcall.gov/",
    estimatedMinutes: 2,
    cost: "free",
  },
  {
    id: "lexisnexis-optout",
    category: "specialty_bureaus",
    title: "LexisNexis Consumer Opt-Out & Suppression",
    summary:
      "Submit a consumer suppression / state privacy opt-out directly to LexisNexis Risk Solutions (major aggregator feeding insurers and background sites).",
    officialUrl: "https://optout.lexisnexis.com/",
    estimatedMinutes: 6,
    cost: "free",
    recommendedReviewDays: 365,
  },
  {
    id: "california-drop",
    category: "government_portals",
    title: "California Delete Act DROP Portal",
    summary:
      "California residents can file a single statutory deletion request covering all registered California data brokers via the CPPA DROP platform.",
    officialUrl: "https://consumer.drop.privacy.ca.gov/",
    estimatedMinutes: 5,
    cost: "free",
    stateScope: "CA",
    recommendedReviewDays: 180,
  },
  {
    id: "ftc-identitytheft-playbook",
    category: "government_portals",
    title: "FTC IdentityTheft.gov Recovery Bookmark",
    summary:
      "Bookmark the official US FTC identity theft reporting and recovery-plan portal for immediate action if a breach or fraudulent account occurs.",
    officialUrl: "https://www.identitytheft.gov/",
    estimatedMinutes: 2,
    cost: "free",
  },
];

const MODULE_BY_ID = new Map<string, PrivacyShieldModule>(
  PRIVACY_SHIELD_MODULES.map((m) => [m.id, m]),
);

export function getPrivacyShieldModule(moduleId: string): PrivacyShieldModule | undefined {
  return MODULE_BY_ID.get(moduleId);
}

export function summarizePrivacyShield(
  household: Household,
  options?: { includeOutOfState?: boolean },
): PrivacyShieldSummary {
  const hasCaliforniaResident = household.people.some((person) =>
    person.addresses.some((addr) => addr.state.trim().toUpperCase() === "CA"),
  );
  const includeOutOfState = options?.includeOutOfState ?? false;
  const progress = household.privacyShieldProgress ?? {};

  const applicable = PRIVACY_SHIELD_MODULES.filter(
    (mod) =>
      includeOutOfState ||
      !mod.stateScope ||
      (mod.stateScope === "CA" && hasCaliforniaResident),
  );

  const modules: PrivacyShieldModuleWithStatus[] = applicable.map((mod) => {
    const entry = progress[mod.id];
    return {
      ...mod,
      completed: Boolean(entry),
      completedAt: entry?.completedAt ?? null,
      notes: entry?.notes ?? null,
      nextReviewAt: entry?.nextReviewAt ?? null,
    };
  });

  const completedCount = modules.filter((m) => m.completed).length;
  const totalModules = modules.length;
  const completionPct =
    totalModules === 0 ? 100 : Math.round((completedCount / totalModules) * 100);

  return {
    totalModules,
    completedCount,
    completionPct,
    modules,
  };
}

export function setPrivacyShieldModuleStatus(
  household: Household,
  moduleId: string,
  input: { completed: boolean; notes?: string; now?: Date },
): PrivacyShieldEntry | null {
  const mod = getPrivacyShieldModule(moduleId);
  if (!mod) {
    throw new Error(`Unknown Privacy Shield module: ${moduleId}`);
  }
  const progress = { ...(household.privacyShieldProgress ?? {}) };
  if (!input.completed) {
    delete progress[moduleId];
    household.privacyShieldProgress = progress;
    return null;
  }

  const now = input.now ?? new Date();
  const nextReviewAt = mod.recommendedReviewDays
    ? new Date(now.getTime() + mod.recommendedReviewDays * 86_400_000).toISOString()
    : undefined;

  const entry: PrivacyShieldEntry = {
    completedAt: now.toISOString(),
    ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 240) } : {}),
    ...(nextReviewAt ? { nextReviewAt } : {}),
  };
  progress[moduleId] = entry;
  household.privacyShieldProgress = progress;
  return entry;
}
