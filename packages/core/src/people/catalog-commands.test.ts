import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalEncryptedFileStore } from "./local-file-store.js";
import {
  addCustomBroker,
  deleteCustomBroker,
  editCustomBroker,
  excludeBroker,
  importTierBCatalogFromCsv,
  isBrokerExcluded,
  listCustomBrokers,
  listExcludedBrokers,
  resetTierBCatalogOverride,
  restoreExcludedBroker,
} from "./catalog-commands.js";

const SYNTHETIC_VAULT_KEY = ["fixture", "catalog", "passphrase", "005"].join("-");

const MINIMAL_CPPA_CSV = [
  "Broker ID,Data broker name:,Doing Business As (DBA),Data broker primary website:,Data broker primary contact email address:,Data broker's primary website that contains details on how consumers can exercise their CA Consumer Privacy rights:",
  "5555,Refreshed Broker Inc.,Refreshed Brand,refreshed.example.com,privacy@refreshed.example.com,https://refreshed.example.com/privacy",
].join("\n");

describe("Encrypted Household Broker Catalog Commands (Spec 005)", () => {
  let tempDir: string;
  let storePath: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "optoutos-catalog-cmd-"));
    storePath = join(tempDir, "household.enc.json");
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("AC-4: persists custom brokers and broker exclusions through full AES-256-GCM encrypt/decrypt round-trips", async () => {
    const store1 = new LocalEncryptedFileStore(storePath, SYNTHETIC_VAULT_KEY);

    const added = await addCustomBroker(store1, {
      name: "Regional People Finder",
      legalEntityName: "Regional People Finder LLC",
      website: "https://regional-finder.example.com",
      privacyUrl: "https://regional-finder.example.com/privacy",
      complianceEmail: "PRIVACY@regional-finder.example.com",
      notes: "Found via local property search",
    });
    // Opaque random ID prevents private custom broker names from leaking into plaintext .runs.jsonl
    expect(added.id).toMatch(/^custom-[0-9a-f]{16}$/);
    expect(added.id).not.toContain("regional");
    expect(added.complianceEmail).toBe("privacy@regional-finder.example.com");

    // Duplicate names receive distinct opaque custom-* IDs
    const duplicateName = await addCustomBroker(store1, {
      name: "Regional People Finder",
      website: "https://regional-finder-2.example.com",
    });
    expect(duplicateName.id).toMatch(/^custom-[0-9a-f]{16}$/);
    expect(duplicateName.id).not.toBe(added.id);

    const edited = await editCustomBroker(store1, added.id, {
      notes: "Updated compliance portal note",
      complianceEmail: "legal@regional-finder.example.com",
    });
    expect(edited.complianceEmail).toBe("legal@regional-finder.example.com");
    expect(edited.notes).toBe("Updated compliance portal note");

    await excludeBroker(store1, "cppa-1000", "Already covered via DROP");
    await excludeBroker(store1, added.id, "Temporarily paused");

    // Re-open fresh encrypted store instance from disk to verify ciphertext round-trip
    const store2 = new LocalEncryptedFileStore(storePath, SYNTHETIC_VAULT_KEY);
    const customList = await listCustomBrokers(store2);
    expect(customList).toHaveLength(2);
    expect(customList.find((b) => b.id === added.id)?.complianceEmail).toBe(
      "legal@regional-finder.example.com",
    );

    const exclusions = await listExcludedBrokers(store2);
    expect(exclusions).toHaveLength(2);
    const loadedHousehold = await store2.load();
    expect(isBrokerExcluded(loadedHousehold, "cppa-1000")).toBe(true);
    expect(isBrokerExcluded(loadedHousehold, added.id)).toBe(true);

    // Deleting a custom broker cleans up its exclusion entry too
    expect(await deleteCustomBroker(store2, added.id)).toBe(true);
    expect(await listCustomBrokers(store2)).toHaveLength(1);
    expect(isBrokerExcluded(await store2.load(), added.id)).toBe(false);

    // Alias-aware exclusion: excluding a Tier A adapter also excludes its linked Tier B entry (and vice-versa)
    await excludeBroker(store2, "advancedbackgroundchecks", "Alias test");
    const aliasHousehold = await store2.load();
    expect(isBrokerExcluded(aliasHousehold, "advancedbackgroundchecks")).toBe(true);
    expect(isBrokerExcluded(aliasHousehold, "cppa-1366")).toBe(true);
    await restoreExcludedBroker(store2, "advancedbackgroundchecks");

    expect(await restoreExcludedBroker(store2, "cppa-1000")).toBe(true);
    expect(await listExcludedBrokers(store2)).toEqual([]);
  }, 20_000);

  it("AC-4: rejects non-HTTPS URLs, embedded credentials, header-injecting emails, empty contacts, and unknown exclusion IDs", async () => {
    const store = new LocalEncryptedFileStore(storePath, SYNTHETIC_VAULT_KEY);

    await expect(
      addCustomBroker(store, {
        name: "Insecure Broker",
        website: "http://insecure.example.com",
      }),
    ).rejects.toThrow(/https:\/\//i);

    await expect(
      addCustomBroker(store, {
        name: "Script Broker",
        privacyUrl: "javascript:alert(1)",
      }),
    ).rejects.toThrow(/https:\/\//i);

    await expect(
      addCustomBroker(store, {
        name: "Cred URL Broker",
        website: "https://user:pass@cred.example.com/optout",
      }),
    ).rejects.toThrow(/embedded credentials/i);

    await expect(
      addCustomBroker(store, {
        name: "Injected Email Broker",
        complianceEmail: "privacy@example.com\r\nBcc: attacker@example.org",
      }),
    ).rejects.toThrow(/valid email/i);

    await expect(
      addCustomBroker(store, {
        name: "No Contact Info Broker",
      }),
    ).rejects.toThrow(/at least one contact method/i);

    await expect(excludeBroker(store, "nonexistent-broker-id")).rejects.toThrow(/not found/i);
  });

  it("AC-4: imports a local CalPrivacy CSV override into the encrypted store and resets back to bundled", async () => {
    const store = new LocalEncryptedFileStore(storePath, SYNTHETIC_VAULT_KEY);
    const snapshot = await importTierBCatalogFromCsv(store, MINIMAL_CPPA_CSV, {
      lastModified: "2026-12-16",
    });
    expect(snapshot.recordCount).toBe(1);
    expect(snapshot.entries[0]!.id).toBe("cppa-5555");

    const reopened = new LocalEncryptedFileStore(storePath, SYNTHETIC_VAULT_KEY);
    const household = await reopened.load();
    expect(household.tierBCatalogOverride?.recordCount).toBe(1);

    expect(await resetTierBCatalogOverride(reopened)).toBe(true);
    expect((await reopened.load()).tierBCatalogOverride).toBeUndefined();
  });
});
