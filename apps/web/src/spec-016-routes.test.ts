import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalEncryptedFileStore } from "@abrogare/core";
import { buildServer } from "./server.js";

const PASS = "spec016-test-passphrase-1234567890";
const PERSON_ID = "00000000-0000-4000-8000-000000000016";

async function unlock(app: ReturnType<typeof buildServer>): Promise<string> {
  const res = await app.request("/api/unlock", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1:4173" },
    body: JSON.stringify({ passphrase: PASS }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  expect(cookie).toBeTruthy();
  return cookie!;
}

describe("Spec 016 Web API routes (onboarding plan, encrypted backup/restore, zero-PII .ics, Privacy Shield)", () => {
  let dir = "";
  let storePath = "";
  const originalToken = process.env.BWS_ACCESS_TOKEN;
  const originalSecret = process.env.ABROGARE_BWS_SECRET_ID;
  const originalStorePath = process.env.ABROGARE_WEB_STORE_PATH;

  beforeEach(async () => {
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.ABROGARE_BWS_SECRET_ID;
    dir = await mkdtemp(join(tmpdir(), "abrogare-web-spec016-"));
    storePath = join(dir, "household.enc.json");
    process.env.ABROGARE_WEB_STORE_PATH = storePath;
    const store = new LocalEncryptedFileStore(storePath, PASS);
    await store.save({
      people: [
        {
          id: PERSON_ID,
          firstName: "Riley",
          lastName: "Synthetic",
          formerNames: [],
          emails: ["riley.synthetic@example.com"],
          phones: ["555-018-2211"],
          addresses: [
            {
              street: "200 Oak Street",
              city: "Los Angeles",
              state: "CA",
              zip: "90001",
              country: "US",
            },
          ],
          brokerRunHistory: {},
          dismissedCandidates: [],
        },
      ],
      relationships: [],
    });
  });

  afterEach(async () => {
    if (originalToken === undefined) delete process.env.BWS_ACCESS_TOKEN;
    else process.env.BWS_ACCESS_TOKEN = originalToken;
    if (originalSecret === undefined) delete process.env.ABROGARE_BWS_SECRET_ID;
    else process.env.ABROGARE_BWS_SECRET_ID = originalSecret;
    if (originalStorePath === undefined) delete process.env.ABROGARE_WEB_STORE_PATH;
    else process.env.ABROGARE_WEB_STORE_PATH = originalStorePath;
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("AC-5: serves onboarding plan, Privacy Shield updates, zero-PII .ics calendar, and encrypted backup export/restore with dryRun preview", async () => {
    const app = buildServer({
      now: () => Date.parse("2026-12-17T12:00:00.000Z"),
    });

    // Locked vault enforces 423 across all Spec 016 endpoints
    expect((await app.request("/api/onboarding/plan")).status).toBe(423);
    expect((await app.request("/api/privacy-shield")).status).toBe(423);
    expect((await app.request("/api/calendar/checkins.ics")).status).toBe(423);

    const cookie = await unlock(app);
    const headers = {
      cookie,
      origin: "http://127.0.0.1:4173",
      "content-type": "application/json",
    };

    // 1. GET /api/onboarding/plan (detects CA resident & DROP step)
    const planRes = await app.request("/api/onboarding/plan", { headers: { cookie } });
    expect(planRes.status).toBe(200);
    expect(planRes.headers.get("cache-control")).toBe("no-store");
    const plan = (await planRes.json()) as {
      hasCaliforniaResident: boolean;
      nextRecommendedStep: { id: string } | null;
    };
    expect(plan.hasCaliforniaResident).toBe(true);
    expect(plan.nextRecommendedStep?.id).toBe("california_drop");

    // 2. GET & PUT /api/privacy-shield
    const shieldToggle = await app.request("/api/privacy-shield/freeze-equifax", {
      method: "PUT",
      headers,
      body: JSON.stringify({ completed: true, notes: "Frozen online" }),
    });
    expect(shieldToggle.status).toBe(200);
    const shieldJson = (await shieldToggle.json()) as {
      completed: boolean;
      summary: { completedCount: number };
    };
    expect(shieldJson.completed).toBe(true);
    expect(shieldJson.summary.completedCount).toBe(1);

    // 3. GET /api/calendar/checkins.ics (zero PII)
    const icsRes = await app.request("/api/calendar/checkins.ics?intervalDays=90", {
      headers: { cookie },
    });
    expect(icsRes.status).toBe(200);
    expect(icsRes.headers.get("content-type")).toContain("text/calendar");
    const icsBody = await icsRes.text();
    expect(icsBody).toContain("BEGIN:VCALENDAR");
    expect(icsBody).toContain("RRULE:FREQ=DAILY;INTERVAL=90");
    expect(icsBody).not.toContain("Riley");
    expect(icsBody).not.toContain("Los Angeles");

    // 4. POST /api/backup/export -> dryRun restore -> live restore
    const backupPass = "portable-backup-secret-2026!";
    const exportRes = await app.request("/api/backup/export", {
      method: "POST",
      headers,
      body: JSON.stringify({ passphrase: backupPass }),
    });
    expect(exportRes.status).toBe(200);
    const backupRaw = await exportRes.text();
    expect(backupRaw).not.toContain("Riley");
    expect(backupRaw).toContain("abrogare-vault-backup");

    // Dry-run restore preview validates envelope + passphrase without mutating vault
    const previewRes = await app.request("/api/backup/restore", {
      method: "POST",
      headers,
      body: JSON.stringify({ backup: backupRaw, passphrase: backupPass, dryRun: true }),
    });
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as {
      dryRun: boolean;
      summary: { peopleCount: number };
    };
    expect(preview.dryRun).toBe(true);
    expect(preview.summary.peopleCount).toBe(1);

    // Live restore persists validated household
    const restoreRes = await app.request("/api/backup/restore", {
      method: "POST",
      headers,
      body: JSON.stringify({ backup: backupRaw, passphrase: backupPass, dryRun: false }),
    });
    expect(restoreRes.status).toBe(200);
    const restored = (await restoreRes.json()) as { restored: boolean };
    expect(restored.restored).toBe(true);
  });
});
