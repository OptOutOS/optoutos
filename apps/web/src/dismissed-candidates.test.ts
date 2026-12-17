import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Page } from "playwright";
import { BrokerThrottler, type BrokerAdapter, type SearchCandidate } from "@abrogare/core";
import { buildServer as rawBuildServer } from "./server.js";
import { withCookieJar } from "./test-cookie-jar.js";

const buildServer: typeof rawBuildServer = (options) => withCookieJar(rawBuildServer(options));

const fakePage = {} as Page;

function makeSearchAdapter(brokerId: string, candidates: SearchCandidate[]): BrokerAdapter {
  return {
    brokerId,
    brokerName: brokerId,
    method: "form",
    searchUrl: `https://www.${brokerId}.example`,
    optOutUrl: `https://www.${brokerId}.example/optout`,
    searchFields: ["firstName", "lastName"],
    requiredFields: ["firstName", "lastName", "emails"],
    search: vi.fn(async () => candidates),
    optOut: vi.fn(async () => ({
      broker: brokerId,
      status: "submitted" as const,
      timestamp: new Date().toISOString(),
      evidence: {},
    })),
  };
}

async function waitForRunCompletion(app: ReturnType<typeof buildServer>, jobId: string) {
  for (let i = 0; i < 150; i++) {
    const res = await app.request(`/api/runs/${jobId}`);
    const body = (await res.json()) as { status: string; results: unknown[] };
    if (body.status !== "running") return body;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Timed out waiting for run job");
}

describe("Web API — dismissed candidates ('Not me') and cross-broker doppelgänger rescoring", () => {
  let dir: string;
  let origStorePath: string | undefined;
  let origBwsToken: string | undefined;
  let origBwsSecret: string | undefined;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "abrogare-web-dismiss-"));
    origStorePath = process.env.ABROGARE_WEB_STORE_PATH;
    origBwsToken = process.env.BWS_ACCESS_TOKEN;
    origBwsSecret = process.env.ABROGARE_BWS_SECRET_ID;
    process.env.ABROGARE_WEB_STORE_PATH = join(dir, "household.enc.json");
    delete process.env.BWS_ACCESS_TOKEN;
    delete process.env.ABROGARE_BWS_SECRET_ID;
  });

  afterEach(async () => {
    if (origStorePath === undefined) delete process.env.ABROGARE_WEB_STORE_PATH;
    else process.env.ABROGARE_WEB_STORE_PATH = origStorePath;
    if (origBwsToken === undefined) delete process.env.BWS_ACCESS_TOKEN;
    else process.env.BWS_ACCESS_TOKEN = origBwsToken;
    if (origBwsSecret === undefined) delete process.env.ABROGARE_BWS_SECRET_ID;
    else process.env.ABROGARE_BWS_SECRET_ID = origBwsSecret;
    await rm(dir, { recursive: true, force: true });
  });

  it("dismisses a candidate, live-rescores in-memory jobs across brokers, suppresses on future runs, and supports restore", async () => {
    const spokeoCandidates: SearchCandidate[] = [
      {
        candidateId: "sp-tx-78",
        profileUrl: "https://www.spokeo.example/John-Smith/TX/Temple/1",
        observedName: "John Clifford Smith",
        observedCity: "Temple",
        observedState: "TX",
        observedAgeRange: "78",
        observedRelatives: ["George R Smith"],
      },
    ];
    const inteliusCandidates: SearchCandidate[] = [
      {
        candidateId: "in-tx-78",
        profileUrl: "https://www.intelius.example/people/john-smith-tx",
        observedName: "John C Smith",
        observedCity: "Temple",
        observedState: "TX",
        observedAgeRange: "78",
        observedRelatives: ["George R Smith"],
      },
    ];
    const adapters: Record<string, BrokerAdapter> = {
      spokeo: makeSearchAdapter("spokeo", spokeoCandidates),
      intelius: makeSearchAdapter("intelius", inteliusCandidates),
    };

    const app = buildServer({
      withBrowserPage: async (fn) => fn(fakePage),
      getAdapter: (id) => adapters[id],
      throttler: new BrokerThrottler({ minDelayMs: 0, jitterMs: 0 }),
    });

    // Unlock and create person
    await app.request("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passphrase: "test-passphrase-1234", confirmPassphrase: "test-passphrase-1234" }),
    });

    const createRes = await app.request("/api/people", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        firstName: "John",
        middleName: "Edward",
        lastName: "Smith",
        dateOfBirth: "1985-04-12",
        addresses: [{ street: "123 Main St", city: "Seattle", state: "WA", zip: "98101" }],
      }),
    });
    const person = (await createRes.json()) as { id: string };

    // Initial search across both brokers
    const startRun = await app.request(`/api/people/${person.id}/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brokerIds: ["spokeo", "intelius"], mode: "search-only" }),
    });
    const { jobId } = (await startRun.json()) as { jobId: string };
    await waitForRunCompletion(app, jobId);

    // Dismiss the Spokeo doppelgänger
    const dismissRes = await app.request(`/api/people/${person.id}/dismissed-candidates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        brokerId: "spokeo",
        candidateId: "sp-tx-78",
        profileUrl: spokeoCandidates[0].profileUrl,
        observedName: spokeoCandidates[0].observedName,
        observedCity: spokeoCandidates[0].observedCity,
        observedState: spokeoCandidates[0].observedState,
        observedAgeRange: spokeoCandidates[0].observedAgeRange,
        observedRelatives: spokeoCandidates[0].observedRelatives,
      }),
    });
    expect(dismissRes.status).toBe(200);
    const dismissBody = (await dismissRes.json()) as { dismissedCandidates: unknown[] };
    expect(dismissBody.dismissedCandidates).toHaveLength(1);

    // In-memory run job should be live-rescored: Spokeo record dismissed, Intelius record flagged as doppelgänger
    const refreshedJob = (await (await app.request(`/api/runs/${jobId}`)).json()) as {
      results: Array<{
        broker: string;
        status: string;
        scoredCandidates: Array<{ dismissed?: boolean; score: number; doppelgangerMatch?: { fromBrokerId: string } }>;
      }>;
    };
    const spRes = refreshedJob.results.find((r) => r.broker === "spokeo")!;
    const inRes = refreshedJob.results.find((r) => r.broker === "intelius")!;
    expect(spRes.scoredCandidates[0].dismissed).toBe(true);
    expect(spRes.scoredCandidates[0].score).toBe(0);
    expect(inRes.scoredCandidates[0].doppelgangerMatch?.fromBrokerId).toBe("spokeo");

    // GET list returns persisted dismissal
    const listRes = await app.request(`/api/people/${person.id}/dismissed-candidates`);
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toHaveLength(1);

    // Future run on Spokeo suppresses the dismissed candidate
    const secondRun = await app.request(`/api/people/${person.id}/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brokerIds: ["spokeo"], mode: "search-only" }),
    });
    const secondJob = (await waitForRunCompletion(app, ((await secondRun.json()) as { jobId: string }).jobId)) as {
      results: Array<{ status: string; evidence: { dismissedCount?: number } }>;
    };
    expect(secondJob.results[0].status).toBe("no_match_found");
    expect(secondJob.results[0].evidence.dismissedCount).toBe(1);

    // Restore undo removes dismissal and re-scores in-memory job
    const restoreRes = await app.request(`/api/people/${person.id}/dismissed-candidates`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brokerId: "spokeo", candidateId: "sp-tx-78" }),
    });
    expect(restoreRes.status).toBe(200);
    const listAfter = await (await app.request(`/api/people/${person.id}/dismissed-candidates`)).json();
    expect(listAfter).toEqual([]);
  });
});
