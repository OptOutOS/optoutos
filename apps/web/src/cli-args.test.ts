import { describe, it, expect } from "vitest";
import { isNonLocalhostPlaintextOrigin, parseAllowedOrigin, parseWebCliArgs } from "./cli-args.js";

describe("parseWebCliArgs", () => {
  it("defaults to host 127.0.0.1, port 4173, and ~/.optoutos/household.enc.json when no env or flags are given", () => {
    const res = parseWebCliArgs([], {});
    expect(res.help).toBe(false);
    expect(res.host).toBe("127.0.0.1");
    expect(res.port).toBe(4173);
    expect(res.storePath).toMatch(/\.optoutos[\\/]household\.enc\.json$/);
  });

  it("reads host, port, and store path from env vars and lets CLI flags override them", () => {
    const fromEnv = parseWebCliArgs([], {
      OPTOUTOS_WEB_HOST: "0.0.0.0",
      OPTOUTOS_WEB_PORT: "5050",
      OPTOUTOS_WEB_STORE_PATH: "/env/store.enc.json",
    });
    expect(fromEnv.host).toBe("0.0.0.0");
    expect(fromEnv.port).toBe(5050);
    expect(fromEnv.storePath).toBe("/env/store.enc.json");

    const fromFlags = parseWebCliArgs(
      ["--host", "127.0.0.1", "--port", "6060", "--store", "/flag/store.enc.json"],
      {
        OPTOUTOS_WEB_HOST: "0.0.0.0",
        OPTOUTOS_WEB_PORT: "5050",
        OPTOUTOS_WEB_STORE_PATH: "/env/store.enc.json",
      },
    );
    expect(fromFlags.host).toBe("127.0.0.1");
    expect(fromFlags.port).toBe(6060);
    expect(fromFlags.storePath).toBe("/flag/store.enc.json");
  });

  it("supports --host= syntax and rejects unrecognized bind hosts", () => {
    expect(parseWebCliArgs(["--host=::1"], {}).host).toBe("::1");
    expect(() => parseWebCliArgs(["--host", "example.com"], {})).toThrow(/host/i);
    expect(() => parseWebCliArgs([], { OPTOUTOS_WEB_HOST: "198.51.100.10" })).toThrow(/host/i);
  });

  it("leaves storePath undefined when BWS mode is configured and no --store flag is passed", () => {
    const res = parseWebCliArgs([], {
      BWS_ACCESS_TOKEN: "tok",
      OPTOUTOS_BWS_SECRET_ID: "sec",
    });
    expect(res.storePath).toBeUndefined();
  });

  it("supports --help and rejects invalid port numbers", () => {
    expect(parseWebCliArgs(["--help"], {}).help).toBe(true);
    expect(() => parseWebCliArgs(["--port", "not-a-port"], {})).toThrow(/port/i);
    expect(() => parseWebCliArgs(["--port", "70000"], {})).toThrow(/port/i);
  });
});

describe("parseAllowedOrigin", () => {
  it("returns undefined for unset or blank values", () => {
    expect(parseAllowedOrigin(undefined)).toBeUndefined();
    expect(parseAllowedOrigin("   ")).toBeUndefined();
  });

  it("accepts exact https origins, localhost http origins, and explicit LAN http origins", () => {
    expect(parseAllowedOrigin("https://optout.example.test")).toBe("https://optout.example.test");
    expect(parseAllowedOrigin("https://optout.example.test:8443")).toBe(
      "https://optout.example.test:8443",
    );
    expect(parseAllowedOrigin("http://localhost:8080")).toBe("http://localhost:8080");
    expect(parseAllowedOrigin("http://127.0.0.1:4173")).toBe("http://127.0.0.1:4173");
    expect(parseAllowedOrigin("http://203.0.113.10:4173")).toBe("http://203.0.113.10:4173");
    expect(isNonLocalhostPlaintextOrigin("http://203.0.113.10:4173")).toBe(true);
    expect(isNonLocalhostPlaintextOrigin("http://127.0.0.1:4173")).toBe(false);
    expect(isNonLocalhostPlaintextOrigin("https://optout.example.test")).toBe(false);
    expect(isNonLocalhostPlaintextOrigin(undefined)).toBe(false);
  });

  it("rejects wildcards, non-http(s) schemes, and origins with paths or trailing slashes", () => {
    expect(() => parseAllowedOrigin("*")).toThrow(/origin/i);
    expect(() => parseAllowedOrigin("https://optout.example.test/")).toThrow(/origin/i);
    expect(() => parseAllowedOrigin("https://optout.example.test/app")).toThrow(/origin/i);
    expect(() => parseAllowedOrigin("javascript:alert(1)")).toThrow(/origin/i);
  });
});
