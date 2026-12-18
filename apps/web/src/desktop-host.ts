#!/usr/bin/env node
/**
 * Dedicated local desktop-host entry point for the Tauri 2 native wrapper
 * (Spec 019).
 *
 * Security invariants:
 * - Binds exclusively to 127.0.0.1 on an OS-assigned ephemeral port (port 0)
 *   so it never collides with CLI/Docker installs or exposes a LAN socket.
 * - Optionally waits for a single `GO` line on stdin (`--wait-for-go`) so the
 *   parent host can attach OS process-tree containment (e.g. a Windows Job
 *   Object) before the server starts listening or spawning child browsers.
 * - Emits a single structured stdout readiness line containing only the bound
 *   loopback host and port (never secrets, vault paths, or PII).
 * - Exits cleanly and idempotently on SIGINT, SIGTERM, or stdin EOF.
 */
import { join } from "node:path";
import { readAppEnv, resolveDefaultDataDir, resolveUnlockSource } from "@abrogare/core";
import { start } from "./server.js";

export const DESKTOP_HOST_BIND_ADDR = "127.0.0.1";
export const DESKTOP_READY_PREFIX = "ABROGARE_DESKTOP_READY ";

export interface DesktopHostArgs {
  waitForGo: boolean;
  sessionIdleMinutes: number;
}

export interface DesktopHostHandle {
  host: string;
  port: number;
  close: () => Promise<void>;
}

export function parseDesktopHostArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): DesktopHostArgs {
  let waitForGo = false;
  for (const arg of argv) {
    if (arg === "--wait-for-go") {
      waitForGo = true;
    } else if (arg.trim() !== "") {
      throw new Error(`Unsupported desktop-host argument: ${arg}`);
    }
  }

  const rawIdle = readAppEnv("SESSION_IDLE_MINUTES", env);
  let sessionIdleMinutes = 15;
  if (rawIdle !== undefined && rawIdle.trim() !== "") {
    const parsed = Number.parseInt(rawIdle, 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1440) {
      throw new Error("ABROGARE_SESSION_IDLE_MINUTES must be an integer between 0 and 1440.");
    }
    sessionIdleMinutes = parsed;
  }

  return { waitForGo, sessionIdleMinutes };
}

export function formatDesktopReadyLine(port: number): string {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid bound desktop port: ${String(port)}`);
  }
  return `${DESKTOP_READY_PREFIX}${JSON.stringify({ host: DESKTOP_HOST_BIND_ADDR, port })}`;
}

export async function waitForGoSignal(
  input: NodeJS.ReadableStream = process.stdin,
  timeoutMs = 15_000,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let buffer = "";
    let settled = false;

    const cleanup = (): void => {
      clearTimeout(timer);
      input.off("data", onData);
      input.off("end", onEnd);
      input.off("error", onError);
    };

    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const succeed = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onData = (chunk: Buffer | string): void => {
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      const newlineIdx = buffer.indexOf("\n");
      if (newlineIdx === -1) {
        if (buffer.length > 64) {
          fail(new Error("Malformed parent handshake on stdin."));
        }
        return;
      }
      const line = buffer.slice(0, newlineIdx).trim();
      if (line === "GO") {
        succeed();
      } else {
        fail(new Error(`Unexpected desktop-host handshake token: ${line || "<empty>"}`));
      }
    };

    const onEnd = (): void => {
      fail(new Error("Parent closed stdin before sending GO handshake."));
    };

    const onError = (err: Error): void => {
      fail(err);
    };

    const timer = setTimeout(() => {
      fail(new Error("Timed out waiting for parent GO handshake."));
    }, timeoutMs);
    timer.unref?.();

    input.on("data", onData);
    input.on("end", onEnd);
    input.on("error", onError);
    input.resume?.();
  });
}

export async function startDesktopHost(options?: {
  sessionIdleMinutes?: number;
  env?: Record<string, string | undefined>;
}): Promise<DesktopHostHandle> {
  const env = options?.env ?? process.env;
  const unlockSource = resolveUnlockSource(env);
  if (unlockSource.kind === "passphrase-prompt" && !readAppEnv("WEB_STORE_PATH", env)?.trim()) {
    const storePath = join(resolveDefaultDataDir(undefined, undefined, env), "household.enc.json");
    env.ABROGARE_WEB_STORE_PATH = storePath;
  }

  const idleMinutes = options?.sessionIdleMinutes ?? 15;
  let cleanupServer: (() => void) | undefined;
  const server = start(
    0,
    {
      tlsEnabled: false,
      enableHsts: false,
      sessionIdleTimeoutMs: idleMinutes * 60_000,
      onRegisterCleanup: (fn) => {
        cleanupServer = fn;
      },
    },
    DESKTOP_HOST_BIND_ADDR,
  );

  const port = await new Promise<number>((resolve, reject) => {
    const onError = (err: Error): void => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = (): void => {
      server.off("error", onError);
      const addr = server.address();
      if (
        !addr ||
        typeof addr === "string" ||
        typeof addr.port !== "number" ||
        !Number.isInteger(addr.port) ||
        addr.port <= 0
      ) {
        reject(new Error("Failed to determine OS-assigned loopback port."));
        return;
      }
      resolve(addr.port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
  });

  let closed = false;
  const close = (): Promise<void> => {
    if (closed) return Promise.resolve();
    closed = true;
    cleanupServer?.();
    return new Promise<void>((resolve) => {
      server.close(() => resolve());
      // Force-destroy idle keep-alive sockets so shutdown finishes within bounded time.
      const maybeCloseAll = (server as { closeAllConnections?: () => void }).closeAllConnections;
      maybeCloseAll?.call(server);
    });
  };

  return { host: DESKTOP_HOST_BIND_ADDR, port, close };
}

async function runCli(): Promise<void> {
  const args = parseDesktopHostArgs(process.argv.slice(2), process.env);
  if (args.waitForGo) {
    await waitForGoSignal(process.stdin);
  }

  const handle = await startDesktopHost({
    sessionIdleMinutes: args.sessionIdleMinutes,
  });

  let shuttingDown = false;
  const shutdown = (exitCode = 0): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    const hardExit = setTimeout(() => process.exit(exitCode), 3_000);
    hardExit.unref?.();
    void handle.close().finally(() => {
      clearTimeout(hardExit);
      process.exit(exitCode);
    });
  };

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
  // If the Tauri host dies unexpectedly, stdin reaches EOF — shut down cleanly so no orphan survives.
  process.stdin.on("end", () => shutdown(0));
  process.stdin.on("close", () => shutdown(0));
  process.stdin.resume();

  process.stdout.write(`${formatDesktopReadyLine(handle.port)}\n`);
}

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  (process.argv[1].endsWith("desktop-host.js") || process.argv[1].endsWith("desktop-host.ts"));

if (isDirectExecution) {
  runCli().catch((err) => {
    process.stderr.write(
      `Abrogare desktop-host failed to start: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exit(1);
  });
}
