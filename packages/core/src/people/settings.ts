import type { PeopleStore } from "./store.js";
import { HouseholdSettingsSchema, type HouseholdSettings } from "./types.js";
import { DEFAULT_FLARESOLVERR_TIMEOUT_MS, getFlareSolverrTimeoutFromEnv } from "../flaresolverr.js";
import { readAllowPaywallBypassFromEnv } from "../brokers/engine.js";

export type SettingSource = "vault" | "env" | "default";

export interface EffectiveSettings {
  flaresolverrUrl: string | null;
  flaresolverrTimeoutMs: number;
  turnstileSolverUrl: string | null;
  allowPaywallBypass: boolean;
  sessionIdleMinutes: number;
  sources: {
    flaresolverrUrl: SettingSource;
    flaresolverrTimeoutMs: SettingSource;
    turnstileSolverUrl: SettingSource;
    allowPaywallBypass: SettingSource;
    sessionIdleMinutes: SettingSource;
  };
}

export interface HouseholdSettingsPatch {
  flaresolverrUrl?: string | null;
  flaresolverrTimeoutMs?: number | null;
  turnstileSolverUrl?: string | null;
  allowPaywallBypass?: boolean | null;
  sessionIdleMinutes?: number | null;
}

const SINGLE_LABEL_HOST_RE = /^[a-z0-9][a-z0-9-]{0,62}$/i;

function isAllowedLocalOrPrivateHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return false;

  // Loopback
  if (host === "localhost" || host === "::1" || host === "127.0.0.1" || host.startsWith("127.")) {
    return true;
  }

  // Explicitly block link-local / cloud metadata addresses (169.254.0.0/16, fe80::/10)
  if (host.startsWith("169.254.") || host.startsWith("fe80:")) {
    return false;
  }

  // RFC 1918 private IPv4 ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    const c = Number(ipv4[3]);
    const d = Number(ipv4[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
  }

  // IPv6 unique local (fc00::/7)
  if (host.includes(":")) {
    return host.startsWith("fc") || host.startsWith("fd");
  }

  // Docker Compose internal service names (single label, e.g. flaresolverr, byparr)
  // or local mDNS / Docker internal names.
  if (SINGLE_LABEL_HOST_RE.test(host)) return true;
  if (host === "host.docker.internal" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) {
    return true;
  }

  return false;
}

/**
 * Validates that a solver endpoint URL is strictly self-hosted (loopback,
 * RFC 1918 LAN IP, or Docker Compose internal hostname). Blocks SSRF toward
 * cloud metadata services (169.254.169.254) and enforces the threat-model rule
 * against external third-party solver APIs.
 */
export function validateLocalSolverUrl(
  raw: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "URL cannot be empty." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Must be a valid http:// or https:// URL." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only http:// and https:// URLs are allowed." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Solver URLs must not contain embedded credentials." };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: "Solver URLs must not include query strings or fragments." };
  }
  if (!isAllowedLocalOrPrivateHost(parsed.hostname)) {
    return {
      ok: false,
      error:
        "Solver URL must point to localhost, a private LAN IP (10.x / 172.16-31.x / 192.168.x), or an internal Docker service name — external third-party hosts and metadata IPs are blocked.",
    };
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  const normalized = `${parsed.protocol}//${parsed.host}${normalizedPath}`;
  return { ok: true, url: normalized };
}

export async function getHouseholdSettings(store: PeopleStore): Promise<HouseholdSettings> {
  const household = await store.load();
  return { ...(household.settings ?? {}) };
}

export async function updateHouseholdSettings(
  store: PeopleStore,
  patch: HouseholdSettingsPatch,
): Promise<HouseholdSettings> {
  const household = await store.load();
  const next: HouseholdSettings = { ...(household.settings ?? {}) };

  if ("flaresolverrUrl" in patch) {
    const val = patch.flaresolverrUrl;
    if (val === null || val === undefined || val.trim() === "") {
      delete next.flaresolverrUrl;
    } else {
      const checked = validateLocalSolverUrl(val);
      if (!checked.ok) throw new Error(`Invalid FlareSolverr/Byparr URL: ${checked.error}`);
      next.flaresolverrUrl = checked.url;
    }
  }

  if ("turnstileSolverUrl" in patch) {
    const val = patch.turnstileSolverUrl;
    if (val === null || val === undefined || val.trim() === "") {
      delete next.turnstileSolverUrl;
    } else {
      const checked = validateLocalSolverUrl(val);
      if (!checked.ok) throw new Error(`Invalid Turnstile Solver URL: ${checked.error}`);
      next.turnstileSolverUrl = checked.url;
    }
  }

  if ("flaresolverrTimeoutMs" in patch) {
    const val = patch.flaresolverrTimeoutMs;
    if (val === null || val === undefined) {
      delete next.flaresolverrTimeoutMs;
    } else {
      next.flaresolverrTimeoutMs = val;
    }
  }

  if ("allowPaywallBypass" in patch) {
    const val = patch.allowPaywallBypass;
    if (val === null || val === undefined) {
      delete next.allowPaywallBypass;
    } else {
      next.allowPaywallBypass = val;
    }
  }

  if ("sessionIdleMinutes" in patch) {
    const val = patch.sessionIdleMinutes;
    if (val === null || val === undefined) {
      delete next.sessionIdleMinutes;
    } else {
      next.sessionIdleMinutes = val;
    }
  }

  const validated = HouseholdSettingsSchema.parse(next);
  await store.save({
    ...household,
    settings: validated,
  });
  return validated;
}

export function resolveEffectiveSettings(
  saved: HouseholdSettings | undefined,
  env: NodeJS.ProcessEnv = process.env,
  defaultIdleMinutes = 15,
): EffectiveSettings {
  const envFlare = env.FLARESOLVERR_URL?.trim() || null;
  const flaresolverrUrl = saved?.flaresolverrUrl ?? envFlare;
  const flaresolverrUrlSource: SettingSource = saved?.flaresolverrUrl
    ? "vault"
    : envFlare
      ? "env"
      : "default";

  const envTimeoutRaw = env.FLARESOLVERR_TIMEOUT_MS?.trim();
  const flaresolverrTimeoutMs =
    saved?.flaresolverrTimeoutMs ??
    (envTimeoutRaw ? getFlareSolverrTimeoutFromEnv(env) : DEFAULT_FLARESOLVERR_TIMEOUT_MS);
  const flaresolverrTimeoutSource: SettingSource =
    saved?.flaresolverrTimeoutMs !== undefined
      ? "vault"
      : envTimeoutRaw
        ? "env"
        : "default";

  const envTurnstile = env.TURNSTILE_SOLVER_URL?.trim() || null;
  const turnstileSolverUrl = saved?.turnstileSolverUrl ?? envTurnstile;
  const turnstileSolverSource: SettingSource = saved?.turnstileSolverUrl
    ? "vault"
    : envTurnstile
      ? "env"
      : "default";

  const envPaywallRaw = env.OPTOUTOS_ALLOW_PAYWALL_BYPASS?.trim();
  const allowPaywallBypass =
    saved?.allowPaywallBypass ?? readAllowPaywallBypassFromEnv(env);
  const allowPaywallBypassSource: SettingSource =
    saved?.allowPaywallBypass !== undefined
      ? "vault"
      : envPaywallRaw
        ? "env"
        : "default";

  const envIdleRaw = env.OPTOUTOS_SESSION_IDLE_MINUTES?.trim();
  const envIdleParsed =
    envIdleRaw !== undefined && /^\d+$/.test(envIdleRaw) ? Number(envIdleRaw) : undefined;
  const sessionIdleMinutes =
    saved?.sessionIdleMinutes ??
    (envIdleParsed !== undefined && envIdleParsed <= 1440 ? envIdleParsed : defaultIdleMinutes);
  const sessionIdleSource: SettingSource =
    saved?.sessionIdleMinutes !== undefined
      ? "vault"
      : envIdleParsed !== undefined
        ? "env"
        : "default";

  return {
    flaresolverrUrl,
    flaresolverrTimeoutMs,
    turnstileSolverUrl,
    allowPaywallBypass,
    sessionIdleMinutes,
    sources: {
      flaresolverrUrl: flaresolverrUrlSource,
      flaresolverrTimeoutMs: flaresolverrTimeoutSource,
      turnstileSolverUrl: turnstileSolverSource,
      allowPaywallBypass: allowPaywallBypassSource,
      sessionIdleMinutes: sessionIdleSource,
    },
  };
}
