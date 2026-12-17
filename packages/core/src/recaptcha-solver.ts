import { lookup } from "node:dns/promises";
import { readAppEnv } from "./env.js";

/**
 * Optional self-hosted FOSS reCAPTCHA v2 HTTP sidecar client (e.g., MIT
 * `VeyraAgent/cf-solver` on a private/internal Docker network).
 *
 * Strictly enforces Abrogare's zero-paid-CAPTCHA-API and zero-cloud-transcription
 * threat model: commercial solver farms and cloud speech APIs are permanently
 * rejected before any request leaves the host.
 */

export interface RecaptchaSolveResult {
  token: string;
  elapsedSeconds: number;
}

export interface RecaptchaSolver {
  readonly transport: "builtin" | "recaptcha-sidecar";
  solve(sitekey: string, siteurl: string, timeoutSeconds?: number): Promise<RecaptchaSolveResult>;
}

export class RecaptchaSolverError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RecaptchaSolverError";
  }
}

const DEFAULT_TIMEOUT_SECONDS = 60;
const SITEKEY_PATTERN = /^[A-Za-z0-9_-]{10,128}$/;

/**
 * Permanently forbidden commercial/hosted CAPTCHA-solving and cloud speech-to-text
 * service hostname patterns. Blocks all TLDs and subdomains so paid CAPTCHA farms
 * and cloud audio-transcription APIs can never be configured as sidecars.
 */
const FORBIDDEN_CAPTCHA_SERVICE_PATTERNS: readonly RegExp[] = [
  /^(?:.+\.)?(?:2captcha|rucaptcha|anti-?captcha|capsolver|capmonster|deathbycaptcha|nopecha|scrappey|imagetyperz|azcaptcha|anycaptcha|bestcaptchasolver|solvecaptcha)\.[a-z]{2,}$/i,
  /^(?:.+\.)?wit\.ai$/i,
  /^(?:.+\.)?speech\.googleapis\.com$/i,
];

function isForbiddenCaptchaServiceHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  return FORBIDDEN_CAPTCHA_SERVICE_PATTERNS.some((re) => re.test(lower));
}

function isPrivateOrLocalIpAddress(ip: string): boolean {
  const bare = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (bare === "::1" || bare === "::" || bare === "0.0.0.0") return true;
  if (bare.startsWith("::ffff:")) {
    return isPrivateOrLocalIpAddress(bare.slice("::ffff:".length));
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(bare);
  if (v4) {
    const a = Number.parseInt(v4[1]!, 10);
    const b = Number.parseInt(v4[2]!, 10);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true; // multicast / reserved
  }
  if (bare.startsWith("fc") || bare.startsWith("fd") || bare.startsWith("fe80:") || bare.startsWith("ff")) {
    return true;
  }
  return false;
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const bare = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    bare === "localhost" ||
    bare.endsWith(".localhost") ||
    bare.endsWith(".local") ||
    bare.endsWith(".internal")
  ) {
    return true;
  }
  return isPrivateOrLocalIpAddress(bare);
}

export type RecaptchaDnsLookup = (
  hostname: string,
) => Promise<ReadonlyArray<{ address: string }>>;

async function defaultPublicDnsLookup(hostname: string): Promise<ReadonlyArray<{ address: string }>> {
  return lookup(hostname, { all: true, verbatim: true });
}

async function assertPublicTargetDns(
  siteurl: string,
  dnsLookup: RecaptchaDnsLookup,
): Promise<void> {
  const parsed = new URL(siteurl);
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isPrivateOrLocalHost(host)) {
    throw new RecaptchaSolverError(
      "Refusing to dispatch private/local target URL to reCAPTCHA solver.",
    );
  }
  let records: ReadonlyArray<{ address: string }>;
  try {
    records = await dnsLookup(host);
  } catch (err) {
    throw new RecaptchaSolverError(
      `Failed to resolve DNS for target host ${safeHostForError(siteurl)}; failing closed.`,
      { cause: err },
    );
  }
  if (!records || records.length === 0) {
    throw new RecaptchaSolverError(
      `No DNS records resolved for target host ${safeHostForError(siteurl)}; failing closed.`,
    );
  }
  for (const rec of records) {
    if (isPrivateOrLocalIpAddress(rec.address)) {
      throw new RecaptchaSolverError(
        `Refusing to dispatch target host ${safeHostForError(siteurl)} resolving to a private/local IP address.`,
      );
    }
  }
}

function safeHostForError(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || "<invalid-url>";
  } catch {
    return "<invalid-url>";
  }
}

/**
 * Validates and normalizes an operator-configured self-hosted reCAPTCHA sidecar URL.
 * Rejects non-HTTP(S) schemes, embedded credentials, and all commercial/cloud
 * CAPTCHA or audio-transcription domains.
 */
export function assertAllowedRecaptchaSolverUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) {
    throw new RecaptchaSolverError("Empty reCAPTCHA solver URL.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new RecaptchaSolverError("Invalid reCAPTCHA solver URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new RecaptchaSolverError(
      `Unsupported reCAPTCHA solver protocol '${parsed.protocol}' (only http/https allowed).`,
    );
  }
  if (parsed.username || parsed.password) {
    throw new RecaptchaSolverError("reCAPTCHA solver URL must not embed credentials.");
  }
  if (isForbiddenCaptchaServiceHost(parsed.hostname)) {
    throw new RecaptchaSolverError(
      `Forbidden third-party CAPTCHA/transcription service host '${parsed.hostname}'. Only self-hosted FOSS solvers are allowed.`,
    );
  }
  let normalized = trimmed;
  while (normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

function assertValidTargetSiteUrl(siteurl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(siteurl.trim());
  } catch {
    throw new RecaptchaSolverError("Invalid target site URL for reCAPTCHA solve.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new RecaptchaSolverError("Target site URL must use http or https.");
  }
  if (parsed.username || parsed.password) {
    throw new RecaptchaSolverError("Target site URL must not contain credentials.");
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    throw new RecaptchaSolverError("Refusing to dispatch private/local target URL to reCAPTCHA solver.");
  }
  return parsed.toString();
}

interface SidecarSolvePayload {
  token?: unknown;
  gRecaptchaResponse?: unknown;
  solution?: { token?: unknown; gRecaptchaResponse?: unknown };
  elapsed_seconds?: unknown;
  elapsed?: unknown;
  error?: unknown;
  message?: unknown;
}

function extractTokenFromPayload(payload: SidecarSolvePayload): string | null {
  const candidates = [
    payload.token,
    payload.gRecaptchaResponse,
    payload.solution?.token,
    payload.solution?.gRecaptchaResponse,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length >= 20) {
      return c.trim();
    }
  }
  return null;
}

export class RecaptchaSolverClient implements RecaptchaSolver {
  readonly transport = "recaptcha-sidecar" as const;
  private readonly baseUrl: string;
  private readonly defaultTimeoutSeconds: number;
  private readonly fetchImpl: typeof fetch;
  private readonly dnsLookup: RecaptchaDnsLookup;

  constructor(
    baseUrl: string,
    defaultTimeoutSeconds = DEFAULT_TIMEOUT_SECONDS,
    fetchImpl: typeof fetch = fetch,
    dnsLookup: RecaptchaDnsLookup = defaultPublicDnsLookup,
  ) {
    this.baseUrl = assertAllowedRecaptchaSolverUrl(baseUrl);
    this.defaultTimeoutSeconds = Math.max(10, Math.min(300, defaultTimeoutSeconds));
    this.fetchImpl = fetchImpl;
    this.dnsLookup = dnsLookup;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  /** Non-throwing health probe (`GET /health` with fallback to `GET /`). */
  async isAvailable(timeoutMs = 5_000): Promise<boolean> {
    for (const path of ["/health", "/"]) {
      try {
        const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method: "GET",
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) return true;
      } catch {
        // try next health endpoint
      }
    }
    return false;
  }

  /**
   * Dispatches a reCAPTCHA v2 solve request to the self-hosted FOSS sidecar
   * (`POST /solve`, compatible with MIT `VeyraAgent/cf-solver`).
   */
  async solve(
    sitekey: string,
    siteurl: string,
    timeoutSeconds = this.defaultTimeoutSeconds,
  ): Promise<RecaptchaSolveResult> {
    const cleanKey = sitekey?.trim();
    if (!cleanKey || !SITEKEY_PATTERN.test(cleanKey)) {
      throw new RecaptchaSolverError("Invalid reCAPTCHA v2 sitekey.");
    }
    const cleanUrl = assertValidTargetSiteUrl(siteurl);
    await assertPublicTargetDns(cleanUrl, this.dnsLookup);
    const targetHost = safeHostForError(cleanUrl);
    const boundedTimeoutSec = Math.max(10, Math.min(300, timeoutSeconds));
    const startMs = Date.now();

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/solve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "recaptcha",
          version: "v2",
          sitekey: cleanKey,
          url: cleanUrl,
          timeout: boundedTimeoutSec,
        }),
        signal: AbortSignal.timeout((boundedTimeoutSec + 10) * 1000),
      });
    } catch (err) {
      throw new RecaptchaSolverError(
        `reCAPTCHA sidecar request failed for ${targetHost}.`,
        { cause: err },
      );
    }

    if (!res.ok) {
      throw new RecaptchaSolverError(
        `reCAPTCHA sidecar returned HTTP ${res.status} for ${targetHost}.`,
      );
    }

    let payload: SidecarSolvePayload;
    try {
      payload = (await res.json()) as SidecarSolvePayload;
    } catch (err) {
      throw new RecaptchaSolverError(
        `reCAPTCHA sidecar returned non-JSON response for ${targetHost}.`,
        { cause: err },
      );
    }

    const token = extractTokenFromPayload(payload);
    if (!token) {
      throw new RecaptchaSolverError(
        `reCAPTCHA sidecar returned no valid token for ${targetHost}.`,
      );
    }

    const rawElapsed =
      typeof payload.elapsed_seconds === "number"
        ? payload.elapsed_seconds
        : typeof payload.elapsed === "number"
          ? payload.elapsed
          : (Date.now() - startMs) / 1000;

    return {
      token,
      elapsedSeconds: Number(rawElapsed.toFixed(2)),
    };
  }
}

export interface RuntimeRecaptchaSolverConfig {
  url?: string;
  timeoutSeconds?: number;
}

let runtimeRecaptchaConfig: RuntimeRecaptchaSolverConfig | null = null;

/** Sets or clears runtime vault-sourced reCAPTCHA sidecar config. */
export function setRuntimeRecaptchaSolverConfig(
  config: RuntimeRecaptchaSolverConfig | null,
): void {
  runtimeRecaptchaConfig = config ? { ...config } : null;
}

/**
 * Returns a configured `RecaptchaSolverClient` when `ABROGARE_RECAPTCHA_SOLVER_URL`
 * (or legacy `OPTOUTOS_RECAPTCHA_SOLVER_URL` / runtime vault config) is set, or
 * `undefined` when no external sidecar is configured.
 */
export function getRecaptchaSolverClientFromEnv(
  env: Record<string, string | undefined> = process.env,
): RecaptchaSolverClient | undefined {
  const url =
    (env === process.env ? runtimeRecaptchaConfig?.url?.trim() : undefined) ||
    readAppEnv("RECAPTCHA_SOLVER_URL", env)?.trim();
  if (!url) return undefined;

  const rawTimeout =
    (env === process.env && runtimeRecaptchaConfig?.timeoutSeconds !== undefined
      ? String(runtimeRecaptchaConfig.timeoutSeconds)
      : undefined) ||
    readAppEnv("RECAPTCHA_SOLVER_TIMEOUT_SECONDS", env)?.trim();
  const parsedTimeout = rawTimeout ? Number.parseInt(rawTimeout, 10) : NaN;
  const timeoutSeconds =
    Number.isFinite(parsedTimeout) && parsedTimeout >= 10 ? parsedTimeout : DEFAULT_TIMEOUT_SECONDS;

  return new RecaptchaSolverClient(url, timeoutSeconds);
}
