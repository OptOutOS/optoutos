#!/usr/bin/env node
/**
 * Reproducible clean-room Master Broker Catalog builder (Spec 013).
 *
 * Fuses official public US state government data broker registry exports:
 *   --ca <path>  California CalPrivacy / CPPA registry.csv (required)
 *   --tx <path>  Texas Secretary of State Chapter 510 CSV export (optional)
 *   --or <path>  Oregon DFR dfcs_db.txt tab-delimited export (optional)
 *   --vt <path>  Vermont Secretary of State Act 138 CSV export (optional, effective 2027-01-01)
 *   --out <path> Output JSON snapshot path (default: packages/core/data/master-broker-catalog.json)
 *   --date <YYYY-MM-DD> Override lastModified date (default: today UTC)
 *
 * Strictly enforces public role-email filtering (`includeNonRoleEmails: false`)
 * so zero personal employee emails enter git.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  fuseMultiStateRegistries,
  parseCppaRegistryCsv,
  parseOregonDfrTxt,
  parseTexasSosCsv,
  parseVermontSosCsv,
} from "../packages/core/dist/index.js";

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

const caPath = getArg("--ca");
if (!caPath) {
  console.error("Usage: node scripts/build-master-catalog.mjs --ca <ca.csv> [--tx <tx.csv>] [--or <or.txt>] [--vt <vt.csv>] [--out <out.json>] [--date YYYY-MM-DD]");
  process.exit(1);
}

const txPath = getArg("--tx");
const orPath = getArg("--or");
const vtPath = getArg("--vt");
const dateStr = getArg("--date") ?? new Date().toISOString().slice(0, 10);
const outPath = resolve(getArg("--out") ?? "packages/core/data/master-broker-catalog.json");

const caCsv = readFileSync(resolve(caPath), "utf8");
const caSnapshot = parseCppaRegistryCsv(caCsv, {
  includeNonRoleEmails: false,
  lastModified: getArg("--ca-date") ?? dateStr,
});

const txRecords = txPath
  ? parseTexasSosCsv(readFileSync(resolve(txPath), "utf8"), { includeNonRoleEmails: false })
  : [];
const orRecords = orPath
  ? parseOregonDfrTxt(readFileSync(resolve(orPath), "latin1"))
  : [];
const vtRecords = vtPath
  ? parseVermontSosCsv(readFileSync(resolve(vtPath), "utf8"), { includeNonRoleEmails: false })
  : [];

const fused = fuseMultiStateRegistries({
  caSnapshot,
  txRecords,
  orRecords,
  vtRecords,
  caLastModified: getArg("--ca-date") ?? dateStr,
  txLastModified: dateStr,
  orLastModified: dateStr,
  vtLastModified: dateStr,
  lastModified: dateStr,
});

writeFileSync(outPath, `${JSON.stringify(fused, null, 2)}\n`, "utf8");

const counts = {
  total: fused.recordCount,
  ca: fused.entries.filter((e) => e.registries.includes("ca")).length,
  tx: fused.entries.filter((e) => e.registries.includes("tx")).length,
  or: fused.entries.filter((e) => e.registries.includes("or")).length,
  vt: fused.entries.filter((e) => e.registries.includes("vt")).length,
  multiState: fused.entries.filter((e) => e.registries.length >= 2).length,
  critical: fused.entries.filter((e) => e.priorityTier === "critical").length,
  high: fused.entries.filter((e) => e.priorityTier === "high").length,
  breached: fused.entries.filter((e) => (e.txDisclosures?.securityBreaches ?? 0) > 0).length,
  childData: fused.entries.filter((e) => e.disclosures.minors || e.txDisclosures?.dataOfKnownChild).length,
  cascadeHubs: fused.entries.filter((e) => Boolean(e.parentFamilyId)).length,
  roleEmails: fused.entries.filter((e) => Boolean(e.complianceEmail)).length,
};
console.log(`Wrote ${outPath}`);
console.log(JSON.stringify(counts, null, 2));
