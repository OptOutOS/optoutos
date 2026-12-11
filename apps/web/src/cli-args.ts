import { homedir } from "node:os";
import { join } from "node:path";
import { resolveUnlockSource } from "@optoutos/core";

export interface ParsedWebCliArgs {
  help: boolean;
  port: number;
  storePath: string | undefined;
}

export const DEFAULT_WEB_PORT = 4173;

export function defaultLocalStorePath(): string {
  return join(homedir(), ".optoutos", "household.enc.json");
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
  let portFlag: string | undefined;
  let storeFlag: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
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
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  const portRaw = portFlag ?? env.OPTOUTOS_WEB_PORT;
  const port = portRaw ? parsePort(portRaw) : DEFAULT_WEB_PORT;

  const unlockSource = resolveUnlockSource(env);
  let storePath: string | undefined = storeFlag ?? env.OPTOUTOS_WEB_STORE_PATH;
  if (!storePath && unlockSource.kind === "passphrase-prompt") {
    storePath = defaultLocalStorePath();
  }

  return { help, port, storePath };
}
