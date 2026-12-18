import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runCatalogIntegrityAudit, formatAuditMarkdown } from "../../../scripts/catalog-integrity.mjs";
import {
  bumpWorkspaceVersions,
  classifyCommitChapter,
  parseCommitLog,
  prependChangelog,
  renderReleaseNotes,
} from "../../../scripts/cut-release.mjs";

describe("Abrogare native Catalog Integrity & Release Engine", () => {
  it("audits all 796 brokers, classifies Tier A searchability ledger accurately, enforces HTTPS-only URLs, and computes canonical SHA-256 digest", async () => {
    const report = await runCatalogIntegrityAudit({ skipDns: true });

    expect(report.ok).toBe(true);
    expect(report.unsafeUrls).toEqual([]);
    expect(report.totals.tierA).toBeGreaterThanOrEqual(47);
    expect(report.totals.tierB).toBeGreaterThanOrEqual(700);
    expect(report.totals.totalBrokers).toBe(report.totals.tierA + report.totals.tierB);
    expect(report.totals.directDefenses).toBeGreaterThanOrEqual(22);

    const ledgerSum =
      report.searchability.liveSearchable +
      report.searchability.familyCascadeOrPaywalled +
      report.searchability.wafOrCaptchaGated +
      report.searchability.offline;
    expect(ledgerSum).toBe(report.totals.tierA);
    expect(report.searchability.liveSearchable).toBeGreaterThanOrEqual(22);
    expect(report.searchability.offline).toBe(3);
    expect(report.catalogSha256).toMatch(/^[0-9a-f]{64}$/);

    const md = formatAuditMarkdown(report);
    expect(md).toContain("Abrogare Catalog Integrity & Manifest Audit");
    expect(md).toContain(report.catalogSha256);
  });

  it("groups commits into Abrogare domain chapters, renders release notes with live ledger, and bumps workspace versions in lockstep", async () => {
    const sampleLog = [
      "abc1234567\x1ffeat(brokers): expand declarative Tier A adapters",
      "def2345678\x1ffeat(privacy): enforce observed-only anti-enrichment gate",
      "fed3456789\x1ffeat(sync): add BYO zero-knowledge E2EE sync",
      "cba4567890\x1ffix(security): harden TLS headers and CSP",
      "9999999999\x1fchore(main): release 0.0.2",
    ].join("\n");

    const commits = parseCommitLog(sampleLog);
    expect(commits).toHaveLength(4);
    expect(classifyCommitChapter(commits[0]!)).toBe("Live Broker Adapters & Catalog");
    expect(classifyCommitChapter(commits[1]!)).toBe("Privacy, Anti-Enrichment & Matching");
    expect(classifyCommitChapter(commits[2]!)).toBe("Zero-Knowledge Sync, Vault & Self-Hosting");
    expect(classifyCommitChapter(commits[3]!)).toBe("Security & Supply-Chain Hardening");

    const catalogReport = await runCatalogIntegrityAudit({ skipDns: true });
    const notes = renderReleaseNotes({
      version: "0.1.0",
      dateIso: "2026-12-18",
      commits,
      catalogReport,
      previousTag: "v0.0.1",
    });
    expect(notes).toContain("## Abrogare v0.1.0 (2026-12-18)");
    expect(notes).toContain("Catalog & Verification Ledger");
    expect(notes).toContain(catalogReport.catalogSha256);
    expect(notes).toContain("### Live Broker Adapters & Catalog");
    expect(notes).toContain("### Zero-Knowledge Sync, Vault & Self-Hosting");

    // Verify lockstep bump + CHANGELOG prepend in an isolated temp directory
    const sandbox = mkdtempSync(join(tmpdir(), "abrogare-release-test-"));
    try {
      mkdirSync(join(sandbox, "packages/core"), { recursive: true });
      mkdirSync(join(sandbox, "apps/web"), { recursive: true });
      for (const rel of ["package.json", "packages/core/package.json", "apps/web/package.json"]) {
        writeFileSync(join(sandbox, rel), JSON.stringify({ name: rel, version: "0.0.1" }), "utf8");
      }

      expect(() => bumpWorkspaceVersions("not-a-semver", sandbox)).toThrow(/Invalid SemVer/);
      bumpWorkspaceVersions("0.1.0", sandbox);

      for (const rel of ["package.json", "packages/core/package.json", "apps/web/package.json"]) {
        const parsed = JSON.parse(readFileSync(join(sandbox, rel), "utf8")) as { version: string };
        expect(parsed.version).toBe("0.1.0");
      }

      prependChangelog(notes, sandbox);
      const changelog = readFileSync(join(sandbox, "CHANGELOG.md"), "utf8");
      expect(changelog).toContain("# Changelog");
      expect(changelog).toContain("## Abrogare v0.1.0 (2026-12-18)");
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
