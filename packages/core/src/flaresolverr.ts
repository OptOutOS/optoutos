/**
 * Client for a self-hosted FlareSolverr instance (https://github.com/FlareSolverr/FlareSolverr).
 *
 * FlareSolverr solves Cloudflare's PASSIVE computational/JS "checking your
 * browser" challenges by driving a real (undetected) Chrome instance. It does
 * NOT solve interactive CAPTCHAs (Turnstile, reCAPTCHA, hCaptcha) — its own
 * README states this explicitly. Per project policy ("anti-bot if easy,
 * otherwise move on" — no CAPTCHA-solving), routing through FlareSolverr is
 * within policy: it is not bypassing a human-verification widget, only
 * outlasting a passive bot-detection page the way a real browser would.
 *
 * Usage pattern: call solve() to get past a Cloudflare-gated URL. FlareSolverr
 * returns the cleared page's cookies + user agent. Inject those into a
 * Playwright BrowserContext (setCookies + matching User-Agent) so subsequent
 * Playwright navigation/interaction on that context is treated as the same
 * already-cleared browser session by Cloudflare.
 *
 * Requires a running FlareSolverr instance — see docs/FLARESOLVERR.md for
 * setup. Not bundled/auto-started; this is an optional, explicitly-enabled
 * capability (set FLARESOLVERR_URL to enable).
 */

import { validateLocalSolverUrl } from "./people/settings.js";

export interface FlareSolverrCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "Strict" | "Lax" | "None";
}

export interface FlareSolverrSolution {
  url: string;
  status: number;
  headers: Record<string, string>;
  response: string;
  cookies: FlareSolverrCookie[];
  userAgent: string;
}

export class FlareSolverrError extends Error {}

/**
 * Default timeout for FlareSolverr / Byparr challenge solving (90 seconds).
 * Slower NAS hosts (e.g. Synology Celeron units) can spend 15-25 seconds just
 * launching headless Chrome/Firefox before Cloudflare's challenge begins.
 * Override via FLARESOLVERR_TIMEOUT_MS (clamped between 10s and 300s).
 */
export const DEFAULT_FLARESOLVERR_TIMEOUT_MS = 90000;
export const MIN_FLARESOLVERR_TIMEOUT_MS = 10_000;
export const MAX_FLARESOLVERR_TIMEOUT_MS = 300_000;

/**
 * Clamps a requested FlareSolverr / Byparr challenge timeout into the safe
 * `[10_000, 300_000]` ms range (Issue #112).
 */
export function clampFlareSolverrTimeoutMs(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_FLARESOLVERR_TIMEOUT_MS;
  return Math.max(MIN_FLARESOLVERR_TIMEOUT_MS, Math.min(MAX_FLARESOLVERR_TIMEOUT_MS, Math.round(ms)));
}

/**
 * Extra HTTP client grace window beyond FlareSolverr's internal `maxTimeout`
 * (15 seconds). FlareSolverr's `maxTimeout` starts after Chrome spawns, so under
 * heavy NAS disk I/O total wall-clock time can reach `maxTimeout + 15s` (e.g.,
 * ~103s on a 90s budget) while still returning a valid structured response.
 * The client `AbortSignal.timeout` fires strictly at `maxTimeoutMs + grace`.
 */
export const FLARESOLVERR_HTTP_GRACE_MS = 15_000;

let runtimeFlareSolverrConfig: { url?: string; timeoutMs?: number } | null = null;

/**
 * Sets or clears an in-memory FlareSolverr/Byparr override loaded from the
 * unlocked household vault settings (Web UI Settings modal). Cleared on lock.
 */
export function setRuntimeFlareSolverrConfig(
  config: { url?: string; timeoutMs?: number } | null,
): void {
  runtimeFlareSolverrConfig = config;
}

export function getFlareSolverrTimeoutFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): number {
  if (
    env === process.env &&
    runtimeFlareSolverrConfig?.timeoutMs !== undefined &&
    Number.isFinite(runtimeFlareSolverrConfig.timeoutMs) &&
    runtimeFlareSolverrConfig.timeoutMs >= 10000 &&
    runtimeFlareSolverrConfig.timeoutMs <= 300000
  ) {
    return Math.round(runtimeFlareSolverrConfig.timeoutMs);
  }
  const raw = env.FLARESOLVERR_TIMEOUT_MS?.trim();
  if (!raw) return DEFAULT_FLARESOLVERR_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 10000 || parsed > 300000) {
    return DEFAULT_FLARESOLVERR_TIMEOUT_MS;
  }
  return Math.round(parsed);
}

/**
 * Verified live 2026-09-09 against a locally-run FlareSolverr 3.5.0 instance
 * (and compatible with drop-in Byparr /v1 instances):
 *   - Advanced Background Checks (advancedbackgroundchecks.com/opt-out): SOLVED — real form HTML returned.
 *   - Spokeo (spokeo.com/optout): SOLVED — real page HTML returned.
 *   - USPhonebook (usphonebook.com/opt-out): SOLVED — real form HTML returned.
 *   - CheckPeople, Whitepages: FAILED — FlareSolverr itself reports an
 *     IP-level Cloudflare ban ("Probably your IP is banned for this site"),
 *     not a challenge type it can solve. Do not route these through
 *     FlareSolverr expecting success; they need a different approach
 *     (different network/IP, or accept manual-only status).
 *   - That'sThem (thatsthem.com/optout): FALSE POSITIVE risk — FlareSolverr
 *     reports "Challenge not detected!" / HTTP 200, but the actual page body
 *     is still the Turnstile "Security Check" interstitial (an interactive
 *     challenge, which FlareSolverr cannot solve). Callers MUST inspect the
 *     actual response body/title, not just trust FlareSolverr's own status,
 *     before assuming a real page was reached. See isLikelyStillChallenged().
 */
function safeHostForError(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "<target-host>";
  }
}

export class FlareSolverrClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    const checked = validateLocalSolverUrl(baseUrl);
    if (!checked.ok) {
      throw new FlareSolverrError(checked.error);
    }
    this.baseUrl = checked.url.replace(/\/+$/, "");
  }

  async solve(
    url: string,
    maxTimeoutMs = getFlareSolverrTimeoutFromEnv(),
    httpGraceMs?: number,
  ): Promise<FlareSolverrSolution> {
    // Allow sub-10s values only when an explicit caller (e.g. unit test) also passes a custom
    // httpGraceMs; otherwise clamp production timeouts into [10_000, 300_000] ms (Issue #112).
    const effectiveMaxTimeoutMs =
      httpGraceMs !== undefined ? maxTimeoutMs : clampFlareSolverrTimeoutMs(maxTimeoutMs);
    const effectiveGraceMs = httpGraceMs ?? FLARESOLVERR_HTTP_GRACE_MS;
    const fetchTimeoutMs = Math.max(50, effectiveMaxTimeoutMs + Math.max(0, effectiveGraceMs));
    const res = await fetch(`${this.baseUrl}/v1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(fetchTimeoutMs),
      body: JSON.stringify({
        cmd: "request.get",
        url,
        maxTimeout: effectiveMaxTimeoutMs,
      }),
    });

    const rawText = await res.text();
    let data: {
      status?: string;
      message?: string;
      detail?: string;
      solution?: {
        url: string;
        status: number;
        headers: Record<string, string>;
        response: string;
        cookies: FlareSolverrCookie[];
        userAgent: string;
      };
    };
    const targetHost = safeHostForError(url);
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new FlareSolverrError(
        `FlareSolverr returned non-JSON HTTP ${res.status} for ${targetHost}`,
      );
    }

    if (data.status !== "ok" || !data.solution) {
      const reason = data.message ?? data.detail ?? `HTTP ${res.status} unknown error`;
      throw new FlareSolverrError(`FlareSolverr failed to solve ${targetHost}: ${reason}`);
    }

    const solution: FlareSolverrSolution = {
      url: data.solution.url,
      status: data.solution.status,
      headers: data.solution.headers,
      response: data.solution.response,
      cookies: data.solution.cookies,
      userAgent: data.solution.userAgent,
    };

    // Preserve explicit upstream HTTP 429 so adapters can trigger the
    // rate-limit circuit breaker instead of mistaking a rate-limit page for a
    // generic interactive challenge.
    if (solution.status === 429) {
      return solution;
    }

    if (this.isLikelyStillChallenged(solution.response)) {
      throw new FlareSolverrError(
        `FlareSolverr reported success for ${targetHost} but the response body still ` +
          `looks like an unresolved interactive challenge (e.g. Turnstile) — ` +
          `FlareSolverr cannot solve interactive CAPTCHAs, only passive JS checks.`,
      );
    }

    return solution;
  }

  /**
   * Heuristic check for a still-challenged page despite FlareSolverr
   * reporting success. Verified necessary live: That'sThem returns HTTP 200
   * with "Challenge not detected!" from FlareSolverr's own status, but the
   * actual page title is "Security Check" (a Turnstile interstitial).
   */
  isLikelyStillChallenged(html: string): boolean {
    const lower = html.toLowerCase();
    return (
      lower.includes("<title>security check</title>") ||
      lower.includes("cf-turnstile") ||
      lower.includes("confirm you\u2019re human") ||
      lower.includes("confirm you're human") ||
      lower.includes("checking your browser") ||
      lower.includes("performing security verification")
    );
  }
}

/** Reads runtime vault override or FLARESOLVERR_URL from the environment; undefined if not configured. */
export function getFlareSolverrClientFromEnv(): FlareSolverrClient | undefined {
  const url = runtimeFlareSolverrConfig?.url?.trim() || process.env.FLARESOLVERR_URL?.trim();
  return url ? new FlareSolverrClient(url) : undefined;
}

/**
 * Solve a Cloudflare-gated URL via FlareSolverr, then inject the resulting
 * cookies + user-agent into a Playwright BrowserContext so subsequent
 * Playwright navigation/interaction is treated as the same cleared session.
 *
 * IMPORTANT: keep the SAME BrowserContext for the rest of the adapter's
 * work with this broker — Cloudflare's clearance is tied to the cookie jar
 * + fingerprint combination. A fresh context loses the clearance.
 */
export async function primeContextWithFlareSolverr(
  context: import("playwright").BrowserContext,
  client: FlareSolverrClient,
  url: string,
): Promise<FlareSolverrSolution> {
  const solution = await client.solve(url);

  const cookies = solution.cookies.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path,
    expires: c.expires,
    httpOnly: c.httpOnly ?? false,
    secure: c.secure ?? true,
    sameSite: c.sameSite ?? ("Lax" as const),
  }));
  await context.addCookies(cookies);

  return solution;
}

