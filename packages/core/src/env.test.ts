import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readAppEnv, resolveDefaultDataDir } from "./env.js";

describe("readAppEnv & resolveDefaultDataDir (Spec 010 AC-2)", () => {
  it("AC-2: prefers ABROGARE_* over legacy OPTOUTOS_* when both are set", () => {
    const env = {
      ABROGARE_WEB_PORT: "5000",
      OPTOUTOS_WEB_PORT: "4173",
    };
    expect(readAppEnv("WEB_PORT", env)).toBe("5000");
  });

  it("AC-2: falls back to legacy OPTOUTOS_* when ABROGARE_* is unset", () => {
    const env = {
      OPTOUTOS_WEB_PORT: "4173",
    };
    expect(readAppEnv("WEB_PORT", env)).toBe("4173");
  });

  it("AC-2: honors explicit empty ABROGARE_* string over legacy OPTOUTOS_*", () => {
    const env = {
      ABROGARE_ALLOWED_ORIGIN: "",
      OPTOUTOS_ALLOWED_ORIGIN: "https://legacy.example.test",
    };
    expect(readAppEnv("ALLOWED_ORIGIN", env)).toBe("");
  });

  it("AC-2: returns undefined when neither ABROGARE_* nor OPTOUTOS_* is set", () => {
    expect(readAppEnv("BWS_SECRET_ID", {})).toBeUndefined();
  });

  it("AC-2: uses ~/.abrogare for fresh installs, falls back to ~/.optoutos if only legacy dir exists", () => {
    const home = "/virtual/home";
    const primary = join(home, ".abrogare");
    const legacy = join(home, ".optoutos");

    // Fresh install -> ~/.abrogare
    expect(resolveDefaultDataDir(home, () => false)).toBe(primary);

    // Existing legacy install -> preserves ~/.optoutos
    expect(resolveDefaultDataDir(home, (p) => p === legacy)).toBe(legacy);

    // Both exist -> prefers ~/.abrogare
    expect(resolveDefaultDataDir(home, (p) => p === primary || p === legacy)).toBe(primary);
  });
});
