#!/usr/bin/env node
import { readAppEnv, resolveUnlockSource, readAllowPaywallBypassFromEnv } from "@abrogare/core";
import { isNonLocalhostPlaintextOrigin, parseAllowedOrigin, parseWebCliArgs } from "./cli-args.js";
import { start } from "./server.js";
import { collectTlsSans, resolveTlsMaterial } from "./tls.js";

const USAGE = `Abrogare — Privacy as a Right. Local Web UI (HTTPS by default; binds to 127.0.0.1 by default)

Usage:
  abrogare-web [--host <addr>] [--port <port>] [--store <path>] [--tls auto|off]

Options:
  --host <addr>       Bind address: 127.0.0.1 (default), localhost, ::1, or 0.0.0.0 (containers/LAN)
  -p, --port <port>   Listen port (default: ABROGARE_WEB_PORT or 4173)
  --store <path>      Encrypted household file path (default: ~/.abrogare/household.enc.json)
  --tls <auto|off>    TLS mode: auto (default — BYO cert or persisted self-signed) or off (plaintext)
  -h, --help          Show this help text

Environment (legacy OPTOUTOS_* aliases also supported):
  BWS_ACCESS_TOKEN + ABROGARE_BWS_SECRET_ID   Use Bitwarden Secrets Manager (primary)
  ABROGARE_WEB_HOST                           Bind address (default: 127.0.0.1; 0.0.0.0 for Docker)
  ABROGARE_WEB_PORT                           Listen port (default: 4173)
  ABROGARE_WEB_STORE_PATH                     Encrypted household file path (fallback)
  ABROGARE_ALLOWED_ORIGIN                     Optional exact origin for LAN/reverse-proxy access
  ABROGARE_TLS                                TLS mode: auto (default) or off (reverse-proxy loopback only)
  ABROGARE_TLS_CERT + ABROGARE_TLS_KEY        Optional PEM paths (e.g. Let's Encrypt DNS-01 or local CA)
  ABROGARE_TLS_DIR                            Directory for persisted auto-generated cert/key (default: <store-dir>/tls)
  ABROGARE_TLS_SANS                           Optional comma-separated extra hostnames/IPs for auto cert SANs
  ABROGARE_SESSION_IDLE_MINUTES               Auto-lock idle timeout in minutes (default: 15; 0 disables)
  FLARESOLVERR_URL                            FlareSolverr / Byparr endpoint (e.g. http://127.0.0.1:8191)
  FLARESOLVERR_TIMEOUT_MS                     Solver timeout in ms (default: 90000)
  TURNSTILE_SOLVER_URL                        Self-hosted Turnstile solver endpoint
  ABROGARE_ALLOW_PAYWALL_BYPASS               Set to 1 or true to opt in to free paywall bypass
`;

let parsed;
let allowedOrigin;
let tlsMaterial;
try {
  parsed = parseWebCliArgs(process.argv.slice(2), process.env);
  if (!parsed.help) {
    allowedOrigin = parseAllowedOrigin(readAppEnv("ALLOWED_ORIGIN", process.env));
    tlsMaterial = resolveTlsMaterial({
      tlsMode: parsed.tlsMode,
      tlsDir: parsed.tlsDir,
      certPath: parsed.tlsCertPath,
      keyPath: parsed.tlsKeyPath,
      sans: collectTlsSans({
        allowedOrigin,
        extraSansRaw: readAppEnv("TLS_SANS", process.env),
      }),
    });
  }
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  console.error("Run with --help for usage.");
  process.exit(1);
}

if (parsed.help) {
  console.log(USAGE);
  process.exit(0);
}

const unlockSource = resolveUnlockSource(process.env);
if (unlockSource.kind === "passphrase-prompt" && parsed.storePath) {
  process.env.ABROGARE_WEB_STORE_PATH = parsed.storePath;
}

let cleanupServer: (() => void) | undefined;
const server = start(
  parsed.port,
  {
    allowedOrigin,
    sessionIdleTimeoutMs: parsed.sessionIdleMinutes * 60_000,
    onRegisterCleanup: (fn) => {
      cleanupServer = fn;
    },
  },
  parsed.host,
  tlsMaterial,
);
const scheme = tlsMaterial?.enabled ? "https" : "http";

console.log(
  `Abrogare Web UI listening on ${scheme}://${parsed.host}:${parsed.port}${
    parsed.host === "127.0.0.1" || parsed.host === "localhost" || parsed.host === "::1"
      ? " (localhost only)"
      : ""
  }`,
);
if (tlsMaterial?.enabled) {
  console.log(
    `TLS: enabled (${
      tlsMaterial.source === "custom"
        ? `custom cert ${tlsMaterial.certPath}`
        : `${tlsMaterial.generated ? "generated" : "loaded"} self-signed cert ${tlsMaterial.certPath}`
    }, expires ${tlsMaterial.validTo})`,
  );
  console.log(`TLS SHA-256 fingerprint: ${tlsMaterial.fingerprint256}`);
} else {
  console.warn(
    "WARNING: TLS is disabled (ABROGARE_TLS=off). Only use plaintext HTTP behind an upstream HTTPS reverse proxy on 127.0.0.1.",
  );
}
if (parsed.host === "0.0.0.0") {
  console.warn(
    "WARNING: Bound to 0.0.0.0. Restrict host access to localhost or a trusted LAN/VLAN; unlocked sessions remain in memory until locked.",
  );
}
if (allowedOrigin) {
  console.log(`Allowed origin: ${allowedOrigin}`);
  if (isNonLocalhostPlaintextOrigin(allowedOrigin)) {
    console.warn(
      "WARNING: ABROGARE_ALLOWED_ORIGIN uses plaintext http:// over the network. Switch to https:// or front with an HTTPS reverse proxy.",
    );
  }
}
console.log(
  `Unlock mode: ${
    unlockSource.kind === "bws" ? "Bitwarden Secrets Manager" : "Passphrase prompt (AES-256-GCM)"
  }`,
);
console.log(
  `Store: ${
    unlockSource.kind === "bws"
      ? `BWS secret ${unlockSource.secretId.slice(0, 8)}...`
      : readAppEnv("WEB_STORE_PATH", process.env)
  }`,
);
console.log(
  `FlareSolverr: ${
    process.env.FLARESOLVERR_URL
      ? process.env.FLARESOLVERR_URL
      : "not configured (set FLARESOLVERR_URL for Advanced Background Checks)"
  }`,
);
console.log(`Paywall bypass: ${readAllowPaywallBypassFromEnv() ? "enabled" : "disabled"}`);
console.log("Press Ctrl+C to stop.");

function shutdown(signal: string): void {
  console.log(`\nReceived ${signal}; shutting down Abrogare Web UI...`);
  cleanupServer?.();
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
