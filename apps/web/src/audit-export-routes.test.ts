import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonlRunLogger } from "@optoutos/core";
import { buildServer as rawBuildServer } from "./server.js";
import { withCookieJar } from "./test-cookie-jar.js";

const buildServer: typeof rawBuildServer = (options) => withCookieJar(rawBuildServer(options));

describe("GET /api/people/:id/logs/export", () => {
  const dirs: string[] = [];
  const originalStorePath = process.env.OPTOUTOS_WEB_STORE_PATH;
  const originalToken = process.env.BWS_ACCESS_TOKEN;
  const originalSecret = process.env.OPTOUTOS_BWS_SECRET_ID;

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
    if (originalStorePath === undefined) delete process.env.OPTOUTOS_WEB_STORE_PATH;
    else process.env.OPTOUTOS_WEB_STORE_PATH = originalStorePath;
    if (originalToken === undefined) delete process.env.BWS_ACCESS_TOKEN;
    else process.env.BWS_ACCESS_TOKEN = originalToken;
    if (originalSecret === undefined) delete process.env.OPTOUTOS_BWS_SECRET_ID;
    else process.env.OPTOUTOS_BWS_SECRET_ID = originalSecret;
  });

  async function setupUnlockedAppWithLogs() {
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.OPTOUTOS_BWS_SECRET_ID;
    const dir = mkdtempSync(join(tmpdir(), "optoutos-audit-export-"));
    dirs.push(dir);
    const storePath = join(dir, "household.enc.json");
    process.env.OPTOUTOS_WEB_STORE_PATH = storePath;
    const app = buildServer();

    const unlockRes = await app.request("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        passphrase: "correct-horse-battery-staple",
        confirmPassphrase: "correct-horse-battery-staple",
      }),
    });
    expect(unlockRes.status).toBe(200);

    const createRes = await app.request("/api/people", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        firstName: "Avery",
        lastName: "Exampleton",
        dateOfBirth: "1984-07-19",
        emails: ["avery.secret@example.com"],
        addresses: [
          {
            street: "742 Evergreen Terrace",
            city: "Austin",
            state: "TX",
            zip: "78701",
            country: "US",
          },
        ],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string };

    const logger = new JsonlRunLogger(`${storePath}.runs.jsonl`);
    await logger.record({
      personId: created.id,
      result: {
        broker: "peoplefinders",
        status: "no_match_found",
        timestamp: "2026-12-15T22:00:00.000Z",
        evidence: { candidatesReturned: 10, bestScore: 0.33, threshold: 0.6 },
      },
    });
    await logger.record({
      personId: created.id,
      result: {
        broker: "thatsthem",
        status: "requires_manual_verification",
        timestamp: "2026-12-15T22:05:00.000Z",
        evidence: { blockedCode: "TURNSTILE_CHALLENGE", reason: "Turnstile challenge shown." },
      },
    });
    await logger.record({
      personId: created.id,
      result: {
        broker: "peoplefinders",
        status: "submitted",
        timestamp: "2026-12-15T22:10:00.000Z",
        evidence: { candidatesReturned: 10, bestScore: 0.85, threshold: 0.6 },
      },
    });

    return { app, personId: created.id };
  }

  it("returns 423 when locked, 404 for unknown person, and 400 for unsupported format", async () => {
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.OPTOUTOS_BWS_SECRET_ID;
    const lockedApp = buildServer();
    expect((await lockedApp.request("/api/people/p1/logs/export")).status).toBe(423);

    const { app, personId } = await setupUnlockedAppWithLogs();
    expect((await app.request("/api/people/nonexistent/logs/export")).status).toBe(404);
    expect((await app.request(`/api/people/${personId}/logs/export?format=xml`)).status).toBe(400);
  });

  it("exports a PII-free JSON bundle with latestByBroker and full entries", async () => {
    const { app, personId } = await setupUnlockedAppWithLogs();

    const res = await app.request(`/api/people/${personId}/logs/export?format=json`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="optoutos-audit-[a-z0-9-]+\.json"$/i,
    );

    const raw = await res.text();
    for (const pii of ["Avery", "Exampleton", "1984-07-19", "avery.secret@example.com", "742 Evergreen"]) {
      expect(raw).not.toContain(pii);
    }

    const body = JSON.parse(raw) as {
      schemaVersion: number;
      exportedAt: string;
      personId: string;
      entryCount: number;
      latestByBroker: Record<string, { status: string; timestamp: string }>;
      entries: Array<{ broker: string; status: string }>;
    };
    expect(body.schemaVersion).toBe(1);
    expect(body.personId).toBe(personId);
    expect(body.entryCount).toBe(3);
    expect(body.entries).toHaveLength(3);
    expect(body.latestByBroker.peoplefinders?.status).toBe("submitted");
    expect(body.latestByBroker.thatsthem?.status).toBe("requires_manual_verification");
  });

  it("exports a concise PII-free plain-text summary suitable for diagnostics", async () => {
    const { app, personId } = await setupUnlockedAppWithLogs();

    const res = await app.request(`/api/people/${personId}/logs/export?format=text`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("content-type")).toContain("text/plain");

    const text = await res.text();
    expect(text).toContain("OptOutOS PII-Free Audit Summary");
    expect(text).toContain("peoplefinders");
    expect(text).toContain("submitted");
    expect(text).toContain("thatsthem");
    expect(text).toContain("TURNSTILE_CHALLENGE");
    for (const pii of ["Avery", "Exampleton", "1984-07-19", "avery.secret@example.com", "742 Evergreen"]) {
      expect(text).not.toContain(pii);
    }
  });
});
