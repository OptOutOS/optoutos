import { describe, it, expect } from "vitest";
import { parseWebCliArgs } from "./cli-args.js";

describe("parseWebCliArgs", () => {
  it("defaults to port 4173 and ~/.optoutos/household.enc.json when no env or flags are given", () => {
    const res = parseWebCliArgs([], {});
    expect(res.help).toBe(false);
    expect(res.port).toBe(4173);
    expect(res.storePath).toMatch(/\.optoutos[\\/]household\.enc\.json$/);
  });

  it("reads port and store path from env vars and lets CLI flags override them", () => {
    const fromEnv = parseWebCliArgs([], {
      OPTOUTOS_WEB_PORT: "5050",
      OPTOUTOS_WEB_STORE_PATH: "/env/store.enc.json",
    });
    expect(fromEnv.port).toBe(5050);
    expect(fromEnv.storePath).toBe("/env/store.enc.json");

    const fromFlags = parseWebCliArgs(["--port", "6060", "--store", "/flag/store.enc.json"], {
      OPTOUTOS_WEB_PORT: "5050",
      OPTOUTOS_WEB_STORE_PATH: "/env/store.enc.json",
    });
    expect(fromFlags.port).toBe(6060);
    expect(fromFlags.storePath).toBe("/flag/store.enc.json");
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
