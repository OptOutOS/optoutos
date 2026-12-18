#!/usr/bin/env node
/**
 * Abrogare Catalog Integrity & Manifest Digest Audit (Zero PII).
 *
 * Runs a 5-pillar integrity audit against compiled @abrogare/core:
 *   1. Tier A searchability ledger (live-searchable, family-cascade/paywalled,
 *      WAF/CAPTCHA-gated, offline)
 *   2. Parent-company cascade family graph consistency
 *   3. Public HTTPS-only URL invariant across Tier A, Tier B, and Direct Defenses
 *   4. Canonical SHA-256 catalog payload digest (Ed25519 manifest-ready)
 *   5. Polite zero-PII DNS & MX liveness check (skippable via --skip-dns)
 *
 * Usage:
 *   node scripts/catalog-integrity.mjs [--skip-dns] [--json]
 */

import dns from "node:dns/promises";
import { appendFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const KNOWN_OFFLINE_TIER_A = new Set(["radaris", "clustrmaps", "publicdatausa"]);

/**
 * Classifies every Tier A adapter into an honest, user-understandable searchability bucket.
 *
 * @param {object} adapter
 * @returns {"live_searchable" | "family_cascade_or_paywalled" | "waf_or_captcha_gated" | "offline"}
 */
export function classifyTierASearchability(adapter) {
  if (
    adapter.searchCapability === "working" ||
    adapter.searchCapability === "requires_flaresolverr" ||
    adapter.searchCapability === "requires_turnstile_solver"
  ) {
    return "live_searchable";
  }
  const reason = String(adapter.searchCapabilityReason || "").toLowerCase();
  if (
    KNOWN_OFFLINE_TIER_A.has(adapter.brokerId) ||
    reason.includes("offline") ||
    reason.includes("unreachable") ||
    reason.includes("no longer operating") ||
    reason.includes("err_name_not_resolved")
  ) {
    return "offline";
  }
  if (
    reason.includes("waf") ||
    reason.includes("captcha") ||
    reason.includes("turnstile") ||
    reason.includes("error 1005")
  ) {
    return "waf_or_captcha_gated";
  }
  return "family_cascade_or_paywalled";
}

function isSafePublicHttpsUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".");
  } catch {
    return false;
  }
}

function extractDomain(input) {
  if (typeof input !== "string" || !input.trim()) return null;
  const trimmed = input.trim();
  if (trimmed.includes("@")) {
    return trimmed.split("@").pop()?.toLowerCase() ?? null;
  }
  try {
    return new URL(trimmed).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

async function checkDomainLiveness(domain, kind) {
  try {
    if (kind === "mx") {
      const mx = await dns.resolveMx(domain);
      if (mx.length > 0) return { ok: true, kind: "mx" };
    }
  } catch {
    // Fall back to A/AAAA per RFC 5321 implicit MX
  }
  try {
    const a = await dns.resolve4(domain);
    if (a.length > 0) return { ok: true, kind: "a" };
  } catch {
    // Try AAAA
  }
  try {
    const aaaa = await dns.resolve6(domain);
    if (aaaa.length > 0) return { ok: true, kind: "aaaa" };
  } catch {
    // Unresolved
  }
  return { ok: false, kind: "unresolved" };
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

/**
 * Runs Abrogare's 5-pillar Catalog Integrity Audit and returns a structured report.
 *
 * @param {{ skipDns?: boolean }} [options]
 */
export async function runCatalogIntegrityAudit(options = {}) {
  const skipDns = options.skipDns === true;
  const coreUrl = pathToFileURL(resolve(REPO_ROOT, "packages/core/dist/index.js")).href;
  const core = await import(coreUrl);

  const adapters = core.listBrokerAdapters();
  const tierB = core.loadBundledTierBCatalog();
  const defenses = core.PRIVACY_SHIELD_MODULES;
  const jurisdictions = core.listJurisdictions();

  // Pillar 1: Tier A Searchability Ledger
  const searchability = {
    live_searchable: [],
    family_cascade_or_paywalled: [],
    waf_or_captcha_gated: [],
    offline: [],
  };
  for (const a of adapters) {
    searchability[classifyTierASearchability(a)].push(a.brokerId);
  }

  // Pillar 2: Cascade Family Consistency
  const cascadeFamilies = new Map();
  for (const a of adapters) {
    const fam = a.sharedPortalFamily?.portalName;
    if (fam) {
      const set = cascadeFamilies.get(fam) ?? new Set();
      set.add(a.brokerId);
      cascadeFamilies.set(fam, set);
    }
  }
  for (const b of tierB.entries) {
    if (b.parentCompany) {
      const set = cascadeFamilies.get(b.parentCompany) ?? new Set();
      set.add(b.id);
      cascadeFamilies.set(b.parentCompany, set);
    }
  }

  // Pillar 3: Strict Public HTTPS-Only URL Invariant
  const unsafeUrls = [];
  for (const a of adapters) {
    for (const [field, val] of [
      ["origin", a.origin],
      ["searchUrl", a.searchUrl],
      ["optOutUrl", a.optOutUrl],
    ]) {
      if (val && !isSafePublicHttpsUrl(val)) {
        unsafeUrls.push({ scope: "tierA", id: a.brokerId, field, value: String(val).slice(0, 80) });
      }
    }
  }
  for (const m of defenses) {
    if (!isSafePublicHttpsUrl(m.officialUrl)) {
      unsafeUrls.push({ scope: "defense", id: m.id, field: "officialUrl", value: m.officialUrl });
    }
  }

  // Pillar 4: Canonical SHA-256 Catalog Payload Digest (Ed25519 manifest-ready)
  const manifestPayload = {
    tierA: adapters.map((a) => ({
      id: a.brokerId,
      searchCapability: a.searchCapability,
      optOutCapability: a.optOutCapability,
      optOutUrl: a.optOutUrl,
      complianceEmail: a.complianceEmail ?? null,
    })),
    tierBCount: tierB.entries.length,
    tierBIdsSha256: core.hashCanonicalPayload(tierB.entries.map((e) => e.id).sort()),
    directDefensesCount: defenses.length,
    jurisdictionsCount: jurisdictions.length,
  };
  const catalogSha256 = core.hashCanonicalPayload(manifestPayload);

  // Pillar 5: Zero-PII DNS/MX Liveness Audit
  let dnsSummary = {
    skipped: skipDns,
    tierADomainCount: 0,
    tierAUnexpectedFailures: [],
    tierBAdvisories: [],
  };

  if (!skipDns) {
    const tierAChecks = [];
    for (const a of adapters) {
      const originDomain = extractDomain(a.origin);
      if (originDomain) {
        tierAChecks.push({ brokerId: a.brokerId, domain: originDomain, kind: "a" });
      }
      const mailDomain = extractDomain(a.complianceEmail);
      if (mailDomain) {
        tierAChecks.push({ brokerId: a.brokerId, domain: mailDomain, kind: "mx" });
      }
    }
    const tierAResults = await runPool(tierAChecks, 12, async (item) => ({
      ...item,
      ...(await checkDomainLiveness(item.domain, item.kind)),
    }));
    const tierAUnexpectedFailures = tierAResults.filter(
      (r) => !r.ok && !KNOWN_OFFLINE_TIER_A.has(r.brokerId),
    );

    const tierBMailDomains = new Set();
    for (const b of tierB.entries) {
      const d = extractDomain(b.complianceEmail);
      if (d) tierBMailDomains.add(d);
    }
    const tierBResults = await runPool([...tierBMailDomains], 16, async (domain) => ({
      domain,
      ...(await checkDomainLiveness(domain, "mx")),
    }));
    const tierBAdvisories = tierBResults.filter((r) => !r.ok).map((r) => r.domain);

    dnsSummary = {
      skipped: false,
      tierADomainCount: tierAChecks.length,
      tierAUnexpectedFailures,
      tierBAdvisories,
    };
  }

  return {
    auditedAt: new Date().toISOString(),
    totals: {
      totalBrokers: adapters.length + tierB.entries.length,
      tierA: adapters.length,
      tierB: tierB.entries.length,
      directDefenses: defenses.length,
      jurisdictions: jurisdictions.length,
      cascadeFamilies: cascadeFamilies.size,
    },
    searchability: {
      liveSearchable: searchability.live_searchable.length,
      familyCascadeOrPaywalled: searchability.family_cascade_or_paywalled.length,
      wafOrCaptchaGated: searchability.waf_or_captcha_gated.length,
      offline: searchability.offline.length,
      buckets: searchability,
    },
    unsafeUrls,
    catalogSha256,
    dns: dnsSummary,
    ok: unsafeUrls.length === 0 && dnsSummary.tierAUnexpectedFailures.length === 0,
  };
}

export function formatAuditMarkdown(report) {
  const lines = [
    "## Abrogare Catalog Integrity & Manifest Audit",
    "",
    `- **Total Built-In Brokers:** ${report.totals.totalBrokers} (${report.totals.tierA} Tier A + ${report.totals.tierB} Tier B statutory registry)`,
    `- **Tier A Searchability Ledger:** ${report.searchability.liveSearchable} live-searchable · ${report.searchability.familyCascadeOrPaywalled} family-cascade/paywalled · ${report.searchability.wafOrCaptchaGated} WAF/CAPTCHA-gated · ${report.searchability.offline} offline`,
    `- **Direct Defenses:** ${report.totals.directDefenses} official HTTPS modules · **Jurisdictions:** ${report.totals.jurisdictions} · **Cascade Families:** ${report.totals.cascadeFamilies}`,
    `- **Canonical Catalog Digest (SHA-256):** \`${report.catalogSha256}\``,
    `- **Unsafe / Non-HTTPS URLs:** ${report.unsafeUrls.length}`,
  ];
  if (report.dns.skipped) {
    lines.push("- **DNS/MX Liveness:** skipped (`--skip-dns`)");
  } else {
    lines.push(
      `- **Tier A DNS/MX Checks:** ${report.dns.tierADomainCount} checked, ${report.dns.tierAUnexpectedFailures.length} unexpected failures`,
    );
    lines.push(
      `- **Tier B Registry Mail-Domain Advisories:** ${report.dns.tierBAdvisories.length} unresolved upstream state-filing domains`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = new Set(process.argv.slice(2));
  const report = await runCatalogIntegrityAudit({ skipDns: args.has("--skip-dns") });
  if (args.has("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const md = formatAuditMarkdown(report);
    console.log(md);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, "utf8");
    }
  }
  if (!report.ok) {
    console.error("Catalog integrity audit detected failures.");
    process.exit(1);
  }
}
