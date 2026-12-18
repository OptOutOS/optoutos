import { describe, it, expect, afterEach, vi } from "vitest";
import {
  FlareSolverrClient,
  FlareSolverrError,
  DEFAULT_FLARESOLVERR_TIMEOUT_MS,
  MIN_FLARESOLVERR_TIMEOUT_MS,
  MAX_FLARESOLVERR_TIMEOUT_MS,
  FLARESOLVERR_HTTP_GRACE_MS,
  clampFlareSolverrTimeoutMs,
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

  it("rejects non-local FlareSolverr URLs at point of use (SSRF guard) and preserves upstream HTTP 429", async () => {
    expect(() => new FlareSolverrClient("https://2captcha.com")).toThrow(FlareSolverrError);
    expect(() => new FlareSolverrClient("http://8.8.8.8:8191")).toThrow(FlareSolverrError);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "ok",
          solution: {
            url: "https://www.searchpeoplefree.com/find/jane-doe/tx/austin",
            status: 429,
            headers: {},
            response: "<html><title>Just a moment...</title><body>cf-turnstile Too many requests</body></html>",
            cookies: [],
            userAgent: "Mozilla/5.0",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new FlareSolverrClient("http://127.0.0.1:8191");
    const solution = await client.solve("https://www.searchpeoplefree.com/find/jane-doe/tx/austin");
    expect(solution.status).toBe(429);
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://127.0.0.1:8191/v1",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("enforces client-side AbortSignal deadline (maxTimeoutMs + FLARESOLVERR_HTTP_GRACE_MS) on hung FlareSolverr responses", async () => {
    expect(FLARESOLVERR_HTTP_GRACE_MS).toBe(15_000);
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementationOnce((_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        if (!capturedSignal) {
          reject(new Error("Missing AbortSignal"));
          return;
        }
        capturedSignal.addEventListener("abort", () => {
          reject(capturedSignal?.reason ?? new DOMException("Timed out", "TimeoutError"));
        });
      });
    });

    const client = new FlareSolverrClient("http://127.0.0.1:8191");
    const started = Date.now();
    await expect(client.solve("https://www.example.com", 40, 20)).rejects.toThrow();
    const elapsedMs = Date.now() - started;
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(true);
    expect(elapsedMs).toBeLessThan(2000);
  });

  it("clamps per-broker solverTimeoutMs overrides into [10_000, 300_000] ms and forwards them in request.get (Issue #112)", async () => {
    expect(MIN_FLARESOLVERR_TIMEOUT_MS).toBe(10_000);
    expect(MAX_FLARESOLVERR_TIMEOUT_MS).toBe(300_000);
    expect(clampFlareSolverrTimeoutMs(500)).toBe(10_000);
    expect(clampFlareSolverrTimeoutMs(150_000)).toBe(150_000);
    expect(clampFlareSolverrTimeoutMs(999_999)).toBe(300_000);
    expect(clampFlareSolverrTimeoutMs(Number.NaN)).toBe(DEFAULT_FLARESOLVERR_TIMEOUT_MS);

    const capturedBodies: Array<{ maxTimeout?: number }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      capturedBodies.push(JSON.parse(String(init?.body ?? "{}")) as { maxTimeout?: number });
      return new Response(
        JSON.stringify({
          status: "ok",
          solution: {
            url: "https://www.mylife.com/pub-multisearch.pubview",
            status: 200,
            headers: {},
            response: "<html><body>ok</body></html>",
            cookies: [],
            userAgent: "Mozilla/5.0",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new FlareSolverrClient("http://127.0.0.1:8191");
    await client.solve("https://www.mylife.com/pub-multisearch.pubview", 150_000);
    await client.solve("https://www.mylife.com/pub-multisearch.pubview", 1_000);
    await client.solve("https://www.mylife.com/pub-multisearch.pubview", 500_000);

    expect(capturedBodies.map((b) => b.maxTimeout)).toEqual([150_000, 10_000, 300_000]);
  });
});
