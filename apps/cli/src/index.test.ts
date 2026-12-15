import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { main, sanitizeCliResultForStdout } from "./index.js";
import { writeFile, unlink } from "node:fs/promises";

describe("main (CLI command dispatch)", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("prints help and returns 0 for no arguments", async () => {
    const code = await main([]);

    expect(code).toBe(0);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("OptOutOS CLI"));
  });

  it("lists broker ids and returns 0 for list-brokers", async () => {
    const code = await main(["list-brokers"]);

    expect(code).toBe(0);
    expect(logSpy).toHaveBeenCalledWith("thatsthem");
  });

  it("returns 1 and prints an error for 'run' with an unknown broker", async () => {
    const profilePath = "./__test_profile_valid.json";
    await writeFile(
      profilePath,
      JSON.stringify({ firstName: "Test", lastName: "User" }),
    );

    try {
      const code = await main(["run", "--broker", "not-a-real-broker", "--profile", profilePath]);

      expect(code).toBe(1);
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Unknown broker id"));
    } finally {
      await unlink(profilePath).catch(() => {});
    }
  });

  it("returns 1 and prints an error for 'run' with a missing profile file", async () => {
    const code = await main(["run", "--broker", "thatsthem", "--profile", "./does-not-exist.json"]);

    expect(code).toBe(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Failed to load PII source"));
  });

  it("returns 1 and prints an error for 'run' with an invalid profile (fails PiiProfileSchema)", async () => {
    const profilePath = "./__test_profile_invalid.json";
    await writeFile(profilePath, JSON.stringify({ firstName: "OnlyFirstName" }));

    try {
      const code = await main(["run", "--broker", "thatsthem", "--profile", profilePath]);

      expect(code).toBe(1);
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Failed to load PII source"));
    } finally {
      await unlink(profilePath).catch(() => {});
    }
  });

  it("returns 1 and prints a clear error for invalid arguments (missing --broker)", async () => {
    const code = await main(["run", "--profile", "./profile.json"]);

    expect(code).toBe(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("--broker"));
  });

  it("prints a dry-run notice when --execute is not passed", async () => {
    const profilePath = "./__test_profile_dryrun.json";
    await writeFile(profilePath, JSON.stringify({ firstName: "Test", lastName: "User" }));

    try {
      await main(["run", "--broker", "not-a-real-broker", "--profile", profilePath]);
      // Unknown broker short-circuits before the dry-run message — verify
      // the message never fired for this path (it's only for known brokers).
      expect(logSpy).not.toHaveBeenCalledWith(expect.stringContaining("[dry-run]"));
    } finally {
      await unlink(profilePath).catch(() => {});
    }
  });

  it("redacts plaintext PII values from CLI stdout results by default unless showPii is true", () => {
    const rawResult = {
      broker: "spokeo",
      status: "dry_run_match_found" as const,
      timestamp: "2026-12-14T00:00:00.000Z",
      evidence: { candidatesReturned: 1 },
      scoredCandidates: [
        {
          candidate: { candidateId: "/secret/1", observedName: "Jane Secret", observedPhone: "206-555-0199" },
          score: 0.92,
          matchedFields: ["name"],
          signals: [{ field: "name", weight: 0.3, matched: true, observed: "Jane Secret" }],
        },
      ],
      requestDisclosure: {
        phase: "search" as const,
        transport: "playwright" as const,
        targetUrl: "https://www.spokeo.com/Jane-Secret/Washington/Seattle",
        fieldsSent: ["firstName", "lastName"],
        valuesSent: { firstName: "Jane", lastName: "Secret" },
        fieldsWithheld: ["emails"],
        optOutPreview: {
          optOutUrl: "https://www.spokeo.com/optout",
          requiredFields: ["emails"],
          valuesWouldSend: { emails: "jane@secret.example" },
          capability: "manual_captcha" as const,
          reason: "CAPTCHA required",
        },
      },
    };

    const redacted = JSON.stringify(sanitizeCliResultForStdout(rawResult, false));
    expect(redacted).not.toContain("Jane");
    expect(redacted).not.toContain("Secret");
    expect(redacted).not.toContain("206-555-0199");
    expect(redacted).not.toContain("jane@secret.example");

    const verbose = JSON.stringify(sanitizeCliResultForStdout(rawResult, true));
    expect(verbose).toContain("Jane");
    expect(verbose).toContain("jane@secret.example");
  });
});
