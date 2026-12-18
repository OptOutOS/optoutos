import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FolderSyncTransport,
  HouseholdSchema,
  LocalEncryptedFileStore,
  SyncEngine,
  assertNoPiiInMcpOutput,
} from "@abrogare/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildServer } from "./server.js";
import { withCookieJar } from "./test-cookie-jar.js";

const VAULT_PASS = "spec017-web-vault-passphrase-2026!!";
const SYNC_PASS = "spec017-sync-passphrase-separate-2026!!";
const PERSON_A_ID = "00000000-0000-4000-8000-000000000171";
const PERSON_B_ID = "00000000-0000-4000-8000-000000000172";

describe("Spec 017 AC-6: Web API Zero-Knowledge E2EE Sync routes & credential masking", () => {
  let tmpDir = "";
  let storePath = "";
  let syncFolder = "";
  const prevStorePath = process.env.ABROGARE_WEB_STORE_PATH;
  const prevBwsToken = process.env.BWS_ACCESS_TOKEN;
  const prevBwsSecret = process.env.ABROGARE_BWS_SECRET_ID;

  beforeEach(async () => {
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.ABROGARE_BWS_SECRET_ID;
    tmpDir = mkdtempSync(join(tmpdir(), "abrogare-sync-api-"));
    storePath = join(tmpDir, "household.enc.json");
    syncFolder = join(tmpDir, "syncthing-share");
    process.env.ABROGARE_WEB_STORE_PATH = storePath;

    const store = new LocalEncryptedFileStore(storePath, VAULT_PASS);
    await store.save(
      HouseholdSchema.parse({
        people: [
          {
            id: PERSON_A_ID,
            firstName: "Morgan",
            lastName: "Synthetic",
            addresses: [
              { street: "123 Elm St", city: "Seattle", state: "WA", zip: "98101", country: "US" },
            ],
            emails: ["morgan@example.com"],
          },
        ],
      }),
    );
  });

  afterEach(() => {
    if (prevStorePath === undefined) delete process.env.ABROGARE_WEB_STORE_PATH;
    else process.env.ABROGARE_WEB_STORE_PATH = prevStorePath;
    if (prevBwsToken === undefined) delete process.env.BWS_ACCESS_TOKEN;
    else process.env.BWS_ACCESS_TOKEN = prevBwsToken;
    if (prevBwsSecret === undefined) delete process.env.ABROGARE_BWS_SECRET_ID;
    else process.env.ABROGARE_BWS_SECRET_ID = prevBwsSecret;
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("persists BYO sync settings masked in vault, pushes encrypted snapshot, detects conflict, and pulls/merges with PII-free responses", async () => {
    const app = withCookieJar(buildServer({ tlsEnabled: false }));

    // Unlock local vault
    const unlockRes = await app.request("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passphrase: VAULT_PASS }),
    });
    expect(unlockRes.status).toBe(200);

    const authHeaders = {
      "Content-Type": "application/json",
    };

    // 1. Save WebDAV/S3 masked credentials & verify secrets are NEVER returned in GET/PUT responses
    const maskRes = await app.request("/api/settings", {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        sync: {
          backend: "webdav",
          webdavUrl: "https://dav.example.test/remote.php/dav/files/u/vault.json",
          webdavUsername: "alice",
          webdavPassword: "super-secret-dav-password",
          s3SecretAccessKey: "super-secret-s3-key",
        },
      }),
    });
    expect(maskRes.status).toBe(200);
    const maskText = await maskRes.text();
    expect(maskText).not.toContain("super-secret-dav-password");
    expect(maskText).not.toContain("super-secret-s3-key");
    const maskBody = JSON.parse(maskText) as {
      effective: { sync: { hasWebdavPassword: boolean; hasS3SecretAccessKey: boolean } };
    };
    expect(maskBody.effective.sync.hasWebdavPassword).toBe(true);
    expect(maskBody.effective.sync.hasS3SecretAccessKey).toBe(true);

    // 2. Configure Folder BYO backend & run /api/sync/test
    const folderCfg = await app.request("/api/settings", {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        sync: {
          backend: "folder",
          folderPath: syncFolder,
        },
      }),
    });
    expect(folderCfg.status).toBe(200);

    const testRes = await app.request("/api/sync/test", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(testRes.status).toBe(200);
    const testJson = (await testRes.json()) as { ok: boolean };
    expect(testJson.ok).toBe(true);

    // 3. Push encrypted snapshot
    const pushRes = await app.request("/api/sync/push", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ syncPassphrase: SYNC_PASS }),
    });
    expect(pushRes.status).toBe(200);
    const pushJson = (await pushRes.json()) as { status: string; revision: number };
    expect(pushJson.status).toBe("pushed");
    expect(pushJson.revision).toBe(1);
    expect(() => assertNoPiiInMcpOutput(pushJson, null)).not.toThrow();

    // 4. Simulate a second device pushing revision 2 with a new household member
    const otherEngine = new SyncEngine(new FolderSyncTransport({ folderPath: syncFolder }), {
      deviceId: "other-device-uuid",
    });
    const otherPush = await otherEngine.push({
      passphrase: SYNC_PASS,
      expectedRemoteRevision: 1,
      household: HouseholdSchema.parse({
        people: [
          {
            id: PERSON_A_ID,
            firstName: "Morgan",
            lastName: "Synthetic",
            addresses: [
              { street: "123 Elm St", city: "Seattle", state: "WA", zip: "98101", country: "US" },
            ],
            emails: ["morgan@example.com"],
          },
          {
            id: PERSON_B_ID,
            firstName: "Casey",
            lastName: "Synthetic",
            addresses: [
              { street: "456 Pine Rd", city: "Portland", state: "OR", zip: "97201", country: "US" },
            ],
            emails: ["casey@example.com"],
          },
        ],
      }),
    });
    expect(otherPush.status).toBe("pushed");
    expect(otherPush.revision).toBe(2);

    // 5. Device 1 attempting push without merge detects conflict (409)
    const conflictRes = await app.request("/api/sync/push", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ syncPassphrase: SYNC_PASS }),
    });
    expect(conflictRes.status).toBe(409);
    const conflictJson = (await conflictRes.json()) as { status: string; remoteRevision: number };
    expect(conflictJson.status).toBe("conflict");
    expect(conflictJson.remoteRevision).toBe(2);

    // 6. Pull & merge updates local vault cleanly and returns strictly PII-free summary
    const pullRes = await app.request("/api/sync/pull", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ syncPassphrase: SYNC_PASS }),
    });
    expect(pullRes.status).toBe(200);
    const pullText = await pullRes.text();
    expect(pullText).not.toContain("Morgan");
    expect(pullText).not.toContain("Casey");
    const pullJson = JSON.parse(pullText) as {
      status: string;
      remoteRevision: number;
      peopleCount: number;
    };
    expect(pullJson.status).toBe("merged");
    expect(pullJson.remoteRevision).toBe(2);
    expect(pullJson.peopleCount).toBe(2);
    expect(() => assertNoPiiInMcpOutput(pullJson, null)).not.toThrow();

    // Verify local encrypted vault actually persisted both people
    const store = new LocalEncryptedFileStore(storePath, VAULT_PASS);
    const saved = await store.load();
    expect(saved.people.map((p) => p.id).sort()).toEqual([PERSON_A_ID, PERSON_B_ID]);
  });
});
