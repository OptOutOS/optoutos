import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LocalEncryptedFileStore,
  loadBundledTierBCatalog,
  updatePersonDropTracking,
} from "@optoutos/core";
import { buildServer } from "./server.js";

const SYNTHETIC_PASS = ["web", "cppa", "passphrase", "007"].join("-");
const WEB_PUBLIC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../public");

function extractCookie(res: Response): string {
  const raw = res.headers.get("set-cookie");
  if (!raw) throw new Error("Expected Set-Cookie header on unlock response");
  return raw.split(";")[0]!;
}

describe("Spec 007 (AC-6, AC-8): First-class CPPA & California Delete Act Web API routes", () => {
  let tempDir: string;
  let storePath: string;
  let cleanup: (() => void) | undefined;
  const origStorePath = process.env.OPTOUTOS_WEB_STORE_PATH;
  const origBwsId = process.env.OPTOUTOS_BWS_SECRET_ID;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "optoutos-cppa-routes-"));
    storePath = join(tempDir, "household.enc.json");
    process.env.OPTOUTOS_WEB_STORE_PATH = storePath;
    delete process.env.OPTOUTOS_BWS_SECRET_ID;
  });

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    if (origStorePath === undefined) delete process.env.OPTOUTOS_WEB_STORE_PATH;
    else process.env.OPTOUTOS_WEB_STORE_PATH = origStorePath;
    if (origBwsId === undefined) delete process.env.OPTOUTOS_BWS_SECRET_ID;
    else process.env.OPTOUTOS_BWS_SECRET_ID = origBwsId;
    rmSync(tempDir, { recursive: true, force: true });
  });

  async function unlockAndSeedCaPerson() {
    const app = buildServer({
      onRegisterCleanup: (fn) => {
        cleanup = fn;
      },
    });

    const unlockRes = await app.request("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passphrase: SYNTHETIC_PASS, confirmPassphrase: SYNTHETIC_PASS }),
    });
    expect(unlockRes.status).toBe(200);
    const cookie = extractCookie(unlockRes);

    const headers = {
      "Content-Type": "application/json",
      Cookie: cookie,
      Origin: "http://127.0.0.1:4173",
    };

    const addRes = await app.request("/api/people", {
      method: "POST",
      headers,
      body: JSON.stringify({
        firstName: "Jane",
        lastName: "Doe",
        emails: ["jane@example.com"],
        phones: ["916-555-0199"],
        addresses: [{ street: "100 Capitol Mall", city: "Sacramento", state: "CA", zip: "95814" }],
        authorizationRole: "authorized_adult",
        writtenPermissionOnFile: true,
        authorizedAgentName: "Alex Agent",
        authorizedAgentEmail: "agent@example.org",
        writtenPermissionSignedAt: "2026-08-01",
      }),
    });
    expect(addRes.status).toBe(201);
    const caPerson = (await addRes.json()) as { id: string };
    return { app, headers, caPerson };
  }

  it("enforces 423 when vault is locked and 401 when unauthenticated on all Spec 007 routes", async () => {
    const app = buildServer({
      onRegisterCleanup: (fn) => {
        cleanup = fn;
      },
    });

    // Locked vault -> 423
    for (const [method, path, body] of [
      ["PUT", "/api/people/p1/drop-tracking", JSON.stringify({ residencyVerified: true })],
      ["GET", "/api/people/p1/authorized-agent-permission", undefined],
      ["GET", "/api/people/p1/brokers/spokeo/complaint-packet", undefined],
    ] as const) {
      const locked = await app.request(path, {
        method,
        headers: body ? { "Content-Type": "application/json", Origin: "http://127.0.0.1:4173" } : {},
        body,
      });
      expect(locked.status).toBe(423);
    }

    // Unlock, then send unauthenticated requests -> 401
    const unlockRes = await app.request("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passphrase: SYNTHETIC_PASS, confirmPassphrase: SYNTHETIC_PASS }),
    });
    expect(unlockRes.status).toBe(200);

    for (const [method, path, body] of [
      ["PUT", "/api/people/p1/drop-tracking", JSON.stringify({ residencyVerified: true })],
      ["GET", "/api/people/p1/authorized-agent-permission", undefined],
      ["GET", "/api/people/p1/brokers/spokeo/complaint-packet", undefined],
    ] as const) {
      const unauth = await app.request(path, {
        method,
        headers: body ? { "Content-Type": "application/json", Origin: "http://127.0.0.1:4173" } : {},
        body,
      });
      expect(unauth.status).toBe(401);
    }
  });

  it("persists California DROP tracking via PUT /api/people/:id/drop-tracking and rejects invalid status codes (400)", async () => {
    const { app, headers, caPerson } = await unlockAndSeedCaPerson();

    const invalidRes = await app.request(`/api/people/${caPerson.id}/drop-tracking`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ lastDropStatus: "invented_status", secretProbeKey: true }),
    });
    expect(invalidRes.status).toBe(400);
    const invalidText = await invalidRes.text();
    expect(invalidText).not.toContain("secretProbeKey");

    const notFoundRes = await app.request("/api/people/does-not-exist/drop-tracking", {
      method: "PUT",
      headers,
      body: JSON.stringify({ residencyVerified: true }),
    });
    expect(notFoundRes.status).toBe(404);

    // Non-California member without existing DROP record is rejected fail-closed (400)
    const waAddRes = await app.request("/api/people", {
      method: "POST",
      headers,
      body: JSON.stringify({
        firstName: "Sam",
        lastName: "Rain",
        emails: ["sam@example.com"],
        addresses: [{ street: "10 Pine St", city: "Seattle", state: "WA", zip: "98101" }],
      }),
    });
    expect(waAddRes.status).toBe(201);
    const waPerson = (await waAddRes.json()) as { id: string };
    const nonCaDropRes = await app.request(`/api/people/${waPerson.id}/drop-tracking`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ residencyVerified: true }),
    });
    expect(nonCaDropRes.status).toBe(400);

    // Non-California member attempting to force jurisdictionId: "us-ca" on draft fails closed (400)
    const nonCaDraftRes = await app.request(`/api/people/${waPerson.id}/brokers/spokeo/email-draft`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        kind: "initial",
        jurisdictionId: "us-ca",
        acknowledgeNonPublicBroker: true,
      }),
    });
    expect(nonCaDraftRes.status).toBe(400);

    const okRes = await app.request(`/api/people/${caPerson.id}/drop-tracking`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        submittedAt: "2026-08-15T12:00:00.000Z",
        residencyVerified: true,
        lastDropStatus: "record_deleted",
        authorizedAgentDisclosed: true,
      }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");
    const payload = (await okRes.json()) as {
      id: string;
      person?: unknown;
      dropTracking?: { canAmendOrCancelAt?: string; lastDropStatus?: string };
      activeDropCycleDays: number;
    };
    expect(payload.person).toBeUndefined();
    expect(payload.dropTracking?.lastDropStatus).toBe("record_deleted");
    expect(payload.dropTracking?.canAmendOrCancelAt).toBe("2026-09-29T12:00:00.000Z");
    expect([30, 45]).toContain(payload.activeDropCycleDays);

    // Verify encrypted vault persistence directly on disk
    const store = new LocalEncryptedFileStore(storePath, SYNTHETIC_PASS);
    const reloaded = await store.load();
    expect(reloaded.people[0].dropTracking?.residencyVerified).toBe(true);
    expect(reloaded.people[0].dropTracking?.authorizedAgentDisclosed).toBe(true);
  });

  it("serves 11 CCR §§ 7063/7621 authorized-agent written permission letter as JSON and Markdown attachment", async () => {
    const { app, headers, caPerson } = await unlockAndSeedCaPerson();

    const jsonRes = await app.request(`/api/people/${caPerson.id}/authorized-agent-permission`, {
      headers,
    });
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get("cache-control")).toBe("no-store");
    const json = (await jsonRes.json()) as { markdown: string; filename: string };
    expect(json.markdown).toContain("11 CCR § 7063");
    expect(json.markdown).toContain("11 CCR § 7621");
    expect(json.markdown).toContain("Jane Doe");
    expect(json.markdown).toContain("Alex Agent");

    const mdRes = await app.request(
      `/api/people/${caPerson.id}/authorized-agent-permission?format=markdown`,
      { headers },
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get("cache-control")).toBe("no-store");
    expect(mdRes.headers.get("content-disposition")).toMatch(/^attachment; filename="authorized-agent-permission-/);
    expect(await mdRes.text()).toContain("11 CCR § 7063");
  });

  it("drafts CPPA Tier B letter with § 1798.121 Sensitive PI auto-clause, computes statutory deadlines, and exports redacted/unredacted complaint packets", async () => {
    const { app, headers, caPerson } = await unlockAndSeedCaPerson();
    const sensitiveBroker = loadBundledTierBCatalog().entries.find(
      (entry) =>
        Boolean(entry.complianceEmail) &&
        Object.values(entry.disclosures).some((flag) => flag === true),
    );
    expect(sensitiveBroker).toBeDefined();
    if (!sensitiveBroker) return;

    // Complaint packet fails closed (404) before any request is sent
    const missingPacketRes = await app.request(
      `/api/people/${caPerson.id}/brokers/${sensitiveBroker.id}/complaint-packet`,
      { headers },
    );
    expect(missingPacketRes.status).toBe(404);

    // Draft email for flagged California data broker
    const draftRes = await app.request(
      `/api/people/${caPerson.id}/brokers/${sensitiveBroker.id}/email-draft`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          kind: "initial",
          acknowledgeNonPublicBroker: true,
        }),
      },
    );
    expect(draftRes.status).toBe(200);
    const draftPayload = (await draftRes.json()) as {
      draft: {
        referenceId: string;
        body: string;
        sensitivePiCategoriesInvoked: string[];
      };
    };
    expect(draftPayload.draft.sensitivePiCategoriesInvoked.length).toBeGreaterThan(0);
    expect(draftPayload.draft.body).toMatch(/1798\.121/);
    expect(draftPayload.draft.body).not.toContain("100 Capitol Mall");
    expect(draftPayload.draft.body).not.toContain("916-555-0199");

    // Mark email sent so it enters vault tracking
    const markSentRes = await app.request(
      `/api/people/${caPerson.id}/brokers/${sensitiveBroker.id}/email-status`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "mark_sent",
          referenceId: draftPayload.draft.referenceId,
        }),
      },
    );
    expect(markSentRes.status).toBe(200);

    // Default complaint packet is REDACTED and has Cache-Control: no-store
    const redactedRes = await app.request(
      `/api/people/${caPerson.id}/brokers/${sensitiveBroker.id}/complaint-packet`,
      { headers },
    );
    expect(redactedRes.status).toBe(200);
    expect(redactedRes.headers.get("cache-control")).toBe("no-store");
    const redactedText = await redactedRes.text();
    expect(redactedText).toContain(draftPayload.draft.referenceId);
    expect(redactedText).not.toContain("Jane Doe");
    expect(redactedText).not.toContain("jane@example.com");
    expect(redactedText).not.toContain("100 Capitol Mall");

    // Explicit opt-in markdown download includes consumer name/email + city/state, never street/phone
    const filingRes = await app.request(
      `/api/people/${caPerson.id}/brokers/${sensitiveBroker.id}/complaint-packet?format=markdown&includePersonalDetails=true`,
      { headers },
    );
    expect(filingRes.status).toBe(200);
    expect(filingRes.headers.get("cache-control")).toBe("no-store");
    expect(filingRes.headers.get("content-disposition")).toMatch(/^attachment; filename="regulator-evidence-/);
    const filingMd = await filingRes.text();
    expect(filingMd).toContain("Jane Doe");
    expect(filingMd).toContain("jane@example.com");
    expect(filingMd).not.toContain("100 Capitol Mall");
    expect(filingMd).not.toContain("916-555-0199");

    // Dashboard exposes household compliance counts
    const dashRes = await app.request("/api/dashboard", { headers });
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as {
      compliance: { californiaResidentsCount: number; activeDropCycleDays: number };
    };
    expect(dash.compliance.californiaResidentsCount).toBe(1);
    expect([30, 45]).toContain(dash.compliance.activeDropCycleDays);
  });

  it("wires accessible California DROP, statutory clocks, evidence packet, and permission template UI with zero innerHTML (AC-8)", () => {
    const html = readFileSync(join(WEB_PUBLIC_DIR, "index.html"), "utf8");
    const appJs = readFileSync(join(WEB_PUBLIC_DIR, "app.js"), "utf8");

    expect(html).toContain('id="ca-drop-panel"');
    expect(html).toContain('id="drop-status-select"');
    expect(html).toContain('id="btn-save-drop-tracking"');
    expect(html).toContain('id="btn-download-agent-permission"');
    expect(html).toContain("https://consumer.drop.privacy.ca.gov/");

    expect(appJs).toContain("/drop-tracking");
    expect(appJs).toContain("/authorized-agent-permission");
    expect(appJs).toContain("/complaint-packet");
    expect(appJs).toContain("sensitivePiCategoriesInvoked");
    expect(appJs).not.toMatch(/\.innerHTML\s*=/);
    expect(appJs).not.toMatch(/insertAdjacentHTML/);
  });

  it("verifies updatePersonDropTracking is exported cleanly through @optoutos/core", () => {
    expect(typeof updatePersonDropTracking).toBe("function");
  });
});
