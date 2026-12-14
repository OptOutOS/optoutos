#!/usr/bin/env node
import { resolveUnlockSource, readAllowPaywallBypassFromEnv } from "@optoutos/core";
import { isNonLocalhostPlaintextOrigin, parseAllowedOrigin, parseWebCliArgs } from "./cli-args.js";
import { start } from "./server.js";

const USAGE = `OptOutOS Local Web UI (binds to 127.0.0.1 by default)

Usage:
  optoutos-web [--host <addr>] [--port <port>] [--store <path>]

Options:
  --host <addr>       Bind address: 127.0.0.1 (default), localhost, ::1, or 0.0.0.0 (containers/LAN)
  -p, --port <port>   Listen port (default: OPTOUTOS_WEB_PORT or 4173)
  --store <path>      Encrypted household file path (default: ~/.optoutos/household.enc.json)
  -h, --help          Show this help text

Environment:
  BWS_ACCESS_TOKEN + OPTOUTOS_BWS_SECRET_ID   Use Bitwarden Secrets Manager (primary)
  OPTOUTOS_WEB_HOST                           Bind address (default: 127.0.0.1; 0.0.0.0 for Docker)
  OPTOUTOS_WEB_PORT                           Listen port (default: 4173)
  OPTOUTOS_WEB_STORE_PATH                     Encrypted household file path (fallback)
  OPTOUTOS_ALLOWED_ORIGIN                     Optional exact origin for LAN/reverse-proxy access
  FLARESOLVERR_URL                            FlareSolverr endpoint (e.g. http://127.0.0.1:8191)
  TURNSTILE_SOLVER_URL                        Self-hosted Turnstile solver endpoint
  OPTOUTOS_ALLOW_PAYWALL_BYPASS               Set to 1 or true to opt in to free paywall bypass
`;

let parsed;
try {
  parsed = parseWebCliArgs(process.argv.slice(2), process.env);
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
  process.env.OPTOUTOS_WEB_STORE_PATH = parsed.storePath;
}

const server = start(parsed.port, undefined, parsed.host);

console.log(
  `OptOutOS Web UI listening on http://${parsed.host}:${parsed.port}${
    parsed.host === "127.0.0.1" || parsed.host === "localhost" || parsed.host === "::1"
      ? " (localhost only)"
      : ""
  }`,
);
if (parsed.host === "0.0.0.0") {
  console.warn(
    "WARNING: Bound to 0.0.0.0. Restrict host access to localhost or a trusted LAN/VLAN (preferably fronted by HTTPS + auth); unlocked sessions remain in memory until locked.",
  );
}
const allowedOrigin = parseAllowedOrigin(process.env.OPTOUTOS_ALLOWED_ORIGIN);
if (allowedOrigin) {
  console.log(`Allowed origin: ${allowedOrigin}`);
  if (isNonLocalhostPlaintextOrigin(allowedOrigin)) {
    console.warn(
      "WARNING: OPTOUTOS_ALLOWED_ORIGIN uses plaintext http:// over the network. Decrypted PII and unlock passphrases will traverse that LAN segment unencrypted unless fronted with HTTPS or a VPN.",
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
      : process.env.OPTOUTOS_WEB_STORE_PATH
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
  console.log(`\nReceived ${signal}; shutting down OptOutOS Web UI...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
