import type { Household } from "../people/types.js";
import { summarizePrivacyShield } from "./privacy-shield.js";

export type OnboardingStepId =
  | "add_household_profile"
  | "california_drop"
  | "configure_email_transport"
  | "run_initial_scan"
  | "complete_privacy_shield"
  | "export_encrypted_backup"
  | "schedule_rechecks";

export interface OnboardingStep {
  id: OnboardingStepId;
  title: string;
  description: string;
  completed: boolean;
  priority: "required" | "recommended" | "optional";
  estimatedMinutes: number;
  actionHint: string;
}

export interface OnboardingPlan {
  detectedStates: string[];
  hasCaliforniaResident: boolean;
  totalSteps: number;
  completedSteps: number;
  completionPct: number;
  estimatedMinutesRemaining: number;
  nextRecommendedStep: OnboardingStep | null;
  steps: OnboardingStep[];
}

/**
 * Computes a deterministic, state-first guided onboarding plan from the
 * household's current encrypted vault state (profiles, CA DROP eligibility,
 * email automation config, initial Tier A scan coverage, Privacy Shield
 * freezes, encrypted backup hygiene, and recurring check-ins).
 */
export function buildOnboardingPlan(household: Household): OnboardingPlan {
  const stateSet = new Set<string>();
  for (const person of household.people) {
    for (const addr of person.addresses) {
      const code = addr.state.trim().toUpperCase();
      if (code) stateSet.add(code);
    }
  }
  const detectedStates = [...stateSet].sort((a, b) => a.localeCompare(b));
  const hasCaliforniaResident = stateSet.has("CA");

  const hasProfiles = household.people.length > 0;
  const emailSettings = household.settings?.emailTransport;
  const hasEmailConfigured = Boolean(
    emailSettings?.smtpHost && emailSettings?.username && emailSettings?.fromAddress,
  );
  const hasAnyBrokerRun = household.people.some(
    (person) => Object.keys(person.brokerRunHistory).length > 0,
  );
  const hasDropCompleted =
    Boolean(household.privacyShieldProgress?.["california-drop"]) ||
    household.people.some((person) => Boolean(person.dropTracking?.submittedAt));
  const shieldSummary = summarizePrivacyShield(household);
  const hasBackup = Boolean(household.lastBackupAt);
  const schedulerEnabled = household.settings?.scheduler?.enabled === true;

  const steps: OnboardingStep[] = [
    {
      id: "add_household_profile",
      title: "Add your household profile",
      description:
        "Add yourself and any family members you manage (with current city/state) so Abrogare can detect your state privacy rights and score matches locally.",
      completed: hasProfiles,
      priority: "required",
      estimatedMinutes: 2,
      actionHint: "Open People & Vault → Add Person",
    },
  ];

  if (hasCaliforniaResident) {
    steps.push({
      id: "california_drop",
      title: "Submit 1-click California Delete Act (DROP) deletion",
      description:
        "As a California resident, a single submission at consumer.drop.privacy.ca.gov legally covers all registered California data brokers at once.",
      completed: hasDropCompleted,
      priority: "required",
      estimatedMinutes: 5,
      actionHint: "Open Direct Defenses → California Delete Act DROP Portal",
    });
  }

  steps.push(
    {
      id: "configure_email_transport",
      title: "Connect a private email alias for statutory deletion emails",
      description:
        "Configure SMTP/IMAPS (Purelymail, Migadu, Fastmail, or custom) so Abrogare can dispatch CCPA/CPRA/state deletion requests and classify replies automatically.",
      completed: hasEmailConfigured,
      priority: "recommended",
      estimatedMinutes: 4,
      actionHint: "Open Settings → Email Transport",
    },
    {
      id: "run_initial_scan",
      title: "Run your first safe Tier A people-search scan",
      description:
        "Search live Tier A people-search brokers using minimal name + city/state only, review matches locally, and start removals.",
      completed: hasAnyBrokerRun,
      priority: "required",
      estimatedMinutes: 3,
      actionHint: "Open Dashboard → Scan Due Brokers",
    },
    {
      id: "complete_privacy_shield",
      title: "Freeze credit bureaus & complete Direct Defenses",
      description: `Lock down Equifax, Experian, TransUnion, Innovis, ChexSystems, OptOutPrescreen, FTC Do Not Call, and LexisNexis (${shieldSummary.completedCount}/${shieldSummary.totalModules} done).`,
      completed: shieldSummary.completedCount >= Math.min(3, shieldSummary.totalModules),
      priority: "recommended",
      estimatedMinutes: 15,
      actionHint: "Open Direct Defenses ledger",
    },
    {
      id: "export_encrypted_backup",
      title: "Export an encrypted cross-device vault backup",
      description:
        "Save an AES-256-GCM encrypted backup file to your password manager or offline storage so you never lose your household removal history.",
      completed: hasBackup,
      priority: "recommended",
      estimatedMinutes: 1,
      actionHint: "Open Vault → Export Encrypted Backup",
    },
    {
      id: "schedule_rechecks",
      title: "Enable periodic re-scans or import `.ics` calendar reminders",
      description:
        "Keep listings gone for good: turn on the built-in search-only re-check scheduler or download a zero-PII repeating `.ics` check-in calendar.",
      completed: schedulerEnabled,
      priority: "optional",
      estimatedMinutes: 1,
      actionHint: "Open Settings → Scheduler or download /api/calendar/checkins.ics",
    },
  );

  const completedSteps = steps.filter((s) => s.completed).length;
  const totalSteps = steps.length;
  const completionPct =
    totalSteps === 0 ? 100 : Math.round((completedSteps / totalSteps) * 100);
  const remaining = steps.filter((s) => !s.completed);
  const estimatedMinutesRemaining = remaining.reduce(
    (sum, step) => sum + step.estimatedMinutes,
    0,
  );
  const nextRecommendedStep =
    remaining.find((s) => s.priority === "required") ??
    remaining.find((s) => s.priority === "recommended") ??
    remaining[0] ??
    null;

  return {
    detectedStates,
    hasCaliforniaResident,
    totalSteps,
    completedSteps,
    completionPct,
    estimatedMinutesRemaining,
    nextRecommendedStep,
    steps,
  };
}
