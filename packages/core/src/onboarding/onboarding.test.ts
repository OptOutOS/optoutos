import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assertNoPiiInMcpOutput } from "../mcp/pii-boundary.js";
import type { Household, PersonRecord } from "../people/types.js";
import { generateCheckInCalendarIcs } from "./calendar-ics.js";
import { buildOnboardingPlan } from "./onboarding-plan.js";
import {
  PRIVACY_SHIELD_MODULES,
  generateProtectedConsumerFreezeLetter,
  setPrivacyShieldModuleStatus,
  summarizePrivacyShield,
} from "./privacy-shield.js";
import {
  MAX_BACKUP_FILE_BYTES,
  exportEncryptedVaultBackup,
  importEncryptedVaultBackup,
} from "./vault-backup.js";

function makeSyntheticPerson(state: string, overrides: Partial<PersonRecord> = {}): PersonRecord {
  return {
    id: randomUUID(),
    firstName: "Morgan",
    lastName: "Synthetic",
    formerNames: [],
    emails: ["morgan.synthetic@example.com"],
    phones: ["555-014-8899"],
    addresses: [
      {
        street: "500 Privacy Lane",
        city: state === "CA" ? "San Diego" : "Denver",
        state,
        zip: state === "CA" ? "92101" : "80202",
        country: "US",
      },
    ],
    brokerRunHistory: {},
    dismissedCandidates: [],
    ...overrides,
  };
}

describe("Spec 016: Consumer Onboarding, Encrypted Vault Backup/Restore, Zero-PII Calendar, & Privacy Shield", () => {
  it("AC-1: builds state-first onboarding plans (including California DROP for CA residents) and tracks completion", () => {
    const emptyPlan = buildOnboardingPlan({ people: [], relationships: [] });
    expect(emptyPlan.hasCaliforniaResident).toBe(false);
    expect(emptyPlan.nextRecommendedStep?.id).toBe("add_household_profile");
    expect(emptyPlan.completionPct).toBe(0);

    const caHousehold: Household = {
      people: [makeSyntheticPerson("CA")],
      relationships: [],
    };
    const caPlan = buildOnboardingPlan(caHousehold);
    expect(caPlan.hasCaliforniaResident).toBe(true);
    expect(caPlan.detectedStates).toEqual(["CA"]);
    expect(caPlan.steps.some((s) => s.id === "california_drop")).toBe(true);
    expect(caPlan.nextRecommendedStep?.id).toBe("california_drop");

    const coHousehold: Household = {
      people: [makeSyntheticPerson("CO")],
      relationships: [],
    };
    const coPlan = buildOnboardingPlan(coHousehold);
    expect(coPlan.hasCaliforniaResident).toBe(false);
    expect(coPlan.steps.some((s) => s.id === "california_drop")).toBe(false);
    expect(coPlan.nextRecommendedStep?.id).toBe("run_initial_scan");
  });

  it("AC-2: exports and restores encrypted backups with zero plaintext PII and fails closed on wrong passphrase, tampering, or size limits", async () => {
    const household: Household = {
      people: [makeSyntheticPerson("TX")],
      relationships: [],
      excludedBrokers: [{ brokerId: "spokeo", excludedAt: "2026-12-17T00:00:00.000Z" }],
    };
    const passphrase = "strong-backup-passphrase-2026!";

    // Rejects short passphrases (< 12 chars)
    await expect(exportEncryptedVaultBackup(household, "short")).rejects.toThrow(
      /at least 12 characters/,
    );

    const backup = await exportEncryptedVaultBackup(household, passphrase, {
      now: new Date("2026-12-17T12:00:00.000Z"),
    });
    const rawJson = JSON.stringify(backup);

    // Zero plaintext PII anywhere in the serialized backup envelope
    expect(rawJson).not.toContain("Morgan");
    expect(rawJson).not.toContain("Synthetic");
    expect(rawJson).not.toContain("500 Privacy Lane");
    expect(rawJson).not.toContain("morgan.synthetic@example.com");
    expect(backup.summary.peopleCount).toBe(1);
    expect(backup.summary.excludedBrokersCount).toBe(1);

    // Clean round-trip restore
    const restored = await importEncryptedVaultBackup(rawJson, passphrase);
    expect(restored.household.people).toHaveLength(1);
    expect(restored.household.people[0]?.firstName).toBe("Morgan");
    expect(restored.household.excludedBrokers?.[0]?.brokerId).toBe("spokeo");

    // Wrong passphrase fails closed
    await expect(importEncryptedVaultBackup(rawJson, "wrong-passphrase-2026!")).rejects.toThrow();

    // Tampered SHA-256 or ciphertext fails closed
    const tampered = JSON.stringify({ ...backup, plaintextSha256: "0".repeat(64) });
    await expect(importEncryptedVaultBackup(tampered, passphrase)).rejects.toThrow(/SHA-256/);

    // Oversized payload (> 10 MiB) rejected before parsing
    const huge = " ".repeat(MAX_BACKUP_FILE_BYTES + 16);
    await expect(importEncryptedVaultBackup(huge, passphrase)).rejects.toThrow(/exceeds maximum/);
  });

  it("AC-3: generates RFC 5545 zero-PII repeating .ics check-in calendar passing assertNoPiiInMcpOutput()", () => {
    const person = makeSyntheticPerson("CA", {
      brokerRunHistory: {
        spokeo: {
          lastRunAt: "2026-11-01T00:00:00.000Z",
          lastStatus: "submitted",
          emailRequest: {
            ref: "req-1234abcd",
            state: "sent",
            sentAt: "2026-11-01T00:00:00.000Z",
            dueAt: "2026-12-20T00:00:00.000Z",
            refusalCount: 0,
            lastUpdatedAt: "2026-11-01T00:00:00.000Z",
          },
        },
      },
    });
    const household: Household = { people: [person], relationships: [] };

    const ics = generateCheckInCalendarIcs(household, {
      intervalDays: 90,
      occurrenceCount: 4,
      now: new Date("2026-12-17T12:00:00.000Z"),
    });

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("RRULE:FREQ=DAILY;INTERVAL=90;COUNT=4\r\n");
    expect(ics).toContain("Abrogare Statutory Deadline: spokeo (req-1234abcd)");
    expect(ics).toContain("END:VCALENDAR\r\n");
    expect(ics).not.toContain("Morgan");
    expect(ics).not.toContain("Synthetic");
    expect(ics).not.toContain("San Diego");
    expect(() => assertNoPiiInMcpOutput({ ics }, household)).not.toThrow();
  });

  it("AC-4 & AC-6 & Spec 016c AC-3: enforces official HTTPS-only 22-module Wave 3 Privacy Shield catalog and protected-consumer freeze letter generation", () => {
    expect(PRIVACY_SHIELD_MODULES.length).toBe(22);
    for (const mod of PRIVACY_SHIELD_MODULES) {
      const parsed = new URL(mod.officialUrl);
      expect(parsed.protocol).toBe("https:");
      expect(["free", "nominal_fee"]).toContain(mod.cost);
      if (mod.cost === "nominal_fee") {
        expect(mod.costNote && mod.costNote.length > 0).toBe(true);
      }
    }

    // Verify every Wave 3 category is covered
    const categories = new Set(PRIVACY_SHIELD_MODULES.map((m) => m.category));
    expect(categories.has("search_deindexing")).toBe(true);
    expect(categories.has("biometric_optout")).toBe(true);
    expect(categories.has("ad_networks")).toBe(true);
    expect(categories.has("special_protections")).toBe(true);

    // Biometric modules MUST include explicit ID-redaction caution notes
    const biometric = PRIVACY_SHIELD_MODULES.filter((m) => m.category === "biometric_optout");
    expect(biometric.length).toBeGreaterThanOrEqual(2);
    for (const mod of biometric) {
      expect(mod.cautionNote).toMatch(/redact|watermark/i);
    }

    const household: Household = {
      people: [makeSyntheticPerson("TX")],
      relationships: [],
    };
    const initial = summarizePrivacyShield(household);
    // CA DROP excluded for TX resident unless includeOutOfState: true
    expect(initial.modules.some((m) => m.id === "california-drop")).toBe(false);
    expect(initial.totalModules).toBe(21);
    expect(initial.completedCount).toBe(0);

    const entry = setPrivacyShieldModuleStatus(household, "freeze-equifax", {
      completed: true,
      notes: "PIN stored in password manager",
      now: new Date("2026-12-17T12:00:00.000Z"),
    });
    expect(entry?.completedAt).toBe("2026-12-17T12:00:00.000Z");

    const updated = summarizePrivacyShield(household);
    expect(updated.completedCount).toBe(1);
    expect(updated.modules.find((m) => m.id === "freeze-equifax")?.completed).toBe(true);

    // Toggle back to incomplete
    setPrivacyShieldModuleStatus(household, "freeze-equifax", { completed: false });
    expect(summarizePrivacyShield(household).completedCount).toBe(0);

    // Protected-consumer (minor_child / authorized_adult) federal credit freeze letter
    const minorPerson: PersonRecord = {
      ...makeSyntheticPerson("TX"),
      firstName: "Jamie",
      lastName: "Synthetic",
      authorizationRole: "minor_child",
      authorizedAgentName: "Morgan Synthetic",
    };
    const letter = generateProtectedConsumerFreezeLetter({
      person: minorPerson,
      bureau: "equifax",
      representativeName: "Morgan Synthetic",
      now: new Date("2026-12-18T12:00:00.000Z"),
    });
    expect(letter.bureauId).toBe("equifax");
    expect(letter.subject).toContain("Protected Consumer");
    expect(letter.body).toContain("15 U.S.C. § 1681c-1(j)");
    expect(letter.body).toContain("Jamie Synthetic");
    expect(letter.body).toContain("Morgan Synthetic");
    expect(letter.body).toContain("Equifax");

    // Fails closed for non-protected ("self") profile
    expect(() =>
      generateProtectedConsumerFreezeLetter({
        person: makeSyntheticPerson("TX"),
        bureau: "equifax",
      }),
    ).toThrow(/minor_child|authorized_adult/i);
  });
});
