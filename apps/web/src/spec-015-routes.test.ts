import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalEncryptedFileStore } from "@abrogare/core";
import { buildServer } from "./server.js";

const PASS = "spec015-test-passphrase-9876543210";
const PERSON_ID = "00000000-0000-4000-8000-000000000015";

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

describe("Spec 015 Web API routes (digest, HTML complaint packet, cascade, confirm-link inspect)", () => {
  let dir = "";
  let storePath = "";
  const originalToken = process.env.BWS_ACCESS_TOKEN;
  const originalSecret = process.env.ABROGARE_BWS_SECRET_ID;
  const originalStorePath = process.env.ABROGARE_WEB_STORE_PATH;

  beforeEach(async () => {
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.ABROGARE_BWS_SECRET_ID;
    dir = await mkdtemp(join(tmpdir(), "abrogare-web-spec015-"));
    storePath = join(dir, "household.enc.json");
    process.env.ABROGARE_WEB_STORE_PATH = storePath;
    const store = new LocalEncryptedFileStore(storePath, PASS);
    await store.save({
      people: [
        {
          id: PERSON_ID,
          firstName: "Jordan",
          lastName: "Synthetic",
          formerNames: [],
          emails: ["jordan.synthetic@example.com"],
          phones: ["555-010-4422"],
          addresses: [
            {
              street: "100 Test Way",
              city: "Sacramento",
              state: "CA",
              zip: "95814",
              country: "US",
            },
          ],
          brokerRunHistory: {
            spokeo: {
              lastRunAt: "2026-12-17T00:00:00.000Z",
              lastStatus: "dry_run_match_found",
              emailRequest: {
                ref: "req-55667788",
                state: "done_claimed",
                sentAt: "2026-10-01T00:00:00.000Z",
                dueAt: "2026-11-15T00:00:00.000Z",
                refusalCount: 0,
                lastUpdatedAt: "2026-10-20T00:00:00.000Z",
                transport: "smtp",
              },
              verification: {
                state: "reappeared",
                verifiedAt: "2026-12-17T00:00:00.000Z",
                verifiedGoneAt: "2026-11-01T00:00:00.000Z",
                reappearedAt: "2026-12-17T00:00:00.000Z",
                verificationCount: 2,
                reappearanceCount: 1,
              },
            },
          },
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

  it("AC-6 & AC-7: serves zero-PII /api/digest, standalone HTML complaint packet with CSP, cascade suppression, and confirm-link safety check", async () => {
    const app = buildServer({
      now: () => Date.parse("2026-12-17T12:00:00.000Z"),
    });

    // Locked vault returns 423 on /api/digest
    const lockedRes = await app.request("/api/digest");
    expect(lockedRes.status).toBe(423);

    const cookie = await unlock(app);
    const headers = {
      cookie,
      origin: "http://127.0.0.1:4173",
      "content-type": "application/json",
    };

    // 1. GET /api/digest (JSON + Markdown) — zero PII
    const digestRes = await app.request("/api/digest", { headers: { cookie } });
    expect(digestRes.status).toBe(200);
    const digestJson = (await digestRes.json()) as {
      totals: { reappearedAlerts: number };
      reappearedBrokerIds: string[];
      markdown: string;
    };
    expect(digestJson.totals.reappearedAlerts).toBe(1);
    expect(digestJson.reappearedBrokerIds).toEqual(["spokeo"]);
    expect(JSON.stringify(digestJson)).not.toContain("Jordan");
    expect(JSON.stringify(digestJson)).not.toContain("Synthetic");

    const digestMdRes = await app.request("/api/digest?format=markdown", {
      headers: { cookie },
    });
    expect(digestMdRes.status).toBe(200);
    expect(digestMdRes.headers.get("content-type")).toContain("text/markdown");
    const digestMd = await digestMdRes.text();
    expect(digestMd).toContain("Abrogare Household Privacy Digest (Zero-PII)");

    // 2. GET /api/people/:id/brokers/spokeo/complaint-packet?format=html — strict CSP + verification proof
    const htmlRes = await app.request(
      `/api/people/${PERSON_ID}/brokers/spokeo/complaint-packet?format=html`,
      { headers: { cookie } },
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");
    expect(htmlRes.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    expect(htmlRes.headers.get("x-content-type-options")).toBe("nosniff");
    const htmlBody = await htmlRes.text();
    expect(htmlBody).toContain("Independent Re-Scan Verification Proof");
    expect(htmlBody).toContain("https://reportfraud.ftc.gov/");
    expect(htmlBody).not.toContain("Jordan"); // redacted by default

    // 3. POST /api/people/:id/brokers/intelius/cascade (dryRun then apply)
    const cascadePreview = await app.request(
      `/api/people/${PERSON_ID}/brokers/intelius/cascade`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ dryRun: true }),
      },
    );
    expect(cascadePreview.status).toBe(200);
    const previewJson = (await cascadePreview.json()) as {
      dryRun: boolean;
      updatedBrokerIds: string[];
    };
    expect(previewJson.dryRun).toBe(true);
    expect(previewJson.updatedBrokerIds).toContain("truthfinder");

    const cascadeApply = await app.request(
      `/api/people/${PERSON_ID}/brokers/intelius/cascade`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ dryRun: false }),
      },
    );
    expect(cascadeApply.status).toBe(200);
    const applyJson = (await cascadeApply.json()) as { updatedBrokerIds: string[] };
    expect(applyJson.updatedBrokerIds).toContain("truthfinder");

    // Verify persisted in encrypted store
    const store = new LocalEncryptedFileStore(storePath, PASS);
    const saved = await store.load();
    expect(saved.people[0]?.brokerRunHistory.truthfinder?.verification?.state).toBe(
      "cascade_covered",
    );

    // 4. POST /api/people/:id/brokers/spokeo/confirm-link/inspect
    const inspectRes = await app.request(
      `/api/people/${PERSON_ID}/brokers/spokeo/confirm-link/inspect`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          replyText:
            "Confirm here: https://www.spokeo.com/optout/confirm/abc or phish https://evil.example.org/confirm",
        }),
      },
    );
    expect(inspectRes.status).toBe(200);
    const inspectJson = (await inspectRes.json()) as {
      links: Array<{ url: string; domainTrusted: boolean; safeToVisit: boolean }>;
    };
    expect(inspectJson.links).toHaveLength(2);
    expect(inspectJson.links[0]?.domainTrusted).toBe(true);
    expect(inspectJson.links[0]?.safeToVisit).toBe(true);
    expect(inspectJson.links[1]?.domainTrusted).toBe(false);
    expect(inspectJson.links[1]?.safeToVisit).toBe(false);
  });
});
