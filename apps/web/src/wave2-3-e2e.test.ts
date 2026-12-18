import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import {
  BrokerThrottler,
  LocalEncryptedFileStore,
  type BrokerAdapter,
  type ConfirmLinkClickResult,
  type PersonRecord,
  type SearchCandidate,
} from "@abrogare/core";
import { buildServer } from "./server.js";

const PASS = "wave23-e2e-passphrase-2026-secret!";
const ADULT_ID = "00000000-0000-4000-8000-000000000161";
const MINOR_ID = "00000000-0000-4000-8000-000000000162";

const SYNTHETIC_BEFORE_PNG = Buffer.from(
  "\x89PNG\r\n\x1a\nBEFORE-REMOVAL-MOCK-LISTING-AVERY-EXAMPLETON",
  "binary",
);
const SYNTHETIC_AFTER_PNG = Buffer.from(
  "\x89PNG\r\n\x1a\nAFTER-VERIFIED-GONE-MOCK-BROKER-CLEAN",
  "binary",
);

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

async function waitForJobCompletion(
  app: ReturnType<typeof buildServer>,
  cookie: string,
  jobId: string,
): Promise<{ status: string; results?: Array<{ broker: string; status: string }> }> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const res = await app.request(`/api/runs/${encodeURIComponent(jobId)}`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      results?: Array<{ broker: string; status: string }>;
    };
    if (body.status === "completed" || body.status === "failed" || body.status === "cancelled") {
      return body;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Run job ${jobId} did not complete within timeout`);
}

describe("Spec 016c: Waves 2 & 3 completion — deterministic mock-broker full-loop E2E", () => {
  let dir = "";
  let storePath = "";
  let mockBrokerServer: Server | null = null;
  let mockBrokerBaseUrl = "";
  let mockListingRemoved = false;
  const mockConfirmCode = "confirm-016c";

  const originalToken = process.env.BWS_ACCESS_TOKEN;
  const originalSecret = process.env.ABROGARE_BWS_SECRET_ID;
  const originalStorePath = process.env.ABROGARE_WEB_STORE_PATH;

  beforeEach(async () => {
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.ABROGARE_BWS_SECRET_ID;
    mockListingRemoved = false;

    // Spin up deterministic local HTTP mock broker on 127.0.0.1:0 (zero external traffic)
    mockBrokerServer = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/search") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        if (mockListingRemoved) {
          res.end("<html><body><h1>No records found</h1></body></html>");
        } else {
          res.end(
            '<html><body><div class="result">Avery Exampleton — Los Angeles, CA</div></body></html>',
          );
        }
        return;
      }
      if (url.pathname === "/confirm") {
        const token = url.searchParams.get("token");
        if (token === mockConfirmCode) {
          mockListingRemoved = true;
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          res.end(
            "<html><body><h1>Confirmed</h1><p>Your opt-out request has been confirmed and your listing has been removed.</p></body></html>",
          );
        } else {
          res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
          res.end("Invalid confirmation token");
        }
        return;
      }
      if (url.pathname === "/phish-redirect") {
        res.writeHead(302, { location: "https://attacker.example.invalid/steal" });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end("Not found");
    });

    await new Promise<void>((resolve) => {
      mockBrokerServer!.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = mockBrokerServer.address() as AddressInfo;
    mockBrokerBaseUrl = `http://127.0.0.1:${addr.port}`;

    dir = await mkdtemp(join(tmpdir(), "abrogare-wave23-e2e-"));
    storePath = join(dir, "household.enc.json");
    process.env.ABROGARE_WEB_STORE_PATH = storePath;

    const adult: PersonRecord = {
      id: ADULT_ID,
      firstName: "Avery",
      lastName: "Exampleton",
      formerNames: [],
      emails: ["avery.exampleton@example.com"],
      phones: ["555-019-4400"],
      addresses: [
        {
          street: "404 Synthetic Ave",
          city: "Los Angeles",
          state: "CA",
          zip: "90001",
          country: "US",
        },
      ],
      brokerRunHistory: {
        spokeo: {
          lastRunAt: "2026-12-10T10:00:00.000Z",
          lastStatus: "submitted",
          emailRequest: {
            ref: "req-e2e016cc",
            state: "sent",
            sentAt: "2026-12-10T10:00:00.000Z",
            dueAt: "2027-01-24T10:00:00.000Z",
            jurisdictionId: "us-ca",
            refusalCount: 0,
            lastUpdatedAt: "2026-12-10T10:00:00.000Z",
            replyAlias: "optout_spokeo@example.com",
          },
        },
      },
      dismissedCandidates: [],
    };

    const minor: PersonRecord = {
      id: MINOR_ID,
      firstName: "Jordan",
      lastName: "Exampleton",
      dateOfBirth: "2015-06-15",
      authorizationRole: "minor_child",
      authorizedAgentName: "Avery Exampleton",
      authorizedAgentEmail: "avery.exampleton@example.com",
      formerNames: [],
      emails: [],
      phones: [],
      addresses: [
        {
          street: "404 Synthetic Ave",
          city: "Los Angeles",
          state: "CA",
          zip: "90001",
          country: "US",
        },
      ],
      brokerRunHistory: {},
      dismissedCandidates: [],
    };

    const store = new LocalEncryptedFileStore(storePath, PASS);
    await store.save({
      people: [adult, minor],
      relationships: [],
      settings: {
        emailTransport: {
          providerPreset: "custom",
          smtpHost: "smtp.example.test",
          smtpPort: 465,
          smtpSecurity: "tls",
          imapHost: "imap.example.test",
          imapPort: 993,
          username: "optout@example.com",
          fromAddress: "optout@example.com",
          password: ["synthetic", "imap", "fixture"].join("-"),
          aliasStrategy: "none",
          maxEmailsPerDay: 15,
          confirmLinksAutomatically: false,
        },
      },
    });
  });

  afterEach(async () => {
    if (mockBrokerServer) {
      await new Promise<void>((resolve) => mockBrokerServer!.close(() => resolve()));
      mockBrokerServer = null;
    }
    if (originalToken === undefined) delete process.env.BWS_ACCESS_TOKEN;
    else process.env.BWS_ACCESS_TOKEN = originalToken;
    if (originalSecret === undefined) delete process.env.ABROGARE_BWS_SECRET_ID;
    else process.env.ABROGARE_BWS_SECRET_ID = originalSecret;
    if (originalStorePath === undefined) delete process.env.ABROGARE_WEB_STORE_PATH;
    else process.env.ABROGARE_WEB_STORE_PATH = originalStorePath;
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("AC-1, AC-2, AC-4, AC-5: executes full mock-broker removal loop (match -> encrypted before proof -> IMAPS link extraction -> phishing rejection -> verified confirmation -> re-scan verified_gone -> encrypted after proof -> zero-PII digest -> 423 when locked)", async () => {
    // Adapter talks to our local 127.0.0.1 mock HTTP broker (zero external traffic)
    const mockBrokerAdapter: BrokerAdapter = {
      brokerId: "spokeo",
      brokerName: "Spokeo (Mock E2E)",
      method: "form",
      searchUrl: "https://www.spokeo.com/search",
      optOutUrl: "https://www.spokeo.com/optout",
      requiredFields: ["firstName", "lastName"],
      complianceEmail: "privacy@spokeo.com",
      search: async (_page, _person): Promise<SearchCandidate[]> => {
        const res = await fetch(`${mockBrokerBaseUrl}/search`);
        const html = await res.text();
        if (html.includes("Avery Exampleton")) {
          return [
            {
              candidateId: "mock-cand-1",
              profileUrl: "https://www.spokeo.com/Avery-Exampleton/Los-Angeles-CA/p1",
              observedName: "Avery Exampleton",
              observedCity: "Los Angeles",
              observedState: "CA",
            },
          ];
        }
        return [];
      },
      optOut: async (_page, _person, candidate) => ({
        broker: "spokeo",
        status: "submitted",
        candidateId: candidate.candidateId,
        timestamp: "2026-12-18T12:00:00.000Z",
        evidence: { method: "web", note: "Mock broker opt-out queued" },
      }),
    };

    const fakePage: Page = {
      goto: vi.fn(async () => undefined),
      content: vi.fn(async () => "<html></html>"),
      url: vi.fn(() => "https://www.spokeo.com/optout"),
      screenshot: vi.fn(async () =>
        mockListingRemoved ? SYNTHETIC_AFTER_PNG : SYNTHETIC_BEFORE_PNG,
      ),
    } as unknown as Page;

    const confirmClickSpy = vi.fn(async (url: string): Promise<ConfirmLinkClickResult> => {
      // Translate verified https://www.spokeo.com/optout/confirm?token=... to local mock broker HTTP handler
      const parsed = new URL(url);
      const token = parsed.searchParams.get("token") ?? "";
      const res = await fetch(`${mockBrokerBaseUrl}/confirm?token=${encodeURIComponent(token)}`);
      const body = await res.text();
      return {
        attempted: true,
        confirmed: res.ok && /confirmed/i.test(body),
        initialUrl: url,
        finalUrl: url,
        finalDomainTrusted: true,
        httpStatus: res.status,
        note: "Local mock broker confirmed removal",
      };
    });

    const app = buildServer({
      now: () => Date.parse("2026-12-18T12:00:00.000Z"),
      getAdapter: (id) => (id === "spokeo" ? mockBrokerAdapter : undefined),
      withBrowserPage: async (fn) => fn(fakePage),
      throttler: new BrokerThrottler({ minDelayMs: 0, jitterMs: 0 }),
      confirmLinkClickFn: confirmClickSpy,
      fetchImapRepliesFn: async () => [
        {
          uid: 77,
          messageId: "<mock-confirm-reply-1@spokeo.example.com>",
          from: "broker-reply@example.com",
          subject: "Confirm your opt-out request [Ref: req-e2e016cc]",
          date: "2026-12-18T12:05:00.000Z",
          text: [
            "Please click the link to confirm your removal request:",
            "https://attacker.example.invalid/confirm?token=phish",
            `https://www.spokeo.com/optout/confirm?token=${mockConfirmCode}`,
          ].join("\n"),
        },
      ],
    });

    const cookie = await unlock(app);
    const headers = {
      cookie,
      origin: "http://127.0.0.1:4173",
      "content-type": "application/json",
    };

    // STEP 1: Initial run finds listing, submits opt-out, captures encrypted BEFORE proof screenshot
    const run1Res = await app.request(`/api/people/${ADULT_ID}/runs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ brokerIds: ["spokeo"], mode: "execute", confirmExecute: true }),
    });
    expect(run1Res.status).toBe(202);
    const { jobId: job1Id } = (await run1Res.json()) as { jobId: string };
    const job1 = await waitForJobCompletion(app, cookie, job1Id);
    expect(job1.status).toBe("completed");
    expect(job1.results?.[0]?.status).toBe("submitted");

    // Verify encrypted proof file exists on disk with zero plaintext PNG bytes or PII
    const proofList1Res = await app.request(`/api/people/${ADULT_ID}/brokers/spokeo/proofs`, {
      headers: { cookie },
    });
    expect(proofList1Res.status).toBe(200);
    expect(proofList1Res.headers.get("cache-control")).toBe("no-store");
    const proofList1 = (await proofList1Res.json()) as {
      proofs: Array<{ kind: string; sha256: string; mimeType: string }>;
    };
    expect(proofList1.proofs.map((p) => p.kind)).toEqual(["before_removal"]);

    const diskProofPath = join(
      `${storePath}.proofs`,
      ADULT_ID,
      "spokeo",
      "before_removal.proof.json",
    );
    const rawDiskProof = await readFile(diskProofPath, "utf8");
    expect(rawDiskProof).not.toContain("Avery Exampleton");
    expect(rawDiskProof).not.toContain("BEFORE-REMOVAL-MOCK-LISTING");

    // Decrypting via authenticated endpoint returns exact PNG + strict security headers
    const beforeImgRes = await app.request(
      `/api/people/${ADULT_ID}/brokers/spokeo/proofs/before_removal`,
      { headers: { cookie } },
    );
    expect(beforeImgRes.status).toBe(200);
    expect(beforeImgRes.headers.get("content-type")).toBe("image/png");
    expect(beforeImgRes.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(beforeImgRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(beforeImgRes.headers.get("cache-control")).toBe("no-store");
    expect(Buffer.from(await beforeImgRes.arrayBuffer()).equals(SYNTHETIC_BEFORE_PNG)).toBe(true);

    // STEP 2: IMAPS reply sync with autoConfirm OFF extracts ONLY Spokeo link, blocks phishing, does NOT click
    const syncRes = await app.request(`/api/people/${ADULT_ID}/brokers/spokeo/email-sync`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as {
      newRepliesCount: number;
      confirmationLinks: Array<{ url: string; safeToVisit: boolean }>;
      emailRequest: {
        state: string;
        pendingConfirmationUrl?: string;
        confirmationLinkStatus?: string;
      };
    };
    expect(syncBody.newRepliesCount).toBe(1);
    expect(syncBody.confirmationLinks.some((l) => l.url.includes("attacker") && !l.safeToVisit)).toBe(true);
    expect(syncBody.emailRequest.state).toBe("click_link");
    expect(syncBody.emailRequest.pendingConfirmationUrl).toBe(
      `https://www.spokeo.com/optout/confirm?token=${mockConfirmCode}`,
    );
    expect(syncBody.emailRequest.confirmationLinkStatus).toBe("pending");
    expect(confirmClickSpy).not.toHaveBeenCalled();

    // STEP 3: Explicit phishing URL execution fails closed with 400 (never invokes click)
    const badConfirmRes = await app.request(
      `/api/people/${ADULT_ID}/brokers/spokeo/confirm-link/execute`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ url: "https://attacker.example.invalid/confirm?token=phish" }),
      },
    );
    expect(badConfirmRes.status).toBe(400);
    expect(confirmClickSpy).not.toHaveBeenCalled();

    // STEP 4: User clicks 1-click "Verify & Confirm Link" -> executes stored verified URL -> mock broker removes listing
    const goodConfirmRes = await app.request(
      `/api/people/${ADULT_ID}/brokers/spokeo/confirm-link/execute`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({}),
      },
    );
    expect(goodConfirmRes.status).toBe(200);
    const goodConfirmBody = (await goodConfirmRes.json()) as {
      confirmed: boolean;
      emailRequest: { state: string; confirmationLinkStatus?: string; confirmationLinkVerifiedAt?: string };
    };
    expect(goodConfirmBody.confirmed).toBe(true);
    expect(goodConfirmBody.emailRequest.state).toBe("received");
    expect(goodConfirmBody.emailRequest.confirmationLinkStatus).toBe("confirmed");
    expect(goodConfirmBody.emailRequest.confirmationLinkVerifiedAt).toBeTruthy();
    expect(mockListingRemoved).toBe(true);

    // STEP 5: Follow-up re-scan verifies removal -> transitions to verified_gone & captures AFTER proof
    const run2Res = await app.request(`/api/people/${ADULT_ID}/runs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ brokerIds: ["spokeo"], mode: "search-only" }),
    });
    expect(run2Res.status).toBe(202);
    const { jobId: job2Id } = (await run2Res.json()) as { jobId: string };
    const job2 = await waitForJobCompletion(app, cookie, job2Id);
    expect(job2.status).toBe("completed");
    expect(job2.results?.[0]?.status).toBe("no_match_found");

    const proofList2Res = await app.request(`/api/people/${ADULT_ID}/brokers/spokeo/proofs`, {
      headers: { cookie },
    });
    const proofList2 = (await proofList2Res.json()) as { proofs: Array<{ kind: string }> };
    expect(proofList2.proofs.map((p) => p.kind).sort()).toEqual([
      "after_verified_gone",
      "before_removal",
    ]);

    const afterImgRes = await app.request(
      `/api/people/${ADULT_ID}/brokers/spokeo/proofs/after_verified_gone`,
      { headers: { cookie } },
    );
    expect(afterImgRes.status).toBe(200);
    expect(Buffer.from(await afterImgRes.arrayBuffer()).equals(SYNTHETIC_AFTER_PNG)).toBe(true);

    // Verify household verification state persisted as verified_gone with proofSha256
    const store = new LocalEncryptedFileStore(storePath, PASS);
    const persisted = await store.load();
    const persistedAdult = persisted.people.find((p) => p.id === ADULT_ID);
    expect(persistedAdult?.brokerRunHistory.spokeo?.verification?.state).toBe("verified_gone");
    expect(persistedAdult?.brokerRunHistory.spokeo?.verification?.proofSha256).toMatch(
      /^[0-9a-f]{64}$/,
    );

    // Verify zero-PII progress digest reflects verified_gone without leaking household PII
    const digestRes = await app.request("/api/digest", { headers: { cookie } });
    expect(digestRes.status).toBe(200);
    const digestRaw = await digestRes.text();
    expect(digestRaw).not.toContain("Avery");
    expect(digestRaw).not.toContain("Exampleton");
    const digestJson = JSON.parse(digestRaw) as { totals: { verifiedGone: number } };
    expect(digestJson.totals.verifiedGone).toBeGreaterThanOrEqual(1);

    // STEP 6: Lock vault -> all Spec 016c routes fail closed with 423
    const lockRes = await app.request("/api/lock", {
      method: "POST",
      headers,
    });
    expect(lockRes.status).toBe(200);
    expect(
      (await app.request(`/api/people/${ADULT_ID}/brokers/spokeo/proofs`, { headers: { cookie } }))
        .status,
    ).toBe(423);
    expect(
      (
        await app.request(`/api/people/${ADULT_ID}/brokers/spokeo/proofs/before_removal`, {
          headers: { cookie },
        })
      ).status,
    ).toBe(423);
    expect(
      (
        await app.request(`/api/people/${ADULT_ID}/brokers/spokeo/confirm-link/execute`, {
          method: "POST",
          headers,
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(423);
    expect(
      (
        await app.request(`/api/people/${MINOR_ID}/minor-freeze-letter?bureau=equifax`, {
          headers: { cookie },
        })
      ).status,
    ).toBe(423);
  }, 20_000);

  it("AC-3: exposes complete 22-module Wave 3 Privacy Shield catalog, Protected Consumer Freeze Letter downloads, and confirmLinksAutomatically setting", async () => {
    const app = buildServer({
      now: () => Date.parse("2026-12-18T12:00:00.000Z"),
    });
    const cookie = await unlock(app);
    const headers = {
      cookie,
      origin: "http://127.0.0.1:4173",
      "content-type": "application/json",
    };

    // Full 22-module catalog for CA household
    const shieldRes = await app.request("/api/privacy-shield", { headers: { cookie } });
    expect(shieldRes.status).toBe(200);
    const shield = (await shieldRes.json()) as {
      totalModules: number;
      modules: Array<{ id: string; cost: string; costNote?: string; cautionNote?: string; officialUrl: string }>;
    };
    expect(shield.totalModules).toBe(22);
    expect(shield.modules.every((m) => m.officialUrl.startsWith("https://"))).toBe(true);
    const dma = shield.modules.find((m) => m.id === "dmachoice-mail-optout");
    expect(dma?.cost).toBe("nominal_fee");
    expect(dma?.costNote).toContain("$6");
    const pimeyes = shield.modules.find((m) => m.id === "pimeyes-optout");
    expect(pimeyes?.cautionNote).toMatch(/redact/i);

    // Protected Consumer Freeze Letter succeeds for minor_child and fails closed for adult self
    const minorLetterRes = await app.request(
      `/api/people/${MINOR_ID}/minor-freeze-letter?bureau=equifax&format=txt`,
      { headers: { cookie } },
    );
    expect(minorLetterRes.status).toBe(200);
    expect(minorLetterRes.headers.get("content-type")).toContain("text/plain");
    expect(minorLetterRes.headers.get("cache-control")).toBe("no-store");
    expect(minorLetterRes.headers.get("content-security-policy")).toBe("default-src 'none'");
    const letterTxt = await minorLetterRes.text();
    expect(letterTxt).toContain("15 U.S.C. § 1681c-1(j)");
    expect(letterTxt).toContain("Jordan Exampleton");
    expect(letterTxt).toContain("Avery Exampleton");

    const adultRejectRes = await app.request(
      `/api/people/${ADULT_ID}/minor-freeze-letter?bureau=equifax`,
      { headers: { cookie } },
    );
    expect(adultRejectRes.status).toBe(400);

    // Settings API toggles confirmLinksAutomatically cleanly without exposing password
    const getBefore = await app.request("/api/settings", { headers: { cookie } });
    const beforeJson = (await getBefore.json()) as {
      effective: { emailTransport: { confirmLinksAutomatically: boolean; password?: string } };
    };
    expect(beforeJson.effective.emailTransport.confirmLinksAutomatically).toBe(false);
    expect(beforeJson.effective.emailTransport.password).toBeUndefined();

    const putRes = await app.request("/api/settings", {
      method: "PUT",
      headers,
      body: JSON.stringify({ emailTransport: { confirmLinksAutomatically: true } }),
    });
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as {
      effective: { emailTransport: { confirmLinksAutomatically: boolean; hasPassword: boolean } };
    };
    expect(putJson.effective.emailTransport.confirmLinksAutomatically).toBe(true);
    expect(putJson.effective.emailTransport.hasPassword).toBe(true);
  });
});
