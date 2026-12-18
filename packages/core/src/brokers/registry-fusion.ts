import {
  TierBCatalogSnapshotSchema,
  type OregonRegistration,
  type RegistryIds,
  type RegistryJurisdiction,
  type RegistrySourceSnapshot,
  type TexasDisclosures,
  type TierBBrokerDisclosures,
  type TierBBrokerEntry,
  type TierBCatalogSnapshot,
  type TierBContactKind,
  type TierBRegulatedFlags,
} from "./catalog-schema.js";
import { classifyPriorityAndTags, matchCascadeFamily } from "./cascade-families.js";
import {
  buildTierADomainMap,
  classifyTierBSkipRecommendation,
  CPPA_REGISTRY_SOURCE_URL,
  extractRootHost,
  isPublicRoleComplianceEmail,
  MAX_CPPA_CSV_BYTES,
  matchTierAAdapters,
  normalizeHttpsUrl,
  parseDbaList,
  parseRfc4180Csv,
  parseUrlList,
} from "./catalog.js";

export const TEXAS_SOS_REGISTRY_URL =
  "https://texas-sos.appianportalsgov.com/data-broker-registry";
export const OREGON_DFR_REGISTRY_URL =
  "https://www4.cbs.state.or.us/exs/all/mylicsearch/index.cfm?fuseaction=search.show_download&group_id=20&profession_id=28&profession_sub_id=28000";
export const VERMONT_SOS_REGISTRY_URL =
  "https://bizfilings.vermont.gov/online/DatabrokerInquire/";
export const ABROGARE_MASTER_CATALOG_SOURCE_URL =
  "https://github.com/abrogare/abrogare/blob/main/packages/core/data/master-broker-catalog.json";

export const EMPTY_TIER_B_DISCLOSURES: TierBBrokerDisclosures = {
  minors: false,
  accountLogins: false,
  govIds: false,
  citizenship: false,
  union: false,
  sexualOrientation: false,
  genderIdentity: false,
  biometrics: false,
  preciseGeolocation: false,
  reproductiveHealth: false,
  sharedForeignActor: false,
  sharedFederalGov: false,
  sharedStateGov: false,
  sharedLawEnforcementNoSubpoena: false,
  sharedGenAiDeveloper: false,
};

export const EMPTY_TIER_B_REGULATED: TierBRegulatedFlags = {
  fcra: false,
  glba: false,
  iippa: false,
  cmia: false,
  hipaa: false,
};

const CANONICAL_JURISDICTION_ORDER: readonly RegistryJurisdiction[] = ["ca", "tx", "or", "vt"];

const LEGAL_SUFFIX_TOKENS = new Set([
  "inc",
  "incorporated",
  "llc",
  "ltd",
  "limited",
  "corp",
  "corporation",
  "co",
  "company",
  "lp",
  "llp",
  "plc",
  "gmbh",
  "sa",
  "bv",
  "pty",
  "holdings",
  "holding",
  "group",
  "international",
  "usa",
  "us",
  "north",
  "america",
]);

const US_STATE_CORP_PHRASE_RE =
  /\ba\s+(?:delaware|california|texas|oregon|vermont|new\s+york|florida|nevada|virginia|ohio|illinois|massachusetts|washington|georgia|colorado|maryland|pennsylvania|michigan|minnesota|arizona|utah|indiana|wisconsin)\s+corporation\b|\ba\s+corporation\s+of\s+[a-z]+\b/gi;

const SIMPLE_EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

function assertImportPayloadBounds(rawText: string, label: string): void {
  const byteLen = Buffer.byteLength(rawText, "utf8");
  if (byteLen === 0) {
    throw new Error(`${label} import payload is empty.`);
  }
  if (byteLen > MAX_CPPA_CSV_BYTES) {
    throw new Error(
      `${label} import payload exceeds maximum allowed size (${MAX_CPPA_CSV_BYTES} bytes).`,
    );
  }
  const trimmedStart = rawText.trimStart().slice(0, 64).toLowerCase();
  if (trimmedStart.startsWith("<!doctype html") || trimmedStart.startsWith("<html")) {
    throw new Error(`${label} import payload appears to be HTML rather than tabular data.`);
  }
}

function sanitizeBrokerIdSlug(raw: string): string {
  const lower = raw.trim().toLowerCase();
  let slug = "";
  let prevDash = false;
  for (const ch of lower) {
    const isAlnum = (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9");
    if (isAlnum) {
      slug += ch;
      prevDash = false;
    } else if (!prevDash && slug.length > 0) {
      slug += "-";
      prevDash = true;
    }
  }
  while (slug.endsWith("-")) {
    slug = slug.slice(0, -1);
  }
  return slug.slice(0, 64);
}

/**
 * Strips legal suffixes, punctuation, DBA suffixes, and state-of-incorporation
 * qualifiers to produce a compact alphanumeric cross-state match key.
 */
export function compactLegalEntityName(raw: string): string {
  let text = raw.toLowerCase().trim();
  if (!text) return "";
  text = text.replace(US_STATE_CORP_PHRASE_RE, " ");
  const dbaMatch = /\bd\/?b\/?a\b/i.exec(text);
  if (dbaMatch && dbaMatch.index > 0) {
    text = text.slice(0, dbaMatch.index);
  }
  text = text.replace(/&/g, " and ");
  // Replace non-alphanumeric chars with spaces linearly (zero ReDoS)
  let cleaned = "";
  for (const ch of text) {
    const isAlnum = (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9");
    cleaned += isAlnum ? ch : " ";
  }
  const tokens = cleaned
    .split(" ")
    .filter((tok) => tok.length > 0 && !LEGAL_SUFFIX_TOKENS.has(tok));
  return tokens.join("");
}

function extractInlineDba(rawName: string): { legalName: string; inlineDba: string[] } {
  const dbaMatch = /\bd\/?b\/?a\b/i.exec(rawName);
  if (!dbaMatch || dbaMatch.index <= 0) {
    return { legalName: rawName.trim(), inlineDba: [] };
  }
  const legalName = rawName.slice(0, dbaMatch.index).trim();
  const trailing = rawName.slice(dbaMatch.index + dbaMatch[0].length).trim();
  if (!trailing) {
    return { legalName: rawName.trim(), inlineDba: [] };
  }
  const dbaList = parseDbaList(trailing);
  return { legalName: legalName || rawName.trim(), inlineDba: dbaList };
}

function parseFlexibleBool(raw: string | undefined): boolean {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "yes" || v === "true" || v === "y" || v === "1";
}

function parseBreachCount(raw: string | undefined): number {
  const cleaned = (raw ?? "").trim().replace(/,/g, "");
  if (!cleaned || /^(?:n\/a|na|none|-|no)$/i.test(cleaned)) return 0;
  // Texas SOS Appian Excel exports serialize integer counts as floats like "1.0" or "2.0"
  if (!/^\d+(?:\.0+)?$/.test(cleaned)) return 0;
  const parsed = Number.parseInt(cleaned.split(".")[0] ?? "0", 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function formatYyyymmddDate(raw: string | undefined): string | undefined {
  const trimmed = (raw ?? "").trim();
  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return undefined;
}

function maybeExtractDomainUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes(" ") || !trimmed.includes(".")) return undefined;
  return normalizeHttpsUrl(trimmed);
}

function filterComplianceEmail(
  rawEmail: string | undefined,
  includeNonRoleEmails: boolean,
): string | undefined {
  const email = (rawEmail ?? "").trim().toLowerCase();
  if (!email || !SIMPLE_EMAIL_RE.test(email)) return undefined;
  if (includeNonRoleEmails) return email;
  return isPublicRoleComplianceEmail(email) ? email : undefined;
}

export interface ParsedTexasRegistryRecord {
  registrationNumber: string;
  name: string;
  dba: string[];
  websites: string[];
  privacyUrl?: string;
  complianceEmail?: string;
  disclosures: TexasDisclosures;
}

export interface ParseRegistryOptions {
  /** Include non-role individual emails (ONLY for private local household imports; NEVER for committed snapshots). */
  includeNonRoleEmails?: boolean;
}

/**
 * Parses an official Texas Secretary of State (Chapter 510) Data Broker Registry CSV export.
 * Handles Appian's optional 2-row export metadata banner and Excel float breach counts ("1.0").
 */
export function parseTexasSosCsv(
  csvText: string,
  options: ParseRegistryOptions = {},
): ParsedTexasRegistryRecord[] {
  assertImportPayloadBounds(csvText, "Texas SOS CSV");
  const rows = parseRfc4180Csv(csvText);
  if (rows.length < 2) {
    throw new Error("Texas SOS CSV must contain a header row and at least one registration row.");
  }

  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 6); i++) {
    const normalized = (rows[i] ?? []).map((cell) => cell.trim().toLowerCase());
    if (
      normalized.some((h) => h.includes("registration number")) &&
      normalized.some((h) => h.includes("full legal name") || h.includes("data broker name"))
    ) {
      headerRowIdx = i;
      break;
    }
  }
  if (headerRowIdx < 0) {
    throw new Error(
      "Texas SOS CSV is missing required headers ('Registration Number' and 'Full Legal Name').",
    );
  }

  const headers = (rows[headerRowIdx] ?? []).map((h) => h.trim().toLowerCase());
  const colIndex = (needles: readonly string[]): number =>
    headers.findIndex((h) => needles.some((needle) => h.includes(needle)));

  const colReg = colIndex(["registration number"]);
  const colName = colIndex(["full legal name", "data broker name"]);
  const colEmail = colIndex(["data broker email", "email address"]);
  const colWebsite = colIndex(["website"]);
  const colConsumerRights = colIndex(["consumer rights link", "opt-out", "privacy"]);
  const colCredentialing = colIndex(["purchaser credentialing"]);
  const colKnownChild = colIndex(["known child", "minors"]);
  const colBreaches = colIndex(["number of security breaches", "security breaches"]);
  const colSubmitted = colIndex(["submitted on"]);

  const includeNonRoleEmails = options.includeNonRoleEmails ?? false;
  const seenRegs = new Set<string>();
  const records: ParsedTexasRegistryRecord[] = [];

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const regNum = (row[colReg] ?? "").trim();
    const rawName = (row[colName] ?? "").trim();
    if (!regNum || !rawName) continue;
    const regKey = regNum.toLowerCase();
    if (seenRegs.has(regKey)) continue;
    seenRegs.add(regKey);

    const { legalName, inlineDba } = extractInlineDba(rawName);
    const websites = colWebsite >= 0 ? parseUrlList(row[colWebsite] ?? "") : [];
    const privacyUrl =
      colConsumerRights >= 0 ? normalizeHttpsUrl(row[colConsumerRights] ?? "") : undefined;
    const complianceEmail =
      colEmail >= 0 ? filterComplianceEmail(row[colEmail], includeNonRoleEmails) : undefined;
    const submittedOn = colSubmitted >= 0 ? (row[colSubmitted] ?? "").trim().slice(0, 64) : "";

    records.push({
      registrationNumber: regNum.slice(0, 64),
      name: legalName.slice(0, 240),
      dba: inlineDba,
      websites,
      ...(privacyUrl ? { privacyUrl } : {}),
      ...(complianceEmail ? { complianceEmail } : {}),
      disclosures: {
        dataOfKnownChild: colKnownChild >= 0 ? parseFlexibleBool(row[colKnownChild]) : false,
        purchaserCredentialing:
          colCredentialing >= 0 ? parseFlexibleBool(row[colCredentialing]) : false,
        securityBreaches: colBreaches >= 0 ? parseBreachCount(row[colBreaches]) : 0,
        ...(submittedOn ? { submittedOn } : {}),
      },
    });
  }

  if (records.length === 0) {
    throw new Error("Texas SOS CSV parsed zero valid broker registration records.");
  }
  return records;
}

export interface ParsedOregonRegistryRecord {
  licenseNumber: string;
  name: string;
  dba: string[];
  websites: string[];
  registration: OregonRegistration;
}

/**
 * Parses an official Oregon DFR (DCBS) `dfcs_db.txt` tab-delimited ASCII data broker export.
 * Deduplicates repeated `DATA-*` license rows and extracts domain-like ABNs into `websites`.
 */
export function parseOregonDfrTxt(rawText: string): ParsedOregonRegistryRecord[] {
  assertImportPayloadBounds(rawText, "Oregon DFR TSV");
  const lines = rawText.split(/\r?\n/);
  const seenLicenses = new Set<string>();
  const records: ParsedOregonRegistryRecord[] = [];

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const parts = rawLine.split("\t").map((cell) => cell.trim());
    if (parts.length < 4) continue;

    // Official DFR layout: [0]=blank/flag, [1]=DATA-XXXXX, [2]=Firm Name, [3]=ABN, ... [10]=StartDate, [11]=RenewalDate
    const licenseIdx = parts[1]?.toUpperCase().startsWith("DATA-")
      ? 1
      : parts[0]?.toUpperCase().startsWith("DATA-")
        ? 0
        : -1;
    if (licenseIdx < 0) continue;

    const licenseNumber = (parts[licenseIdx] ?? "").toUpperCase();
    if (!/^DATA-\d{3,10}$/.test(licenseNumber)) continue;
    if (seenLicenses.has(licenseNumber)) continue;
    seenLicenses.add(licenseNumber);

    const rawFirmName = (parts[licenseIdx + 1] ?? "").trim();
    if (!rawFirmName) continue;

    const { legalName, inlineDba } = extractInlineDba(rawFirmName);
    const rawAbn = (parts[licenseIdx + 2] ?? "").trim();
    const dbaSet = new Set<string>(inlineDba);
    const websites: string[] = [];

    if (rawAbn && rawAbn.toLowerCase() !== legalName.toLowerCase()) {
      const domainUrl = maybeExtractDomainUrl(rawAbn);
      if (domainUrl) {
        websites.push(domainUrl);
      } else {
        for (const item of parseDbaList(rawAbn)) {
          dbaSet.add(item);
        }
      }
    }

    const startDate = formatYyyymmddDate(parts[licenseIdx + 9]);
    const renewalDate = formatYyyymmddDate(parts[licenseIdx + 10]);

    records.push({
      licenseNumber,
      name: legalName.slice(0, 240),
      dba: Array.from(dbaSet),
      websites,
      registration: {
        licenseNumber,
        ...(startDate ? { startDate } : {}),
        ...(renewalDate ? { renewalDate } : {}),
      },
    });
  }

  if (records.length === 0) {
    throw new Error(
      "Oregon DFR TSV parsed zero valid 'DATA-*' license records. Verify the official dfcs_db.txt export.",
    );
  }
  return records;
}

export interface ParsedVermontRegistryRecord {
  registrationId: string;
  name: string;
  dba: string[];
  websites: string[];
  privacyUrl?: string;
  complianceEmail?: string;
  minors: boolean;
  securityBreaches: number;
}

/**
 * Parses a Vermont Secretary of State Data Broker Registry CSV export
 * (statutory Act 138 of 2026 / 9 V.S.A. § 2446(c) public spreadsheet effective 2027-01-01).
 */
export function parseVermontSosCsv(
  csvText: string,
  options: ParseRegistryOptions = {},
): ParsedVermontRegistryRecord[] {
  assertImportPayloadBounds(csvText, "Vermont SOS CSV");
  const rows = parseRfc4180Csv(csvText);
  if (rows.length < 2) {
    throw new Error("Vermont SOS CSV must contain a header row and at least one broker row.");
  }

  const headers = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const colIndex = (needles: readonly string[]): number =>
    headers.findIndex((h) => needles.some((needle) => h.includes(needle)));

  const colName = colIndex(["data broker name", "broker name", "business name", "full legal name", "name"]);
  if (colName < 0) {
    throw new Error("Vermont SOS CSV is missing a recognizable broker name header column.");
  }
  const colId = colIndex(["registration number", "registration id", "broker id", "license", "id"]);
  const colDba = colIndex(["dba", "doing business as", "trade name"]);
  const colWebsite = colIndex(["website", "primary url", "url"]);
  const colOptOut = colIndex(["opt-out", "opt out", "deletion", "privacy", "consumer rights"]);
  const colEmail = colIndex(["email"]);
  const colMinors = colIndex(["minor", "child"]);
  const colBreaches = colIndex(["breach"]);

  const includeNonRoleEmails = options.includeNonRoleEmails ?? false;
  const seenIds = new Set<string>();
  const records: ParsedVermontRegistryRecord[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const rawName = (row[colName] ?? "").trim();
    if (!rawName) continue;
    const rawId = colId >= 0 ? (row[colId] ?? "").trim() : "";
    const regId = sanitizeBrokerIdSlug(rawId || rawName) || `row-${r}`;
    if (seenIds.has(regId)) continue;
    seenIds.add(regId);

    const { legalName, inlineDba } = extractInlineDba(rawName);
    const dba = Array.from(
      new Set([...inlineDba, ...(colDba >= 0 ? parseDbaList(row[colDba] ?? "") : [])]),
    );
    const websites = colWebsite >= 0 ? parseUrlList(row[colWebsite] ?? "") : [];
    const privacyUrl = colOptOut >= 0 ? normalizeHttpsUrl(row[colOptOut] ?? "") : undefined;
    const complianceEmail =
      colEmail >= 0 ? filterComplianceEmail(row[colEmail], includeNonRoleEmails) : undefined;

    records.push({
      registrationId: rawId ? rawId.slice(0, 64) : regId,
      name: legalName.slice(0, 240),
      dba,
      websites,
      ...(privacyUrl ? { privacyUrl } : {}),
      ...(complianceEmail ? { complianceEmail } : {}),
      minors: colMinors >= 0 ? parseFlexibleBool(row[colMinors]) : false,
      securityBreaches: colBreaches >= 0 ? parseBreachCount(row[colBreaches]) : 0,
    });
  }

  if (records.length === 0) {
    throw new Error("Vermont SOS CSV parsed zero valid broker records.");
  }
  return records;
}

export interface MultiStateFusionInput {
  caSnapshot: TierBCatalogSnapshot;
  txRecords?: readonly ParsedTexasRegistryRecord[];
  orRecords?: readonly ParsedOregonRegistryRecord[];
  vtRecords?: readonly ParsedVermontRegistryRecord[];
  caLastModified?: string;
  txLastModified?: string;
  orLastModified?: string;
  vtLastModified?: string;
  lastModified?: string;
}

function mergeUniqueStrings(existing: readonly string[], additions: readonly string[], maxLen = 200): string[] {
  const seen = new Set(existing.map((s) => s.toLowerCase()));
  const out = [...existing];
  for (const item of additions) {
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > maxLen) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function addRegistryState(
  existing: readonly RegistryJurisdiction[],
  state: RegistryJurisdiction,
): RegistryJurisdiction[] {
  const set = new Set<RegistryJurisdiction>(existing);
  set.add(state);
  return CANONICAL_JURISDICTION_ORDER.filter((s) => set.has(s));
}

function buildUniquenessIndexes(entries: readonly TierBBrokerEntry[]): {
  uniqueByCompactName: Map<string, number>;
  uniqueByHost: Map<string, number>;
} {
  const nameToIndices = new Map<string, Set<number>>();
  const hostToIndices = new Map<string, Set<number>>();

  entries.forEach((entry, idx) => {
    for (const rawName of [entry.name, ...entry.dba]) {
      const compact = compactLegalEntityName(rawName);
      if (compact.length >= 4) {
        let set = nameToIndices.get(compact);
        if (!set) {
          set = new Set<number>();
          nameToIndices.set(compact, set);
        }
        set.add(idx);
      }
    }
    for (const url of [...entry.websites, ...(entry.privacyUrl ? [entry.privacyUrl] : [])]) {
      const host = extractRootHost(url);
      if (host) {
        let set = hostToIndices.get(host);
        if (!set) {
          set = new Set<number>();
          hostToIndices.set(host, set);
        }
        set.add(idx);
      }
    }
  });

  const uniqueByCompactName = new Map<string, number>();
  for (const [key, indices] of nameToIndices.entries()) {
    if (indices.size === 1) {
      const only = indices.values().next().value;
      if (only !== undefined) uniqueByCompactName.set(key, only);
    }
  }

  const uniqueByHost = new Map<string, number>();
  for (const [key, indices] of hostToIndices.entries()) {
    if (indices.size === 1) {
      const only = indices.values().next().value;
      if (only !== undefined) uniqueByHost.set(key, only);
    }
  }

  return { uniqueByCompactName, uniqueByHost };
}

function findUniqueMatchIndex(
  candidateNames: readonly string[],
  candidateUrls: readonly string[],
  indexes: { uniqueByCompactName: Map<string, number>; uniqueByHost: Map<string, number> },
): number | undefined {
  const nameHits = new Set<number>();
  for (const rawName of candidateNames) {
    const compact = compactLegalEntityName(rawName);
    if (compact.length >= 4) {
      const hit = indexes.uniqueByCompactName.get(compact);
      if (hit !== undefined) nameHits.add(hit);
    }
  }
  if (nameHits.size > 1) return undefined;

  const hostHits = new Set<number>();
  for (const url of candidateUrls) {
    const host = extractRootHost(url);
    if (host) {
      const hit = indexes.uniqueByHost.get(host);
      if (hit !== undefined) hostHits.add(hit);
    }
  }
  if (hostHits.size > 1) return undefined;

  const nameIdx = nameHits.size === 1 ? nameHits.values().next().value : undefined;
  const hostIdx = hostHits.size === 1 ? hostHits.values().next().value : undefined;

  // Fail closed when name evidence and domain evidence point to different entities.
  if (nameIdx !== undefined && hostIdx !== undefined && nameIdx !== hostIdx) {
    return undefined;
  }
  return nameIdx ?? hostIdx;
}

/**
 * Clean-room deterministic multi-state registry fusion engine (Spec 013).
 *
 * Preserves all California `cppa-*` IDs unchanged, deduplicates Texas SOS,
 * Oregon DFR, and optional Vermont SOS filings with strict uniqueness guards,
 * computes deterministic priority tiers and verified parent-company cascade
 * counts, and validates the output snapshot against `TierBCatalogSnapshotSchema`.
 */
export function fuseMultiStateRegistries(input: MultiStateFusionInput): TierBCatalogSnapshot {
  const domainMap = buildTierADomainMap();

  // Deep-clone CA entries as the deterministic anchor set (preserving every cppa-* ID!)
  const entries: TierBBrokerEntry[] = input.caSnapshot.entries.map((entry) => ({
    ...entry,
    registries: addRegistryState(entry.registries ?? ["ca"], "ca"),
    registryIds: {
      ...(entry.registryIds ?? {}),
      ...(entry.cppaBrokerId ? { ca: entry.cppaBrokerId } : {}),
    },
    dba: [...entry.dba],
    websites: [...entry.websites],
    disclosures: { ...entry.disclosures },
    regulated: { ...entry.regulated },
    metrics: { ...entry.metrics },
    tierAAdapterIds: [...entry.tierAAdapterIds],
    tags: [...(entry.tags ?? [])],
  }));

  const usedIds = new Set<string>(entries.map((e) => e.id));
  const allocateUniqueId = (prefix: "tx" | "or" | "vt", rawKey: string): string => {
    const baseSlug = sanitizeBrokerIdSlug(rawKey) || "broker";
    let candidate = `${prefix}-${baseSlug}`;
    let counter = 2;
    while (usedIds.has(candidate)) {
      candidate = `${prefix}-${baseSlug}-${counter}`;
      counter += 1;
    }
    usedIds.add(candidate);
    return candidate;
  };

  // 1. Fuse Texas SOS registrations
  const txRecords = input.txRecords ?? [];
  if (txRecords.length > 0) {
    const indexes = buildUniquenessIndexes(entries);
    const sameStateByCompact = new Map<string, number>();
    for (const tx of txRecords) {
      const primaryCompact = compactLegalEntityName(tx.name);
      const matchIdx =
        findUniqueMatchIndex(
          [tx.name, ...tx.dba],
          [...tx.websites, ...(tx.privacyUrl ? [tx.privacyUrl] : [])],
          indexes,
        ) ?? (primaryCompact.length >= 4 ? sameStateByCompact.get(primaryCompact) : undefined);
      if (matchIdx !== undefined) {
        const target = entries[matchIdx];
        if (!target) continue;
        target.registries = addRegistryState(target.registries, "tx");
        target.registryIds = { ...target.registryIds, tx: tx.registrationNumber };
        target.txDisclosures = {
          dataOfKnownChild:
            Boolean(target.txDisclosures?.dataOfKnownChild) || tx.disclosures.dataOfKnownChild,
          purchaserCredentialing:
            Boolean(target.txDisclosures?.purchaserCredentialing) ||
            tx.disclosures.purchaserCredentialing,
          securityBreaches: Math.max(
            target.txDisclosures?.securityBreaches ?? 0,
            tx.disclosures.securityBreaches,
          ),
          ...(tx.disclosures.submittedOn
            ? { submittedOn: tx.disclosures.submittedOn }
            : target.txDisclosures?.submittedOn
              ? { submittedOn: target.txDisclosures.submittedOn }
              : {}),
        };
        target.dba = mergeUniqueStrings(target.dba, tx.dba);
        target.websites = mergeUniqueStrings(target.websites, tx.websites, 512);
        if (!target.privacyUrl && tx.privacyUrl) target.privacyUrl = tx.privacyUrl;
        if (!target.complianceEmail && tx.complianceEmail) {
          target.complianceEmail = tx.complianceEmail;
        }
        if (tx.disclosures.dataOfKnownChild) {
          target.disclosures = { ...target.disclosures, minors: true };
        }
      } else {
        const disclosures: TierBBrokerDisclosures = {
          ...EMPTY_TIER_B_DISCLOSURES,
          minors: tx.disclosures.dataOfKnownChild,
        };
        const contactKind: TierBContactKind = tx.complianceEmail
          ? "role_email"
          : tx.privacyUrl || tx.websites.length > 0
            ? "privacy_portal"
            : "directory_only";
        const newIdx = entries.push({
          id: allocateUniqueId("tx", tx.registrationNumber),
          registries: ["tx"],
          registryIds: { tx: tx.registrationNumber },
          name: tx.name,
          dba: tx.dba,
          websites: tx.websites,
          ...(tx.privacyUrl ? { privacyUrl: tx.privacyUrl } : {}),
          ...(tx.complianceEmail ? { complianceEmail: tx.complianceEmail } : {}),
          contactKind,
          disclosures,
          regulated: { ...EMPTY_TIER_B_REGULATED },
          metrics: {},
          txDisclosures: { ...tx.disclosures },
          tierAAdapterIds: [],
          priorityTier: "standard",
          tags: [],
          skipRecommendation: "none",
        }) - 1;
        if (primaryCompact.length >= 4 && !sameStateByCompact.has(primaryCompact)) {
          sameStateByCompact.set(primaryCompact, newIdx);
        }
      }
    }
  }

  // 2. Fuse Oregon DFR registrations (rebuild uniqueness indexes so OR merges cleanly into TX-new too!)
  const orRecords = input.orRecords ?? [];
  if (orRecords.length > 0) {
    const indexes = buildUniquenessIndexes(entries);
    const sameStateByCompact = new Map<string, number>();
    for (const orRec of orRecords) {
      const primaryCompact = compactLegalEntityName(orRec.name);
      const matchIdx =
        findUniqueMatchIndex([orRec.name, ...orRec.dba], orRec.websites, indexes) ??
        (primaryCompact.length >= 4 ? sameStateByCompact.get(primaryCompact) : undefined);
      if (matchIdx !== undefined) {
        const target = entries[matchIdx];
        if (!target) continue;
        target.registries = addRegistryState(target.registries, "or");
        target.registryIds = { ...target.registryIds, or: orRec.licenseNumber };
        target.orRegistration = { ...orRec.registration };
        target.dba = mergeUniqueStrings(target.dba, orRec.dba);
        target.websites = mergeUniqueStrings(target.websites, orRec.websites, 512);
      } else {
        const contactKind: TierBContactKind =
          orRec.websites.length > 0 ? "privacy_portal" : "directory_only";
        const newIdx = entries.push({
          id: allocateUniqueId("or", orRec.licenseNumber),
          registries: ["or"],
          registryIds: { or: orRec.licenseNumber },
          name: orRec.name,
          dba: orRec.dba,
          websites: orRec.websites,
          contactKind,
          disclosures: { ...EMPTY_TIER_B_DISCLOSURES },
          regulated: { ...EMPTY_TIER_B_REGULATED },
          metrics: {},
          orRegistration: { ...orRec.registration },
          tierAAdapterIds: [],
          priorityTier: "standard",
          tags: [],
          skipRecommendation: "none",
        }) - 1;
        if (primaryCompact.length >= 4 && !sameStateByCompact.has(primaryCompact)) {
          sameStateByCompact.set(primaryCompact, newIdx);
        }
      }
    }
  }

  // 3. Fuse optional Vermont SOS registrations (Act 138 statutory 2027-01-01 hook)
  const vtRecords = input.vtRecords ?? [];
  if (vtRecords.length > 0) {
    const indexes = buildUniquenessIndexes(entries);
    const sameStateByCompact = new Map<string, number>();
    for (const vt of vtRecords) {
      const primaryCompact = compactLegalEntityName(vt.name);
      const matchIdx =
        findUniqueMatchIndex(
          [vt.name, ...vt.dba],
          [...vt.websites, ...(vt.privacyUrl ? [vt.privacyUrl] : [])],
          indexes,
        ) ?? (primaryCompact.length >= 4 ? sameStateByCompact.get(primaryCompact) : undefined);
      if (matchIdx !== undefined) {
        const target = entries[matchIdx];
        if (!target) continue;
        target.registries = addRegistryState(target.registries, "vt");
        target.registryIds = { ...target.registryIds, vt: vt.registrationId };
        target.dba = mergeUniqueStrings(target.dba, vt.dba);
        target.websites = mergeUniqueStrings(target.websites, vt.websites, 512);
        if (!target.privacyUrl && vt.privacyUrl) target.privacyUrl = vt.privacyUrl;
        if (!target.complianceEmail && vt.complianceEmail) {
          target.complianceEmail = vt.complianceEmail;
        }
        if (vt.minors) {
          target.disclosures = { ...target.disclosures, minors: true };
        }
      } else {
        const contactKind: TierBContactKind = vt.complianceEmail
          ? "role_email"
          : vt.privacyUrl || vt.websites.length > 0
            ? "privacy_portal"
            : "directory_only";
        const newIdx = entries.push({
          id: allocateUniqueId("vt", vt.registrationId),
          registries: ["vt"],
          registryIds: { vt: vt.registrationId },
          name: vt.name,
          dba: vt.dba,
          websites: vt.websites,
          ...(vt.privacyUrl ? { privacyUrl: vt.privacyUrl } : {}),
          ...(vt.complianceEmail ? { complianceEmail: vt.complianceEmail } : {}),
          contactKind,
          disclosures: { ...EMPTY_TIER_B_DISCLOSURES, minors: vt.minors },
          regulated: { ...EMPTY_TIER_B_REGULATED },
          metrics: {},
          tierAAdapterIds: [],
          priorityTier: "standard",
          tags: [],
          skipRecommendation: "none",
        }) - 1;
        if (primaryCompact.length >= 4 && !sameStateByCompact.has(primaryCompact)) {
          sameStateByCompact.set(primaryCompact, newIdx);
        }
      }
    }
  }

  // 4. Recompute contactKind, Tier A links, skipRecommendation, cascade family, priorityTier, & tags
  const familyMemberCounts = new Map<string, number>();
  const matchedFamilies: Array<ReturnType<typeof matchCascadeFamily>> = [];

  for (const entry of entries) {
    const contactKind: TierBContactKind = entry.complianceEmail
      ? "role_email"
      : entry.privacyUrl || entry.websites.length > 0
        ? "privacy_portal"
        : "directory_only";
    entry.contactKind = contactKind;

    const tierAAdapterIds = matchTierAAdapters(entry.websites, entry.privacyUrl, domainMap);
    entry.tierAAdapterIds = tierAAdapterIds;

    const { skipRecommendation, skipReason } = classifyTierBSkipRecommendation(
      tierAAdapterIds,
      entry.disclosures,
      entry.regulated,
    );
    entry.skipRecommendation = skipRecommendation;
    if (skipReason) {
      entry.skipReason = skipReason;
    } else {
      delete entry.skipReason;
    }

    const family = matchCascadeFamily({
      name: entry.name,
      dba: entry.dba,
      websites: entry.websites,
      privacyUrl: entry.privacyUrl,
    });
    matchedFamilies.push(family);
    if (family) {
      familyMemberCounts.set(family.id, (familyMemberCounts.get(family.id) ?? 0) + 1);
    }

    const { priorityTier, tags } = classifyPriorityAndTags({
      registries: entry.registries,
      disclosures: entry.disclosures,
      regulated: entry.regulated,
      txDisclosures: entry.txDisclosures,
      tierAAdapterIds,
      contactKind,
      skipRecommendation,
      cascadeFamily: family,
    });
    entry.priorityTier = priorityTier;
    entry.tags = tags;
  }

  entries.forEach((entry, idx) => {
    const family = matchedFamilies[idx];
    if (family) {
      entry.parentFamilyId = family.id;
      entry.parentFamilyName = family.name;
      entry.cascadeSubsidiaryCount = familyMemberCounts.get(family.id) ?? 1;
    } else {
      delete entry.parentFamilyId;
      delete entry.parentFamilyName;
      delete entry.cascadeSubsidiaryCount;
    }
  });

  entries.sort((a, b) => {
    const cmp = a.name.localeCompare(b.name, "en", { sensitivity: "base" });
    return cmp !== 0 ? cmp : a.id.localeCompare(b.id, "en");
  });

  const lastModified = input.lastModified ?? new Date().toISOString().slice(0, 10);
  const sources: RegistrySourceSnapshot[] = [
    {
      state: "ca",
      agency: "California Privacy Protection Agency (CalPrivacy / CPPA)",
      statute: "Cal. Civ. Code § 1798.99.80–82 (California Delete Act)",
      sourceUrl: CPPA_REGISTRY_SOURCE_URL,
      lastModified: input.caLastModified ?? input.caSnapshot.lastModified,
      rawRecordCount: input.caSnapshot.entries.length,
      status: "active",
    },
    {
      state: "tx",
      agency: "Texas Secretary of State",
      statute: "Tex. Bus. & Com. Code Ch. 510 (Data Broker Registry)",
      sourceUrl: TEXAS_SOS_REGISTRY_URL,
      lastModified: input.txLastModified ?? lastModified,
      rawRecordCount: txRecords.length,
      status: "active",
    },
    {
      state: "or",
      agency: "Oregon Division of Financial Regulation (DCBS)",
      statute: "ORS 646A.593 (Oregon Data Broker Registration)",
      sourceUrl: OREGON_DFR_REGISTRY_URL,
      lastModified: input.orLastModified ?? lastModified,
      rawRecordCount: orRecords.length,
      status: "active",
    },
    {
      state: "vt",
      agency: "Vermont Secretary of State",
      statute: "9 V.S.A. § 2446 & Act 138 of 2026 (Public Spreadsheet Effective 2027-01-01)",
      sourceUrl: VERMONT_SOS_REGISTRY_URL,
      lastModified: vtRecords.length > 0 ? (input.vtLastModified ?? lastModified) : "2027-01-01",
      rawRecordCount: vtRecords.length,
      status: vtRecords.length > 0 ? "active" : "upcoming_2027",
    },
  ];

  const registryIdsClean = entries.map((entry) => {
    const cleanIds: RegistryIds = {};
    if (entry.registryIds.ca) cleanIds.ca = entry.registryIds.ca;
    if (entry.registryIds.tx) cleanIds.tx = entry.registryIds.tx;
    if (entry.registryIds.or) cleanIds.or = entry.registryIds.or;
    if (entry.registryIds.vt) cleanIds.vt = entry.registryIds.vt;
    return { ...entry, registryIds: cleanIds };
  });

  return TierBCatalogSnapshotSchema.parse({
    version: 2,
    source: "abrogare-multi-state-registry-catalog",
    sourceUrl: ABROGARE_MASTER_CATALOG_SOURCE_URL,
    sources,
    lastModified,
    recordCount: registryIdsClean.length,
    entries: registryIdsClean,
  });
}
