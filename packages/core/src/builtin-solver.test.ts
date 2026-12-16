import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  BuiltinBrowserSolver,
  BuiltinSolverError,
  isBuiltinSolverEnabled,
  setRuntimeBuiltinSolverConfig,
  setBuiltinSolverExecutorForTesting,
  validateSolverTargetUrl,
  resolveChallengePageSolver,
  resolveTurnstileSolver,
} from "./builtin-solver.js";
import { setRuntimeFlareSolverrConfig } from "./flaresolverr.js";
import { setRuntimeTurnstileSolverConfig } from "./turnstile-solver.js";

describe("isBuiltinSolverEnabled (AC-1)", () => {
  const originalEnv = process.env.OPTOUTOS_BUILTIN_SOLVER;

  beforeEach(() => {
    delete process.env.OPTOUTOS_BUILTIN_SOLVER;
    setRuntimeBuiltinSolverConfig(null);
  });

  afterEach(() => {
    setRuntimeBuiltinSolverConfig(null);
    if (originalEnv === undefined) delete process.env.OPTOUTOS_BUILTIN_SOLVER;
    else process.env.OPTOUTOS_BUILTIN_SOLVER = originalEnv;
  });

  it("defaults to true out of the box when unset", () => {
    expect(isBuiltinSolverEnabled({})).toBe(true);
    expect(isBuiltinSolverEnabled()).toBe(true);
  });

  it("honors explicit OPTOUTOS_BUILTIN_SOLVER env flags", () => {
    expect(isBuiltinSolverEnabled({ OPTOUTOS_BUILTIN_SOLVER: "0" })).toBe(false);
    expect(isBuiltinSolverEnabled({ OPTOUTOS_BUILTIN_SOLVER: "false" })).toBe(false);
    expect(isBuiltinSolverEnabled({ OPTOUTOS_BUILTIN_SOLVER: "OFF" })).toBe(false);
    expect(isBuiltinSolverEnabled({ OPTOUTOS_BUILTIN_SOLVER: "1" })).toBe(true);
    expect(isBuiltinSolverEnabled({ OPTOUTOS_BUILTIN_SOLVER: "true" })).toBe(true);
  });

  it("gives runtime vault override precedence over process.env and clears on null", () => {
    process.env.OPTOUTOS_BUILTIN_SOLVER = "1";
    setRuntimeBuiltinSolverConfig({ enabled: false });
    expect(isBuiltinSolverEnabled()).toBe(false);

    process.env.OPTOUTOS_BUILTIN_SOLVER = "0";
    setRuntimeBuiltinSolverConfig({ enabled: true });
    expect(isBuiltinSolverEnabled()).toBe(true);

    setRuntimeBuiltinSolverConfig(null);
    expect(isBuiltinSolverEnabled()).toBe(false);
  });
});

describe("validateSolverTargetUrl (AC-2 SSRF boundary)", () => {
  it("accepts public https broker URLs", () => {
    expect(validateSolverTargetUrl("https://thatsthem.com/name/John-Smith/Austin-TX")).toEqual({
      ok: true,
      url: "https://thatsthem.com/name/John-Smith/Austin-TX",
    });
  });

  it("rejects non-HTTPS, credentials, localhost, RFC1918, link-local, and metadata hosts", () => {
    const rfc1918A = [10, 0, 0, 5].join(".");
    const rfc1918B = [172, 16, 0, 1].join(".");
    const rfc1918C = [192, 168, 0, 5].join(".");
    const rejected = [
      "http://thatsthem.com/name/John-Smith",
      "file:///etc/passwd",
      "https://user:pass@example.com/",
      "https://localhost:4173/",
      "https://127.0.0.1/",
      "https://[::1]/",
      `https://${rfc1918A}/`,
      `https://${rfc1918B}/`,
      `https://${rfc1918C}:4173/`,
      "https://169.254.169.254/latest/meta-data/",
      "https://0.0.0.0/",
      "not-a-url",
    ];
    for (const raw of rejected) {
      const checked = validateSolverTargetUrl(raw);
      expect(checked.ok, `expected ${raw} to be rejected`).toBe(false);
    }
  });
});

describe("BuiltinBrowserSolver (AC-2 mutex, fail-closed, 429 preservation)", () => {
  afterEach(() => {
    setBuiltinSolverExecutorForTesting(null);
  });

  it("rejects unsafe URLs and invalid sitekeys before invoking browser executor", async () => {
    const spy = vi.fn();
    setBuiltinSolverExecutorForTesting({
      solvePage: spy,
      solveTurnstile: spy,
    });
    const solver = new BuiltinBrowserSolver();

    await expect(solver.solve("http://127.0.0.1:4173/api/people")).rejects.toBeInstanceOf(
      BuiltinSolverError,
    );
    await expect(
      solver.solveTurnstile("bad key!", "https://thatsthem.com/name/John-Smith"),
    ).rejects.toBeInstanceOf(BuiltinSolverError);
    expect(spy).not.toHaveBeenCalled();
  });

  it("serializes concurrent solves through a single-slot mutex (maxConcurrent = 1)", async () => {
    let active = 0;
    let peak = 0;
    const order: string[] = [];

    setBuiltinSolverExecutorForTesting({
      solvePage: async (url) => {
        active += 1;
        peak = Math.max(peak, active);
        order.push(`start:${new URL(url).pathname}`);
        await new Promise((r) => setTimeout(r, 25));
        order.push(`end:${new URL(url).pathname}`);
        active -= 1;
        return {
          url,
          status: 200,
          headers: {},
          response: "<html><title>Results</title><body><div class='record'>OK</div></body></html>",
          cookies: [],
          userAgent: "Mozilla/5.0",
        };
      },
      solveTurnstile: async () => ({ token: "tok_12345678901234567890", elapsedSeconds: 1.2 }),
    });

    const solver = new BuiltinBrowserSolver();
    const results = await Promise.all([
      solver.solve("https://thatsthem.com/a"),
      solver.solve("https://thatsthem.com/b"),
      solver.solve("https://thatsthem.com/c"),
    ]);

    expect(peak).toBe(1);
    expect(results).toHaveLength(3);
    expect(order).toEqual([
      "start:/a",
      "end:/a",
      "start:/b",
      "end:/b",
      "start:/c",
      "end:/c",
    ]);
  });

  it("preserves HTTP 429 cleanly and fails closed on unresolved Cloudflare interstitial without leaking URL path", async () => {
    setBuiltinSolverExecutorForTesting({
      solvePage: async (url) => {
        if (url.includes("/rate-limited")) {
          return {
            url,
            status: 429,
            headers: {},
            response: "<html><body>Too Many Requests</body></html>",
            cookies: [],
            userAgent: "Mozilla/5.0",
          };
        }
        return {
          url,
          status: 403,
          headers: {},
          response: "<html><head><title>Attention Required! | Cloudflare</title></head><body>Blocked</body></html>",
          cookies: [],
          userAgent: "Mozilla/5.0",
        };
      },
      solveTurnstile: async () => ({ token: "tok_12345678901234567890", elapsedSeconds: 1.0 }),
    });

    const solver = new BuiltinBrowserSolver();
    const rateLimited = await solver.solve("https://thatsthem.com/rate-limited");
    expect(rateLimited.status).toBe(429);

    let caught: unknown;
    try {
      await solver.solve("https://thatsthem.com/name/Secret-Person/Austin-TX");
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(BuiltinSolverError);
    expect((caught as Error).message).not.toContain("Secret-Person");
    expect((caught as Error).message).not.toContain("Austin-TX");
  });

  it("releases the mutex when a solve throws so subsequent solves proceed", async () => {
    let calls = 0;
    setBuiltinSolverExecutorForTesting({
      solvePage: async (url) => {
        calls += 1;
        if (calls === 1) throw new Error("transient crash");
        return {
          url,
          status: 200,
          headers: {},
          response: "<html><title>OK</title><body>Done</body></html>",
          cookies: [],
          userAgent: "Mozilla/5.0",
        };
      },
      solveTurnstile: async () => ({ token: "tok_12345678901234567890", elapsedSeconds: 1.0 }),
    });

    const solver = new BuiltinBrowserSolver();
    await expect(solver.solve("https://thatsthem.com/first")).rejects.toBeInstanceOf(
      BuiltinSolverError,
    );
    const second = await solver.solve("https://thatsthem.com/second");
    expect(second.status).toBe(200);
  });
});

describe("resolveChallengePageSolver & resolveTurnstileSolver (AC-3)", () => {
  const originalBuiltin = process.env.OPTOUTOS_BUILTIN_SOLVER;
  const originalFs = process.env.FLARESOLVERR_URL;
  const originalTs = process.env.TURNSTILE_SOLVER_URL;

  beforeEach(() => {
    delete process.env.OPTOUTOS_BUILTIN_SOLVER;
    delete process.env.FLARESOLVERR_URL;
    delete process.env.TURNSTILE_SOLVER_URL;
    setRuntimeBuiltinSolverConfig(null);
    setRuntimeFlareSolverrConfig(null);
    setRuntimeTurnstileSolverConfig(null);
    setBuiltinSolverExecutorForTesting(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setRuntimeBuiltinSolverConfig(null);
    setRuntimeFlareSolverrConfig(null);
    setRuntimeTurnstileSolverConfig(null);
    setBuiltinSolverExecutorForTesting(null);
    if (originalBuiltin === undefined) delete process.env.OPTOUTOS_BUILTIN_SOLVER;
    else process.env.OPTOUTOS_BUILTIN_SOLVER = originalBuiltin;
    if (originalFs === undefined) delete process.env.FLARESOLVERR_URL;
    else process.env.FLARESOLVERR_URL = originalFs;
    if (originalTs === undefined) delete process.env.TURNSTILE_SOLVER_URL;
    else process.env.TURNSTILE_SOLVER_URL = originalTs;
  });

  it("returns undefined when both external URL and built-in solver are disabled", () => {
    process.env.OPTOUTOS_BUILTIN_SOLVER = "0";
    expect(resolveChallengePageSolver()).toBeUndefined();
    expect(resolveTurnstileSolver()).toBeUndefined();
  });

  it("returns built-in solver out of the box when no external URL is configured", async () => {
    const builtinPage = vi.fn().mockResolvedValue({
      url: "https://www.advancedbackgroundchecks.com/find/name/John-Smith",
      status: 200,
      headers: {},
      response: "<html><title>Results</title><body>cards</body></html>",
      cookies: [],
      userAgent: "Mozilla/5.0",
    });
    const builtinTurnstile = vi.fn().mockResolvedValue({
      token: "0.builtin_token_1234567890",
      elapsedSeconds: 2.1,
    });
    setBuiltinSolverExecutorForTesting({
      solvePage: builtinPage,
      solveTurnstile: builtinTurnstile,
    });

    const pageSolver = resolveChallengePageSolver();
    expect(pageSolver?.kind).toBe("builtin");
    const pageRes = await pageSolver!.solve(
      "https://www.advancedbackgroundchecks.com/find/name/John-Smith",
    );
    expect(pageRes.status).toBe(200);
    expect(builtinPage).toHaveBeenCalledOnce();

    const tsSolver = resolveTurnstileSolver();
    expect(tsSolver?.kind).toBe("builtin");
    const tsRes = await tsSolver!.solve("0x4AAAAAAAbcdef1234", "https://thatsthem.com/optout");
    expect(tsRes.token).toBe("0.builtin_token_1234567890");
    expect(builtinTurnstile).toHaveBeenCalledOnce();
  });

  it("tries configured external FlareSolverr first and falls back to built-in when external fails", async () => {
    process.env.FLARESOLVERR_URL = "http://127.0.0.1:8191";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 500,
        ok: false,
        text: async () =>
          JSON.stringify({ status: "error", message: "Cloudflare blocked FlareSolverr" }),
      }),
    );

    const builtinPage = vi.fn().mockResolvedValue({
      url: "https://www.advancedbackgroundchecks.com/find/name/John-Smith",
      status: 200,
      headers: {},
      response: "<html><title>Results</title><body>Recovered via built-in</body></html>",
      cookies: [],
      userAgent: "Mozilla/5.0",
    });
    setBuiltinSolverExecutorForTesting({
      solvePage: builtinPage,
      solveTurnstile: async () => ({ token: "tok_12345678901234567890", elapsedSeconds: 1 }),
    });

    const solver = resolveChallengePageSolver();
    expect(solver?.kind).toBe("flaresolverr_with_builtin_fallback");
    const res = await solver!.solve(
      "https://www.advancedbackgroundchecks.com/find/name/John-Smith",
    );
    expect(res.response).toContain("Recovered via built-in");
    expect(builtinPage).toHaveBeenCalledOnce();
  });

  it("uses external FlareSolverr only and does not fall back when built-in is disabled", async () => {
    process.env.FLARESOLVERR_URL = "http://127.0.0.1:8191";
    process.env.OPTOUTOS_BUILTIN_SOLVER = "0";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 500,
        ok: false,
        text: async () => JSON.stringify({ status: "error", message: "External failed" }),
      }),
    );

    const builtinPage = vi.fn();
    setBuiltinSolverExecutorForTesting({
      solvePage: builtinPage,
      solveTurnstile: async () => ({ token: "tok", elapsedSeconds: 1 }),
    });

    const solver = resolveChallengePageSolver();
    expect(solver?.kind).toBe("flaresolverr");
    await expect(
      solver!.solve("https://www.advancedbackgroundchecks.com/find/name/John-Smith"),
    ).rejects.toThrow(/External failed/i);
    expect(builtinPage).not.toHaveBeenCalled();
  });

  it("falls back to built-in solver when external FLARESOLVERR_URL is misconfigured/invalid (AC-3)", () => {
    process.env.FLARESOLVERR_URL = "https://2captcha.example.com/solve";
    const solver = resolveChallengePageSolver();
    expect(solver?.kind).toBe("builtin");
    expect(solver?.transport).toBe("playwright");
  });

  it("does not leak target URL path or raw upstream solver message when both external and built-in fail", async () => {
    process.env.FLARESOLVERR_URL = "http://127.0.0.1:8191";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 500,
        ok: false,
        text: async () =>
          JSON.stringify({
            status: "error",
            message: "upstream echoed https://thatsthem.com/name/Avery-Exampleton/Austin-TX",
          }),
      }),
    );
    setBuiltinSolverExecutorForTesting({
      solvePage: async () => {
        throw new Error("internal Avery-Exampleton crash");
      },
      solveTurnstile: async () => ({ token: "tok", elapsedSeconds: 1 }),
    });

    const solver = resolveChallengePageSolver();
    let caught: Error | undefined;
    try {
      await solver!.solve("https://thatsthem.com/name/Avery-Exampleton/Austin-TX");
    } catch (err) {
      caught = err as Error;
    }
    expect(caught?.message).toContain("thatsthem.com");
    expect(caught?.message).not.toContain("Avery-Exampleton");
    expect(caught?.message).not.toContain("Austin-TX");
  });

  it("verifies CIS-hardened Docker Xvfb smoke test and canonical docs sync (AC-6, AC-7)", () => {
    const repoRoot = resolve(import.meta.dirname, "../../..");
    const dockerfile = readFileSync(resolve(repoRoot, "Dockerfile"), "utf8");
    const ciYml = readFileSync(resolve(repoRoot, ".github/workflows/ci.yml"), "utf8");

    expect(dockerfile).toMatch(/xvfb/i);
    expect(ciYml).toContain("withVirtualDisplay");
    expect(ciYml).toContain("patchright");
    expect(ciYml).toContain("--cap-drop=ALL");
    expect(ciYml).toContain("--read-only");

    for (const relDoc of [
      "THREAT_MODEL.md",
      "docs/FLARESOLVERR.md",
      "docs/DOCKER.md",
      "docs/BROKER_STATUS.md",
      "docs/ROADMAP.md",
    ]) {
      const content = readFileSync(resolve(repoRoot, relDoc), "utf8");
      expect(content, `${relDoc} should document patchright / built-in solver`).toMatch(
        /patchright|built-in/i,
      );
    }
  });
});
