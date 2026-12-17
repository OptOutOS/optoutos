import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildServer as rawBuildServer } from "./server.js";
import { withCookieJar } from "./test-cookie-jar.js";

const buildServer: typeof rawBuildServer = (options) => withCookieJar(rawBuildServer(options));

describe("Authorized agent role via Web API", () => {
  let tempDir: string;
  const savedEnv = { ...process.env };

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "abrogare-web-authrole-"));
    process.env.ABROGARE_WEB_STORE_PATH = join(tempDir, "household.enc.json");
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.ABROGARE_BWS_SECRET_ID;
  });

  afterEach(async () => {
    process.env = { ...savedEnv };
    await rm(tempDir, { recursive: true, force: true });
  });

  it("saves authorizationRole and writtenPermissionOnFile through POST and PATCH /api/people", async () => {
    const app = buildServer();
    await app.request("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        passphrase: "correct-horse-battery-staple",
        confirmPassphrase: "correct-horse-battery-staple",
      }),
    });

    const createRes = await app.request("/api/people", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        firstName: "Alex",
        lastName: "Rivera",
        emails: ["alex@example.com"],
        authorizationRole: "authorized_adult",
        writtenPermissionOnFile: true,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: string;
      authorizationRole?: string;
      writtenPermissionOnFile?: boolean;
    };
    expect(created.authorizationRole).toBe("authorized_adult");
    expect(created.writtenPermissionOnFile).toBe(true);

    const patchRes = await app.request(`/api/people/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorizationRole: "minor_child",
        writtenPermissionOnFile: false,
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      authorizationRole?: string;
      writtenPermissionOnFile?: boolean;
    };
    expect(patched.authorizationRole).toBe("minor_child");
    expect(patched.writtenPermissionOnFile).toBe(false);
  });
});
