import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { BrokerThrottler, type BrokerAdapter } from "@abrogare/core";
import { buildServer } from "./server.js";

const SYNTHETIC_PASS = ["web", "sched", "passphrase", "006"].join("-");

function extractCookie(res: Response): string {
  const raw = res.headers.get("set-cookie");
  if (!raw) throw new Error("Expected Set-Cookie header on unlock response");
  return raw.split(";")[0]!;
}

describe("Web Built-in Scheduler API & UI (Spec 006 AC-6, AC-8)", () => {
  let tempDir: string;
  let storePath: string;
  const origStorePath = process.env.ABROGARE_WEB_STORE_PATH;
  const origBwsId = process.env.ABROGARE_BWS_SECRET_ID;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "abrogare-web-sched-"));
    storePath = join(tempDir, "household.enc.json");
    process.env.ABROGARE_WEB_STORE_PATH = storePath;
    delete process.env.ABROGARE_BWS_SECRET_ID;
  });

  afterEach(() => {
    if (origStorePath === undefined) delete process.env.ABROGARE_WEB_STORE_PATH;
    else process.env.ABROGARE_WEB_STORE_PATH = origStorePath;
    if (origBwsId === undefined) delete process.env.ABROGARE_BWS_SECRET_ID;
    else process.env.ABROGARE_BWS_SECRET_ID = origBwsId;
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("AC-6: enforces 423 when locked, validates bounds, runs search-only tick via /api/scheduler/run-now, blocks concurrent 409, and scrubs on lock", async () => {
    let cleanup: (() => void) | undefined;
    const optOutSpy = vi.fn();
    let releaseSearch = () => {};
    let holdSearch = false;

    const fakeAdapter: BrokerAdapter = {
      brokerId: "spokeo",
      brokerName: "Spokeo",
      complianceEmail: "privacy@spokeo.com",
      method: "form",
      searchUrl: "https://www.spokeo.com",
      optOutUrl: "https://www.spokeo.com/optout",
      requiredFields: ["firstName", "lastName"],
      searchFields: ["firstName", "lastName"],
      search: vi.fn(async () => {
        if (holdSearch) {
          await new Promise<void>((resolve) => {
            releaseSearch = resolve;
          });
        }
        return [
          {
            candidateId: "/Clara-Vance/OH/Columbus/1",
            profileUrl: "https://www.spokeo.com/Clara-Vance/OH/Columbus/1",
            observedName: "Clara Vance",
            observedCity: "Columbus",
            observedState: "OH",
          },
        ];
      }),
      optOut: optOutSpy,
    };

    const app = buildServer({
      withBrowserPage: async (fn) => fn({} as Page),
      getAdapter: (id) => (id === "spokeo" ? fakeAdapter : undefined),
      throttler: new BrokerThrottler({ minDelayMs: 0, jitterMs: 0 }),
      onRegisterCleanup: (fn) => {
        cleanup = fn;
      },
    });

    try {
      // Locked vault -> 423 on scheduler routes and no enabled state leaked on /api/system/status
      const lockedGet = await app.request("/api/scheduler");
      expect(lockedGet.status).toBe(423);
      const lockedPost = await app.request("/api/scheduler/run-now", { method: "POST" });
      expect(lockedPost.status).toBe(423);
      const lockedStatus = await (await app.request("/api/system/status")).json();
      expect(lockedStatus.scheduler.enabled).toBe(false);
      expect(lockedStatus.scheduler.nextTickAt).toBeNull();

      // Create & unlock vault
      const unlockRes = await app.request("/api/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: SYNTHETIC_PASS, confirmPassphrase: SYNTHETIC_PASS }),
      });
      expect(unlockRes.status).toBe(200);
      const cookie = extractCookie(unlockRes);

      // Unauthenticated request while unlocked -> 401
      const unauthRes = await app.request("/api/scheduler");
      expect(unauthRes.status).toBe(401);

      // Add a household member
      const addPersonRes = await app.request("/api/people", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          firstName: "Clara",
          lastName: "Vance",
          emails: ["clara@example.com"],
          addresses: [{ street: "10 Elm St", city: "Columbus", state: "OH", zip: "43215", country: "US" }],
        }),
      });
      expect(addPersonRes.status).toBe(201);

      // Invalid bounds & unknown broker IDs fail closed with 400
      const badTick = await app.request("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ scheduler: { tickIntervalMinutes: 5 } }),
      });
      expect(badTick.status).toBe(400);

      const badBroker = await app.request("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ scheduler: { includeBrokerIds: ["not-a-real-broker"] } }),
      });
      expect(badBroker.status).toBe(400);

      // Enable scheduler via PUT /api/settings
      const saveRes = await app.request("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          scheduler: {
            enabled: true,
            tickIntervalMinutes: 60,
            recheckIntervalDays: 30,
            syncImapReplies: true,
            includeBrokerIds: ["spokeo"],
          },
        }),
      });
      expect(saveRes.status).toBe(200);
      const saveJson = await saveRes.json();
      expect(saveJson.effective.scheduler.enabled).toBe(true);
      expect(saveJson.schedulerState.enabled).toBe(true);
      expect(saveJson.schedulerState.nextTickAt).toBeTruthy();

      // GET /api/scheduler reports duePairsCount and zero PII
      const getSched = await app.request("/api/scheduler", { headers: { Cookie: cookie } });
      expect(getSched.status).toBe(200);
      const schedBody = await getSched.text();
      expect(schedBody).not.toContain("Clara");
      expect(schedBody).not.toContain("Vance");
      expect(schedBody).not.toContain("Columbus");
      const schedJson = JSON.parse(schedBody);
      expect(schedJson.duePairsCount).toBe(1);

      // Trigger TWO concurrent POST /api/scheduler/run-now calls -> atomic admission yields exactly one 202 and one 409
      holdSearch = true;
      const [resA, resB] = await Promise.all([
        app.request("/api/scheduler/run-now", { method: "POST", headers: { Cookie: cookie } }),
        app.request("/api/scheduler/run-now", { method: "POST", headers: { Cookie: cookie } }),
      ]);
      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([202, 409]);

      // Wait until the held search is actively awaiting release, then release it
      await vi.waitFor(() => {
        expect(fakeAdapter.search).toHaveBeenCalledTimes(1);
      });
      releaseSearch();
      await vi.waitFor(async () => {
        const poll = await (await app.request("/api/scheduler", { headers: { Cookie: cookie } })).json();
        expect(poll.state.running).toBe(false);
        expect(poll.state.lastTick?.outcome).toBe("completed");
        expect(poll.state.lastTick?.ranCount).toBe(1);
      }, { timeout: 5000 });
      expect(optOutSpy).not.toHaveBeenCalled();

      // Start another held search and lock MID-RUN -> immediate abort, zero post-lock state leak
      holdSearch = true;
      const resMid = await app.request("/api/scheduler/run-now", {
        method: "POST",
        headers: { Cookie: cookie },
      });
      expect(resMid.status).toBe(202);
      const lockRes = await app.request("/api/lock", { method: "POST", headers: { Cookie: cookie } });
      expect(lockRes.status).toBe(200);
      releaseSearch();
      const afterLockStatus = await (await app.request("/api/system/status")).json();
      expect(afterLockStatus.scheduler.enabled).toBe(false);
      expect(afterLockStatus.scheduler.nextTickAt).toBeNull();
      expect(afterLockStatus.scheduler.lastOutcome).toBeNull();
      expect(afterLockStatus.scheduler.tickIntervalMinutes).toBe(360);
    } finally {
      cleanup?.();
    }
  });

  it("AC-8: index.html and app.js ship zero-innerHTML scheduler controls and sidebar badge", () => {
    const publicDir = fileURLToPath(new URL("../public", import.meta.url));
    const html = readFileSync(join(publicDir, "index.html"), "utf8");
    const appJs = readFileSync(join(publicDir, "app.js"), "utf8");

    expect(html).toContain('id="status-scheduler"');
    expect(html).toContain('id="setting-scheduler-enabled"');
    expect(html).toContain('id="setting-scheduler-interval"');
    expect(html).toContain('id="setting-scheduler-recheck-days"');
    expect(html).toContain('id="setting-scheduler-sync-imap"');
    expect(html).toContain('id="btn-scheduler-run-now"');
    expect(appJs).toContain("/api/scheduler/run-now");
    expect(appJs).not.toContain("innerHTML");
  });
});
