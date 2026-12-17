import { dirname, join } from "node:path";
import { readAppEnv, resolveDefaultDataDir, resolveUnlockSource } from "@abrogare/core";
import type { TlsMode } from "./tls.js";

export interface ParsedWebCliArgs {
  help: boolean;
  host: string;
  port: number;
  storePath: string | undefined;
  tlsMode: TlsMode;
  tlsDir: string;
  tlsCertPath: string | undefined;
  tlsKeyPath: string | undefined;
  sessionIdleMinutes: number;
}

export const DEFAULT_WEB_HOST = "127.0.0.1";
export const DEFAULT_WEB_PORT = 4173;
export const DEFAULT_TLS_MODE: TlsMode = "auto";
/** DISA ASD STIG V-222389: default 15-minute session inactivity auto-lock. */
export const DEFAULT_SESSION_IDLE_MINUTES = 15;
export const ALLOWED_WEB_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "0.0.0.0"]);
const LOCALHOST_ORIGIN_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function defaultLocalStorePath(): string {
  return join(resolveDefaultDataDir(), "household.enc.json");
}

function parseTlsMode(raw: string): TlsMode {
  const mode = raw.trim().toLowerCase();
  if (mode === "auto" || mode === "off") return mode;
  throw new Error(`Invalid TLS mode: "${raw}". Allowed values for --tls / ABROGARE_TLS are: auto, off.`);
}

export function parseSessionIdleMinutes(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_SESSION_IDLE_MINUTES;
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(
      `Invalid ABROGARE_SESSION_IDLE_MINUTES: "${raw}". Expected a non-negative integer (minutes; 0 disables idle auto-lock).`,
    );
  }
  const minutes = Number(raw.trim());
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
    throw new Error(
      `Invalid ABROGARE_SESSION_IDLE_MINUTES: "${raw}". Expected an integer between 0 and 1440.`,
    );
  }
  return minutes;
}

function parseHost(raw: string): string {
  const host = raw.trim();
  if (!ALLOWED_WEB_HOSTS.has(host)) {
    throw new Error(
      `Invalid host: "${raw}". Allowed bind hosts are: ${Array.from(ALLOWED_WEB_HOSTS).join(", ")}.`,
    );
  }
  return host;
}

/**
 * Validates an optional Origin allowlist entry (ABROGARE_ALLOWED_ORIGIN) for
 * LAN or reverse-proxy access. Requires canonical origin syntax with no path,
 * query, fragment, trailing slash, or wildcard so CSRF and DNS-rebinding
 * protection stay intact.
 */
export function parseAllowedOrigin(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Invalid ABROGARE_ALLOWED_ORIGIN: "${raw}". Expected an exact origin such as "https://abrogare.example.test" or "http://203.0.113.10:4173".`,
    );
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(
      `Invalid ABROGARE_ALLOWED_ORIGIN: "${raw}". Origin must use http:// or https://.`,
    );
  }

  if (parsed.origin !== trimmed) {
    throw new Error(
      `Invalid ABROGARE_ALLOWED_ORIGIN: "${raw}". Specify the exact origin without a path, query, fragment, or trailing slash.`,
    );
  }

  return parsed.origin;
}

/**
 * Returns true when an explicitly configured origin uses plaintext http://
 * outside localhost, so the CLI can emit a clear transport-security warning.
 */
export function isNonLocalhostPlaintextOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" && !LOCALHOST_ORIGIN_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function parsePort(raw: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Invalid port: "${raw}". Expected an integer between 1 and 65535.`);
  }
  const port = Number(raw.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port: "${raw}". Expected an integer between 1 and 65535.`);
  }
  return port;
}

export function parseWebCliArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): ParsedWebCliArgs {
  let help = false;
  let hostFlag: string | undefined;
  let portFlag: string | undefined;
  let storeFlag: string | undefined;
  let tlsFlag: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--host") {
      const value = argv[++i];
      if (!value) throw new Error("Missing value after --host");
      hostFlag = value;
    } else if (arg.startsWith("--host=")) {
      hostFlag = arg.slice("--host=".length);
    } else if (arg === "--port" || arg === "-p") {
      const value = argv[++i];
      if (!value) throw new Error("Missing value after --port");
      portFlag = value;
    } else if (arg.startsWith("--port=")) {
      portFlag = arg.slice("--port=".length);
    } else if (arg === "--store") {
      const value = argv[++i];
      if (!value) throw new Error("Missing value after --store");
      storeFlag = value;
    } else if (arg.startsWith("--store=")) {
      storeFlag = arg.slice("--store=".length);
    } else if (arg === "--tls") {
      const value = argv[++i];
      if (!value) throw new Error("Missing value after --tls");
      tlsFlag = value;
    } else if (arg.startsWith("--tls=")) {
      tlsFlag = arg.slice("--tls=".length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  const hostRaw = hostFlag ?? readAppEnv("WEB_HOST", env);
  const host = hostRaw ? parseHost(hostRaw) : DEFAULT_WEB_HOST;

  const portRaw = portFlag ?? readAppEnv("WEB_PORT", env);
  const port = portRaw ? parsePort(portRaw) : DEFAULT_WEB_PORT;

  const tlsRaw = tlsFlag ?? readAppEnv("TLS", env);
  const tlsMode = tlsRaw ? parseTlsMode(tlsRaw) : DEFAULT_TLS_MODE;

  const unlockSource = resolveUnlockSource(env);
  let storePath: string | undefined = storeFlag ?? readAppEnv("WEB_STORE_PATH", env);
  if (!storePath && unlockSource.kind === "passphrase-prompt") {
    storePath = defaultLocalStorePath();
  }

  const tlsDir =
    readAppEnv("TLS_DIR", env)?.trim() ||
    join(dirname(storePath ?? defaultLocalStorePath()), "tls");
  const tlsCertPath = readAppEnv("TLS_CERT", env)?.trim() || undefined;
  const tlsKeyPath = readAppEnv("TLS_KEY", env)?.trim() || undefined;
  const sessionIdleMinutes = parseSessionIdleMinutes(readAppEnv("SESSION_IDLE_MINUTES", env));

  return {
    help,
    host,
    port,
    storePath,
    tlsMode,
    tlsDir,
    tlsCertPath,
    tlsKeyPath,
    sessionIdleMinutes,
  };
}
