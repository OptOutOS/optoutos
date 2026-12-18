import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalEncryptedFileStore } from "@abrogare/core";
import {
  DESKTOP_HOST_BIND_ADDR,
  DESKTOP_READY_PREFIX,
  formatDesktopReadyLine,
  parseDesktopHostArgs,
  startDesktopHost,
  waitForGoSignal,
} from "./desktop-host.js";
import { parseMcpCliArgs, runMcpStdioCli } from "./mcp-cli.js";

describe("desktop-host (Spec 019 sidecar entrypoint)", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses CLI args and ABROGARE_SESSION_IDLE_MINUTES bounds", () => {
    expect(parseDesktopHostArgs([], {})).toEqual({
      waitForGo: false,
      sessionIdleMinutes: 15,
    });
    expect(parseDesktopHostArgs(["--wait-for-go", ""], { ABROGARE_SESSION_IDLE_MINUTES: "30" })).toEqual({
      waitForGo: true,
      sessionIdleMinutes: 30,
    });
    expect(parseDesktopHostArgs([], { ABROGARE_SESSION_IDLE_MINUTES: "0" })).toEqual({
      waitForGo: false,
      sessionIdleMinutes: 0,
    });
    expect(() => parseDesktopHostArgs(["--bogus"], {})).toThrow(/Unsupported desktop-host argument/);
    expect(() => parseDesktopHostArgs([], { ABROGARE_SESSION_IDLE_MINUTES: "-1" })).toThrow(
      /between 0 and 1440/,
    );
    expect(() => parseDesktopHostArgs([], { ABROGARE_SESSION_IDLE_MINUTES: "2000" })).toThrow(
      /between 0 and 1440/,
    );
    expect(() => parseDesktopHostArgs([], { ABROGARE_SESSION_IDLE_MINUTES: "abc" })).toThrow(
      /between 0 and 1440/,
    );
  });

  it("formats structured loopback-only readiness lines and rejects invalid ports", () => {
    const line = formatDesktopReadyLine(43123);
    expect(line.startsWith(DESKTOP_READY_PREFIX)).toBe(true);
    expect(JSON.parse(line.slice(DESKTOP_READY_PREFIX.length))).toEqual({
      host: DESKTOP_HOST_BIND_ADDR,
      port: 43123,
    });
    expect(() => formatDesktopReadyLine(0)).toThrow(/Invalid bound desktop port/);
    expect(() => formatDesktopReadyLine(70000)).toThrow(/Invalid bound desktop port/);
    expect(() => formatDesktopReadyLine(12.5)).toThrow(/Invalid bound desktop port/);
  });

  it("completes waitForGoSignal on chunked GO handshake and rejects malformed, EOF, error, or timed-out streams", async () => {
    // Valid chunked GO\n
    const okStream = new PassThrough();
    const okPromise = waitForGoSignal(okStream, 1_000);
    okStream.write("G");
    okStream.write("O\n");
    await expect(okPromise).resolves.toBeUndefined();

    // Unexpected token
    const badTokenStream = new PassThrough();
    const badTokenPromise = waitForGoSignal(badTokenStream, 1_000);
    badTokenStream.write("STOP\n");
    await expect(badTokenPromise).rejects.toThrow(/Unexpected desktop-host handshake token: STOP/);

    // Empty line token
    const emptyLineStream = new PassThrough();
    const emptyLinePromise = waitForGoSignal(emptyLineStream, 1_000);
    emptyLineStream.write("\n");
    await expect(emptyLinePromise).rejects.toThrow(/<empty>/);

    // Oversized non-newline payload (>64 bytes)
    const oversizedStream = new PassThrough();
    const oversizedPromise = waitForGoSignal(oversizedStream, 1_000);
    oversizedStream.write("A".repeat(70));
    await expect(oversizedPromise).rejects.toThrow(/Malformed parent handshake/);

    // EOF before GO
    const eofStream = new PassThrough();
    const eofPromise = waitForGoSignal(eofStream, 1_000);
    eofStream.end();
    await expect(eofPromise).rejects.toThrow(/closed stdin before sending GO/);

    // Stream error
    const errEmitter = new EventEmitter() as unknown as NodeJS.ReadableStream;
    const errPromise = waitForGoSignal(errEmitter, 1_000);
    (errEmitter as unknown as EventEmitter).emit("error", new Error("broken pipe"));
    await expect(errPromise).rejects.toThrow(/broken pipe/);

    // Timeout
    const silentStream = new PassThrough();
    await expect(waitForGoSignal(silentStream, 25)).rejects.toThrow(/Timed out waiting for parent GO/);
  });

  it("binds exclusively to 127.0.0.1 on an ephemeral port, serves status, and closes idempotently", async () => {
    const dir = mkdtempSync(join(tmpdir(), "abrogare-desktop-host-"));
    tempDirs.push(dir);
    const env: Record<string, string | undefined> = {
      ABROGARE_DATA_DIR: dir,
    };

    const handle = await startDesktopHost({ sessionIdleMinutes: 10, env });
    try {
      expect(handle.host).toBe("127.0.0.1");
      expect(handle.port).toBeGreaterThan(0);
      expect(env.ABROGARE_WEB_STORE_PATH).toBe(join(dir, "household.enc.json"));

      const res = await fetch(`http://${handle.host}:${handle.port}/api/system/status`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { scheduler: { enabled: boolean; backgroundActive: boolean } };
      expect(body.scheduler.enabled).toBe(false);
      expect(body.scheduler.backgroundActive).toBe(false);
    } finally {
      await handle.close();
      // Second close call must be an idempotent no-op.
      await expect(handle.close()).resolves.toBeUndefined();
    }
  });
});

describe("mcp-cli (Tier 1 PII-free stdio entrypoint)", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses --store, --help, env defaults, and rejects all secret CLI flags", () => {
    const fromEnv = parseMcpCliArgs([], { ABROGARE_WEB_STORE_PATH: "/vault/custom.enc.json" });
    expect(fromEnv).toEqual({ help: false, storePath: "/vault/custom.enc.json" });

    expect(parseMcpCliArgs(["--store", "/tmp/a.enc.json", "--help"], {})).toEqual({
      help: true,
      storePath: "/tmp/a.enc.json",
    });

    expect(parseMcpCliArgs(["--store=/tmp/b.enc.json", "-h"], {})).toEqual({
      help: true,
      storePath: "/tmp/b.enc.json",
    });

    for (const badFlag of [
      "--passphrase",
      "--password",
      "--token",
      "--bws-token",
      "--secret",
      "--passphrase=leak",
      "--token=leak",
    ]) {
      expect(() => parseMcpCliArgs([badFlag], {})).toThrow(/Refusing secret CLI flag/);
    }

    expect(() => parseMcpCliArgs(["--store"], {})).toThrow(/requires a file path/);
    expect(() => parseMcpCliArgs(["--store", "-h"], {})).toThrow(/requires a file path/);
    expect(() => parseMcpCliArgs(["--store="], {})).toThrow(/non-empty file path/);
    expect(() => parseMcpCliArgs(["--unknown"], {})).toThrow(/Unknown argument/);
  });

  it("prints usage on --help and fails closed on an invalid local vault passphrase", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    await runMcpStdioCli(["--help"], {});
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("Abrogare Tier 1 PII-Free MCP Server"));

    const dir = mkdtempSync(join(tmpdir(), "abrogare-mcp-cli-"));
    tempDirs.push(dir);
    const storePath = join(dir, "household.enc.json");
    const store = new LocalEncryptedFileStore(storePath, "correct-horse-battery-staple");
    await store.save({
      people: [],
      relationships: [],
    });

    await expect(
      runMcpStdioCli(["--store", storePath], { ABROGARE_PASSPHRASE: "wrong-passphrase" }),
    ).rejects.toThrow();
  });
});
