import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  DEFAULT_SCRYPT_PARAMS,
  LEGACY_SCRYPT_PARAMS,
  deriveKeyFromPassphrase,
  encryptJson,
  decryptJson,
} from "./crypto.js";
import { LocalEncryptedFileStore } from "./local-file-store.js";
import { addPerson, listPeople } from "./person-commands.js";

describe("Encryption-at-rest KDF hardening (OWASP / DISA ASD STIG V-222543)", () => {
  it("uses memory-hard scrypt N=32768 (32 MiB) by default and records kdf metadata on disk", async () => {
    expect(DEFAULT_SCRYPT_PARAMS.N).toBe(32768);
    expect(DEFAULT_SCRYPT_PARAMS.r).toBe(8);
    expect(DEFAULT_SCRYPT_PARAMS.p).toBe(1);

    const dir = await mkdtemp(join(tmpdir(), "abrogare-kdf-"));
    try {
      const file = join(dir, "household.enc.json");
      const store = new LocalEncryptedFileStore(file, "strong-passphrase-test");
      await addPerson(store, { firstName: "Jane", lastName: "Doe" });

      const raw = JSON.parse(await readFile(file, "utf8")) as {
        version: number;
        kdf?: { algorithm: string; N: number; r: number; p: number };
      };
      expect(raw.kdf).toEqual({
        algorithm: "scrypt",
        N: 32768,
        r: 8,
        p: 1,
      });

      const reloaded = await listPeople(new LocalEncryptedFileStore(file, "strong-passphrase-test"));
      expect(reloaded).toHaveLength(1);
      expect(reloaded[0].firstName).toBe("Jane");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("decrypts legacy v1 stores without kdf metadata (N=16384) and upgrades transparently on next save", async () => {
    const dir = await mkdtemp(join(tmpdir(), "abrogare-kdf-legacy-"));
    try {
      const file = join(dir, "legacy.enc.json");
      const passphrase = "legacy-passphrase-test";
      const salt = Buffer.alloc(16, 0xab);
      const legacyKey = await deriveKeyFromPassphrase(passphrase, salt, LEGACY_SCRYPT_PARAMS);
      const payload = { version: 1, people: [], relationships: [] };
      const blob = encryptJson(payload, legacyKey);

      // Write a genuine legacy v1 file (no kdf field)
      await writeFile(
        file,
        JSON.stringify({ formatVersion: 1, salt: salt.toString("base64"), envelope: blob }, null, 2),
        "utf8",
      );

      // Must decrypt cleanly with no migration step required
      const store = new LocalEncryptedFileStore(file, passphrase);
      const loaded = await store.load();
      expect(loaded.people).toEqual([]);

      // Next save transparently upgrades to N=32768
      await addPerson(store, { firstName: "Alex", lastName: "Rivera" });
      const upgraded = JSON.parse(await readFile(file, "utf8")) as {
        kdf?: { N: number };
      };
      expect(upgraded.kdf?.N).toBe(32768);

      const roundTrip = decryptJson<{ version: number }>(blob, legacyKey);
      expect(roundTrip.version).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
