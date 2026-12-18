#!/usr/bin/env node
/**
 * Zero-PII weekly broker catalog liveness & DNS/MX audit.
 *
 * Verifies:
 *  1. Every Tier A adapter's optOutUrl/searchUrl parses as valid https:// and
 *     its host resolves in DNS; any complianceEmail domain resolves MX or A/AAAA.
 *  2. Every Tier B entry in the bundled multi-state catalog has valid https://
 *     privacy/website URLs whose hosts resolve in DNS and valid complianceEmail MX.
 *
 * Uses polite DNS-only checks (zero HTTP scraping, zero Cloudflare hits, zero PII).
 *
 * Usage:
 *   node scripts/audit-brokers.mjs [--tier-a-only] [--json]
 */

import dns from "node:dns/promises";
import { appendFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const tierAOnly = args.has("--tier-a-only");
const jsonMode = args.has("--json");

const coreModuleUrl = pathToFileURL(
  resolve(rootDir, "packages/core/dist/index.js"),
).href;
const core = await import(coreModuleUrl);

/** @type {Map<string, Promise<boolean>>} */
const hostCache = new Map();
/** @type {Map<string, Promise<boolean>>} */
const mxCache = new Map();

function checkHostResolves(hostname) {
  const key = hostname.toLowerCase();
  const cached = hostCache.get(key);
  if (cached) return cached;
  const p = (async () => {
    try {
      await dns.lookup(key);
      return true;
    } catch {
      try {
        const a = await dns.resolve4(key);
        if (a.length > 0) return true;
      } catch {
        // try AAAA next
      }
      try {
        const aaaa = await dns.resolve6(key);
        return aaaa.length > 0;
      } catch {
        return false;
      }
    }
  })();
  hostCache.set(key, p);
  return p;
}

function checkMailDomainResolves(domain) {
  const key = domain.toLowerCase();
  const cached = mxCache.get(key);
  if (cached) return cached;
  const p = (async () => {
    try {
      const mx = await dns.resolveMx(key);
      if (mx.length > 0) return true;
    } catch {
      // RFC 5321 allows A/AAAA fallback
    }
    return checkHostResolves(key);
  })();
  mxCache.set(key, p);
  return p;
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => next()),
  );
  return results;
}

function parseHttpsHost(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { ok: false, reason: "missing URL" };
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") {
      return { ok: false, reason: `non-https protocol (${parsed.protocol})` };
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return { ok: false, reason: "invalid hostname" };
    }
    return { ok: true, hostname: parsed.hostname };
  } catch {
    return { ok: false, reason: "malformed URL" };
  }
}

const tierAIds = core.listBrokerIds();
const tierAAdapters = tierAIds
  .map((id) => core.getBrokerAdapter(id))
  .filter(Boolean);

const tierAFindings = [];
const tierAKnownUnavailable = [];

await runWithConcurrency(tierAAdapters, 12, async (adapter) => {
  const id = adapter.brokerId;
  const name = adapter.brokerName;
  const isKnownUnavailable = adapter.optOutCapability === "unavailable";

  const primaryUrl = adapter.optOutUrl || adapter.searchUrl;
  const parsed = parseHttpsHost(primaryUrl);
  if (!parsed.ok) {
    tierAFindings.push({
      tier: "A",
      id,
      name,
      issue: `optOutUrl/searchUrl invalid: ${parsed.reason}`,
      target: primaryUrl || "",
    });
  } else {
    const resolves = await checkHostResolves(parsed.hostname);
    if (!resolves) {
      const finding = {
        tier: "A",
        id,
        name,
        issue: "DNS resolution failed",
        target: parsed.hostname,
      };
      if (isKnownUnavailable) {
        tierAKnownUnavailable.push(finding);
      } else {
        tierAFindings.push(finding);
      }
    }
  }

  if (adapter.complianceEmail && adapter.complianceEmail.includes("@")) {
    const mailDomain = adapter.complianceEmail.split("@")[1];
    const mailOk = await checkMailDomainResolves(mailDomain);
    if (!mailOk) {
      const finding = {
        tier: "A",
        id,
        name,
        issue: "compliance email domain has no MX or A/AAAA record",
        target: mailDomain,
      };
      if (isKnownUnavailable) {
        tierAKnownUnavailable.push(finding);
      } else {
        tierAFindings.push(finding);
      }
    }
  }
});

let tierBCount = 0;
const tierBFindings = [];
if (!tierAOnly) {
  const snapshot = core.loadBundledTierBCatalog();
  const entries = snapshot.entries || [];
  tierBCount = entries.length;
  await runWithConcurrency(entries, 32, async (entry) => {
    const rawUrl = entry.privacyUrl || (entry.websites && entry.websites[0]);
    if (rawUrl) {
      const parsed = parseHttpsHost(rawUrl);
      if (!parsed.ok) {
        tierBFindings.push({
          tier: "B",
          id: entry.id,
          name: entry.name,
          issue: `URL invalid: ${parsed.reason}`,
          target: rawUrl,
        });
      } else {
        const resolves = await checkHostResolves(parsed.hostname);
        if (!resolves) {
          tierBFindings.push({
            tier: "B",
            id: entry.id,
            name: entry.name,
            issue: "DNS resolution failed",
            target: parsed.hostname,
          });
        }
      }
    }

    if (entry.complianceEmail && entry.complianceEmail.includes("@")) {
      const mailDomain = entry.complianceEmail.split("@")[1];
      const mailOk = await checkMailDomainResolves(mailDomain);
      if (!mailOk) {
        tierBFindings.push({
          tier: "B",
          id: entry.id,
          name: entry.name,
          issue: "compliance email domain has no MX or A/AAAA record",
          target: mailDomain,
        });
      }
    }
  });
}

const summary = {
  checkedAt: new Date().toISOString(),
  tierAChecked: tierAAdapters.length,
  tierBChecked: tierBCount,
  tierAFindings,
  tierAKnownUnavailable,
  tierBFindingsCount: tierBFindings.length,
  tierBFindingsSample: tierBFindings.slice(0, 25),
};

const mdLines = [
  "## Weekly Broker Catalog DNS & MX Audit",
  "",
  `- **Checked at:** \`${summary.checkedAt}\``,
  `- **Tier A adapters checked:** ${summary.tierAChecked} (**${tierAFindings.length}** unexpected finding(s), ${tierAKnownUnavailable.length} known-unavailable)`,
  `- **Tier B catalog entries checked:** ${summary.tierBChecked} (**${tierBFindings.length}** advisory finding(s))`,
  "",
];

if (tierAFindings.length > 0) {
  mdLines.push(
    "### Tier A Unexpected Findings",
    "",
    "| Broker ID | Name | Issue | Target |",
    "| --- | --- | --- | --- |",
  );
  for (const f of tierAFindings) {
    mdLines.push(`| \`${f.id}\` | ${f.name} | ${f.issue} | \`${f.target}\` |`);
  }
  mdLines.push("");
}

if (tierAKnownUnavailable.length > 0) {
  mdLines.push(
    "### Tier A Known-Unavailable Adapters (Still Offline)",
    "",
    "| Broker ID | Name | Issue | Target |",
    "| --- | --- | --- | --- |",
  );
  for (const f of tierAKnownUnavailable) {
    mdLines.push(`| \`${f.id}\` | ${f.name} | ${f.issue} | \`${f.target}\` |`);
  }
  mdLines.push("");
}

if (tierBFindings.length > 0) {
  mdLines.push(
    `### Tier B Advisory Findings (showing ${Math.min(25, tierBFindings.length)} of ${tierBFindings.length})`,
    "",
    "| Broker ID | Name | Issue | Target |",
    "| --- | --- | --- | --- |",
  );
  for (const f of summary.tierBFindingsSample) {
    mdLines.push(`| \`${f.id}\` | ${f.name} | ${f.issue} | \`${f.target}\` |`);
  }
  mdLines.push("");
}

const markdown = mdLines.join("\n");
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, "utf8");
}

if (jsonMode) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log(markdown);
}

// Fail only on unexpected Tier A regressions; known-unavailable adapters and
// Tier B state-registry drift are surfaced as advisory tables in the summary.
if (tierAFindings.length > 0) {
  process.exitCode = 1;
}
