import { describe, it, expect } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LocalEncryptedFileStore } from "../people/local-file-store.js";
import { addPerson, editPerson } from "../people/person-commands.js";
import { draftRemovalEmail, draftFollowUpEmail } from "./letter-generator.js";
import type { PiiProfile } from "../pii.js";
import type { MatchScoreResult } from "../brokers/matching.js";

const samplePerson: PiiProfile = {
  firstName: "Alex",
  lastName: "Rivera",
  emails: ["alex.rivera@example.com"],
  phones: [],
  addresses: [{ street: "100 Main St", city: "Los Angeles", state: "CA", zip: "90001", country: "US" }],
  relatives: [],
};

const sampleMatch: MatchScoreResult = {
  candidate: {
    candidateId: "cand-1",
    profileUrl: "https://spokeo.com/Alex-Rivera/Los-Angeles-CA/p1",
    observedName: "Alex Rivera",
    observedCity: "Los Angeles",
    observedState: "CA",
  },
  score: 0.92,
  matchedFields: ["name", "city", "state", "zip"],
  signals: [],
};

describe("Authorized agent & minor child household roles", () => {
  it("persists authorizationRole and writtenPermissionOnFile in the encrypted household store", async () => {
    const dir = await mkdtemp(join(tmpdir(), "optoutos-authrole-"));
    try {
      const store = new LocalEncryptedFileStore(join(dir, "household.enc.json"), "correct-horse-battery-staple");
      const created = await addPerson(store, {
        firstName: "Alex",
        lastName: "Rivera",
        authorizationRole: "authorized_adult",
        writtenPermissionOnFile: true,
      });
      expect(created.authorizationRole).toBe("authorized_adult");
      expect(created.writtenPermissionOnFile).toBe(true);

      const edited = await editPerson(store, created.id, {
        authorizationRole: "minor_child",
        writtenPermissionOnFile: false,
      });
      expect(edited.authorizationRole).toBe("minor_child");
      expect(edited.writtenPermissionOnFile).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("frames removal and follow-up emails truthfully for a minor child (parent / legal guardian)", () => {
    const draft = draftRemovalEmail({
      brokerId: "spokeo",
      brokerName: "Spokeo",
      complianceEmail: "privacy@spokeo.com",
      person: samplePerson,
      match: sampleMatch,
      authorizationRole: "minor_child",
    });

    expect(draft.body).toMatch(/parent or legal guardian of Alex Rivera/i);
    expect(draft.authorizationCapacityNote).toMatch(/parent|guardian/i);

    const followUp = draftFollowUpEmail({
      kind: "overdue_reminder",
      brokerId: "spokeo",
      brokerName: "Spokeo",
      complianceEmail: "privacy@spokeo.com",
      person: samplePerson,
      referenceId: draft.referenceId,
      authorizationRole: "minor_child",
    });
    expect(followUp.body).toMatch(/parent or legal guardian of Alex Rivera/i);
  });

  it("frames removal emails truthfully for an authorized adult and cites signed permission when on file", () => {
    const withSigned = draftRemovalEmail({
      brokerId: "spokeo",
      brokerName: "Spokeo",
      complianceEmail: "privacy@spokeo.com",
      person: samplePerson,
      match: sampleMatch,
      authorizationRole: "authorized_adult",
      writtenPermissionOnFile: true,
    });

    expect(withSigned.body).toMatch(/authorized agent on behalf of Alex Rivera/i);
    expect(withSigned.body).toMatch(/signed written permission on file/i);
    expect(withSigned.authorizationCapacityNote).toMatch(/perjury|own email|verification/i);

    const withoutSigned = draftRemovalEmail({
      brokerId: "spokeo",
      brokerName: "Spokeo",
      complianceEmail: "privacy@spokeo.com",
      person: samplePerson,
      match: sampleMatch,
      authorizationRole: "authorized_adult",
      writtenPermissionOnFile: false,
    });
    expect(withoutSigned.body).toMatch(/authorized agent on behalf of Alex Rivera/i);
    expect(withoutSigned.body).not.toMatch(/signed written permission on file/i);
  });
});
