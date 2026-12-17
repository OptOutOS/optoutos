import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildServer as rawBuildServer } from "./server.js";
import { withCookieJar } from "./test-cookie-jar.js";

const buildServer: typeof rawBuildServer = (options) => withCookieJar(rawBuildServer(options));

describe("POST /api/addresses/validate", () => {
  let tempDir: string;
  const savedEnv = { ...process.env };

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "abrogare-addr-"));
    process.env.ABROGARE_WEB_STORE_PATH = join(tempDir, "household.enc.json");
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.ABROGARE_BWS_SECRET_ID;
  });

  afterEach(async () => {
    process.env = { ...savedEnv };
    await rm(tempDir, { recursive: true, force: true });
  });

  it("standardizes a US address offline per USPS Pub 28 without making external requests by default", async () => {
    const app = buildServer();
    await app.request("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        passphrase: "correct-horse-battery-staple",
        confirmPassphrase: "correct-horse-battery-staple",
      }),
    });

    const res = await app.request("/api/addresses/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        street: "742 Evergreen Terrace, Apt 2",
        city: "Springfield",
        state: "Illinois",
        zip: "62704",
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      offline: {
        normalized: { street: string; city: string; state: string; zip: string };
        changed: boolean;
        errors: string[];
        warnings: string[];
      };
      census: unknown;
    };
    expect(body.offline.errors).toEqual([]);
    expect(body.offline.changed).toBe(true);
    expect(body.offline.normalized.street).toBe("742 EVERGREEN TER APT 2");
    expect(body.offline.normalized.state).toBe("IL");
    expect(body.census).toBeNull();
  });
});
