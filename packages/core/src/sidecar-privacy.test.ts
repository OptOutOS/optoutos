import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Regression guard for Issue #111 (P1 privacy):
 * FlareSolverr and Byparr sidecars receive full broker search URLs containing
 * household names/states. Both services must default to LOG_LEVEL=error,
 * disable LOG_HTML, and enforce bounded Docker log rotation.
 */
describe("compose.yml sidecar log privacy (Issue #111)", () => {
  it("enforces error-only defaults, LOG_HTML=false, and bounded Docker log rotation on flaresolverr and byparr", () => {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
    const compose = readFileSync(resolve(repoRoot, "compose.yml"), "utf8");

    const flareIdx = compose.indexOf("\n  flaresolverr:");
    const byparrIdx = compose.indexOf("\n  byparr:");
    const volumesIdx = compose.indexOf("\nvolumes:");
    expect(flareIdx).toBeGreaterThan(0);
    expect(byparrIdx).toBeGreaterThan(flareIdx);
    expect(volumesIdx).toBeGreaterThan(byparrIdx);

    const flareBlock = compose.slice(flareIdx, byparrIdx);
    const byparrBlock = compose.slice(byparrIdx, volumesIdx);

    for (const [name, block] of [
      ["flaresolverr", flareBlock],
      ["byparr", byparrBlock],
    ] as const) {
      expect(block, `${name} must default LOG_LEVEL to error`).toMatch(
        /LOG_LEVEL:\s*\$\{[A-Z_]+:-error\}/,
      );
      expect(block, `${name} must configure bounded logging driver`).toMatch(/^\s*logging:\s*$/m);
      expect(block, `${name} must bound max-size`).toMatch(/^\s*max-size:\s*"5m"\s*$/m);
      expect(block, `${name} must bound max-file`).toMatch(/^\s*max-file:\s*"2"\s*$/m);
    }

    expect(flareBlock).toMatch(/^\s*LOG_HTML:\s*"false"\s*$/m);
  });
});
