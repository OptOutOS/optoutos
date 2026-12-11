#!/usr/bin/env node
import { resolveUnlockSource, readAllowPaywallBypassFromEnv } from "@optoutos/core";
import { parseWebCliArgs } from "./cli-args.js";
import { start } from "./server.js";

const USAGE = `OptOutOS Local Web UI (binds strictly to 127.0.0.1)

Usage:
  optoutos-web [--port <port>] [--store <path>]

Options:
  -p, --port <port>   Localhost port (default: OPTOUTOS_WEB_PORT or 4173)
  --store <path>      Encrypted household file path (default: ~/.optoutos/household.enc.json)
  -h, --help          Show this help text

Environment:
  BWS_ACCESS_TOKEN + OPTOUTOS_BWS_SECRET_ID   Use Bitwarden Secrets Manager (primary)
  OPTOUTOS_WEB_STORE_PATH                     Encrypted household file path (fallback)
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

const server = start(parsed.port);

console.log(`OptOutOS Web UI listening on http://127.0.0.1:${parsed.port} (localhost only)`);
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
