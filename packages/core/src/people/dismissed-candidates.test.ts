import { describe, it, expect, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Page } from "playwright";
import { LocalEncryptedFileStore } from "./local-file-store.js";
import {
  addPerson,
  dismissCandidate,
  restoreDismissedCandidate,
  listDismissedCandidates,
} from "./person-commands.js";
import {
  scoreCandidate,
  isCandidateDismissed,
  findDismissedDoppelganger,
  type SearchCandidate,
} from "../brokers/matching.js";
import { runRemoval } from "../brokers/engine.js";
import { runBrokersForPerson } from "../brokers/run-for-person.js";
import type { BrokerAdapter } from "../brokers/types.js";
import type { PiiProfile } from "../pii.js";

const fakePage = {} as Page;

const sampleProfile: PiiProfile = {
  firstName: "John",
  middleName: "Edward",
  lastName: "Smith",
  dateOfBirth: "1985-04-12",
  emails: ["john@example.com"],
  phones: ["555-206-1111"],
  addresses: [
    { street: "123 Main St", city: "Seattle", state: "WA", zip: "98101", country: "US" },
  ],
  relatives: ["Jane Smith"],
};

function makeAdapter(overrides: Partial<BrokerAdapter> = {}): BrokerAdapter {
  return {
    brokerId: "spokeo",
    brokerName: "Spokeo",
    method: "form",
    searchUrl: "https://www.spokeo.com",
    optOutUrl: "https://www.spokeo.com/optout",
    searchFields: ["firstName", "lastName"],
    requiredFields: ["firstName", "lastName", "emails"],
    search: vi.fn(async () => []),
    optOut: vi.fn(async () => ({
      broker: "spokeo",
      status: "submitted" as const,
      timestamp: new Date().toISOString(),
      evidence: {},
    })),
    ...overrides,
  };
}

describe("Dismissed candidates (encrypted store persistence)", () => {
  it("persists, deduplicates, lists, and restores dismissed candidates inside the encrypted store", async () => {
    const dir = await mkdtemp(join(tmpdir(), "optoutos-dismiss-"));
    try {
      const store = new LocalEncryptedFileStore(join(dir, "household.enc.json"), "correct-horse-battery-staple");
      const person = await addPerson(store, {
        firstName: "John",
        lastName: "Smith",
        addresses: [{ street: "123 Main St", city: "Seattle", state: "WA", zip: "98101" }],
      });

      await dismissCandidate(store, person.id, {
        brokerId: "spokeo",
        candidateId: "cand-1",
        profileUrl: "https://www.spokeo.com/John-Smith/Texas/Temple/p12345",
        observedName: "John C Smith",
        observedCity: "Temple",
        observedState: "TX",
        observedAgeRange: "78",
        observedRelatives: ["George Smith", "Susan Smith"],
      });

      // Second dismissal of same candidate (even with trailing slash / query noise) deduplicates
      await dismissCandidate(store, person.id, {
        brokerId: "spokeo",
        candidateId: "cand-1-alt",
        profileUrl: "https://www.spokeo.com/John-Smith/Texas/Temple/p12345/?ref=abc",
        observedName: "John C Smith",
        observedCity: "Temple",
        observedState: "TX",
        observedAgeRange: "78",
        observedRelatives: ["George Smith"],
      });

      const list = await listDismissedCandidates(store, person.id);
      expect(list).toHaveLength(1);
      expect(list[0].brokerId).toBe("spokeo");
      expect(list[0].observedCity).toBe("Temple");

      await restoreDismissedCandidate(store, person.id, "spokeo", list[0].candidateId);
      const afterRestore = await listDismissedCandidates(store, person.id);
      expect(afterRestore).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Same-broker dismissal and cross-broker doppelgänger intelligence", () => {
  const dismissedDoppelganger = {
    brokerId: "spokeo",
    candidateId: "spokeo-tx-84",
    profileUrl: "https://www.spokeo.com/John-Smith/Texas/Temple/p999",
    observedName: "John Clifford Smith",
    observedCity: "Temple",
    observedState: "TX",
    observedAgeRange: "78",
    observedRelatives: ["George R Smith", "Susan M Smith"],
    dismissedAt: "2026-12-14T22:00:00.000Z",
  };

  it("matches exact same-broker dismissed candidate by candidateId or normalized profileUrl", () => {
    expect(
      isCandidateDismissed(
        { candidateId: "spokeo-tx-84" },
        "spokeo",
        [dismissedDoppelganger],
      ),
    ).toBe(true);

    expect(
      isCandidateDismissed(
        { candidateId: "different-id", profileUrl: "https://WWW.SPOKEO.COM/John-Smith/Texas/Temple/p999/?utm=1#top" },
        "spokeo",
        [dismissedDoppelganger],
      ),
    ).toBe(true);

    // Different broker is NOT an exact same-broker dismissal
    expect(
      isCandidateDismissed(
        { candidateId: "spokeo-tx-84" },
        "intelius",
        [dismissedDoppelganger],
      ),
    ).toBe(false);
  });

  it("scores an exact dismissed candidate as score=0 and dismissed=true", () => {
    const candidate: SearchCandidate = {
      candidateId: "spokeo-tx-84",
      observedName: "John Smith",
      observedCity: "Seattle",
      observedState: "WA",
    };

    const res = scoreCandidate(candidate, sampleProfile, {
      brokerId: "spokeo",
      dismissedCandidates: [dismissedDoppelganger],
    });
    expect(res.dismissed).toBe(true);
    expect(res.score).toBe(0);
  });

  it("penalizes and flags a cross-broker doppelgänger sharing non-user city/state + age or non-user relative", () => {
    const inteliusDoppelganger: SearchCandidate = {
      candidateId: "intelius-tx-78",
      observedName: "John C Smith",
      observedCity: "Temple",
      observedState: "TX",
      observedAgeRange: "78",
      observedRelatives: ["George R Smith"],
    };

    const match = findDismissedDoppelganger(
      inteliusDoppelganger,
      sampleProfile,
      [dismissedDoppelganger],
      "intelius",
    );
    expect(match).not.toBeNull();
    expect(match?.matchedDismissed.brokerId).toBe("spokeo");
    expect(match?.reasons.length).toBeGreaterThanOrEqual(2);

    const baseline = scoreCandidate(inteliusDoppelganger, sampleProfile);
    const penalized = scoreCandidate(inteliusDoppelganger, sampleProfile, {
      brokerId: "intelius",
      dismissedCandidates: [dismissedDoppelganger],
    });
    expect(penalized.dismissed).toBeFalsy();
    expect(penalized.doppelgangerMatch?.fromBrokerId).toBe("spokeo");
    expect(penalized.score).toBeLessThan(baseline.score);
    expect(penalized.score).toBeLessThan(0.6);
  });

  it("NEVER penalizes the real user even if a dismissed doppelgänger shared the user's own city or age", () => {
    const dismissedSameCity = {
      brokerId: "spokeo",
      candidateId: "spokeo-seattle-other",
      observedName: "John Clifford Smith",
      observedCity: "Seattle",
      observedState: "WA",
      observedAgeRange: "41",
      observedRelatives: ["Stranger Relative"],
      dismissedAt: "2026-12-14T22:00:00.000Z",
    };

    const realUserOnIntelius: SearchCandidate = {
      candidateId: "intelius-real",
      observedName: "John Edward Smith",
      observedCity: "Seattle",
      observedState: "WA",
      observedZip: "98101",
      observedAgeRange: "41",
      observedRelatives: ["Jane Smith"],
    };

    const dMatch = findDismissedDoppelganger(
      realUserOnIntelius,
      sampleProfile,
      [dismissedSameCity],
      "intelius",
    );
    expect(dMatch).toBeNull();

    const scored = scoreCandidate(realUserOnIntelius, sampleProfile, {
      brokerId: "intelius",
      dismissedCandidates: [dismissedSameCity],
    });
    expect(scored.doppelgangerMatch).toBeUndefined();
    expect(scored.score).toBeGreaterThanOrEqual(0.9);
  });

  it("excludes dismissed candidates from runRemoval() and runBrokersForPerson() so they never come back as matches", async () => {
    const dir = await mkdtemp(join(tmpdir(), "optoutos-dismiss-run-"));
    try {
      const store = new LocalEncryptedFileStore(join(dir, "household.enc.json"), "correct-horse-battery-staple");
      const person = await addPerson(store, {
        firstName: "John",
        lastName: "Smith",
        addresses: [{ street: "123 Main St", city: "Seattle", state: "WA", zip: "98101" }],
      });

      const wrongCandidate: SearchCandidate = {
        candidateId: "c-wrong",
        observedName: "John Smith",
        observedCity: "Seattle",
        observedState: "WA",
      };

      await dismissCandidate(store, person.id, {
        brokerId: "spokeo",
        candidateId: "c-wrong",
        observedName: "John Smith",
        observedCity: "Seattle",
        observedState: "WA",
      });

      const adapter = makeAdapter({
        search: vi.fn(async () => [wrongCandidate]),
      });

      // Even with dryRun:false and explicit candidateId, dismissed candidate must NEVER trigger optOut
      const directResult = await runRemoval(adapter, fakePage, sampleProfile, {
        dryRun: false,
        candidateId: "c-wrong",
        dismissedCandidates: await listDismissedCandidates(store, person.id),
      });
      expect(directResult.status).toBe("no_match_found");
      expect(directResult.evidence.dismissedCount).toBe(1);
      expect(adapter.optOut).not.toHaveBeenCalled();

      // runBrokersForPerson automatically loads person.dismissedCandidates from the store
      const summary = await runBrokersForPerson({
        store,
        personId: person.id,
        adapters: [adapter],
        page: fakePage,
        dryRun: true,
      });
      expect(summary.results[0].status).toBe("no_match_found");
      expect(summary.results[0].evidence.dismissedCount).toBe(1);
      expect(summary.results[0].scoredCandidates?.[0].dismissed).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
