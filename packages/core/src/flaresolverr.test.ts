import { describe, it, expect, afterEach, vi } from "vitest";
import {
  FlareSolverrClient,
  FlareSolverrError,
  DEFAULT_FLARESOLVERR_TIMEOUT_MS,
  getFlareSolverrTimeoutFromEnv,
} from "./flaresolverr.js";
import { AdvancedBackgroundChecksAdapter } from "./brokers/advancedbackgroundchecks.js";

describe("FlareSolverr / Byparr client resilience", () => {
  const origTimeout = process.env.FLARESOLVERR_TIMEOUT_MS;

  afterEach(() => {
    vi.restoreAllMocks();
    if (origTimeout === undefined) delete process.env.FLARESOLVERR_TIMEOUT_MS;
    else process.env.FLARESOLVERR_TIMEOUT_MS = origTimeout;
  });

  it("uses canonical www.advancedbackgroundchecks.com URL to avoid apex redirect blocks", () => {
    const adapter = new AdvancedBackgroundChecksAdapter();
    expect(adapter.searchUrl).toBe("https://www.advancedbackgroundchecks.com/");
    const desc = adapter.describeSearchRequest({ firstName: "Jane", lastName: "Doe" });
    expect(desc.targetUrl).toBe("https://www.advancedbackgroundchecks.com/find/name/Jane-Doe");
  });

  it("supports configurable FLARESOLVERR_TIMEOUT_MS with 90s default for slower NAS hosts", () => {
    delete process.env.FLARESOLVERR_TIMEOUT_MS;
    expect(DEFAULT_FLARESOLVERR_TIMEOUT_MS).toBe(90000);
    expect(getFlareSolverrTimeoutFromEnv()).toBe(90000);

    process.env.FLARESOLVERR_TIMEOUT_MS = "120000";
    expect(getFlareSolverrTimeoutFromEnv()).toBe(120000);
  });

  it("detects Cloudflare 'Performing security verification' interstitial as still challenged", () => {
    const client = new FlareSolverrClient("http://byparr:8191/");
    expect(
      client.isLikelyStillChallenged("<html><title>Just a moment...</title><body>Performing security verification</body></html>"),
    ).toBe(true);
  });

  it("surfaces Byparr FastAPI 'detail' errors cleanly and strips trailing slashes", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Challenge timed out in Firefox solver" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const client = new FlareSolverrClient("http://byparr:8191///");
    await expect(client.solve("https://www.example.com")).rejects.toThrow(FlareSolverrError);
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://byparr:8191/v1",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("redacts URL paths containing PII names from FlareSolverrError messages so .runs.jsonl stays PII-free", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ status: "error", message: "Error: Error solving the challenge. Timeout after 60.0 seconds." }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new FlareSolverrClient("http://flaresolverr:8191");
    let caught = "";
    try {
      await client.solve("https://www.advancedbackgroundchecks.com/find/name/Jane-Doe?zip=90210");
    } catch (err) {
      caught = err instanceof Error ? err.message : String(err);
    }
    expect(caught).toContain("www.advancedbackgroundchecks.com");
    expect(caught).not.toContain("Jane");
    expect(caught).not.toContain("Doe");
    expect(caught).not.toContain("90210");
  });

  it("redacts URL paths containing PII names when FlareSolverr returns an unresolved challenge body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "ok",
          solution: {
            url: "https://www.advancedbackgroundchecks.com/find/name/Jane-Doe?zip=90210",
            status: 403,
            response: "<html><title>Just a moment...</title><body>cf-turnstile</body></html>",
            cookies: [],
            userAgent: "Mozilla/5.0",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new FlareSolverrClient("http://flaresolverr:8191");
    let caught = "";
    try {
      await client.solve("https://www.advancedbackgroundchecks.com/find/name/Jane-Doe?zip=90210");
    } catch (err) {
      caught = err instanceof Error ? err.message : String(err);
    }
    expect(caught).toContain("www.advancedbackgroundchecks.com");
    expect(caught).not.toContain("Jane");
    expect(caught).not.toContain("Doe");
    expect(caught).not.toContain("90210");
  });
});
