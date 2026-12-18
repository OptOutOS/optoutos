import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getBrokerAdapter, listBrokerIds } from "./registry.js";
import type { BrokerAdapter } from "./types.js";
import {
  TierBCatalogSnapshotSchema,
  type BrokerPriorityTier,
  type OregonRegistration,
  type RegistryIds,
  type RegistryJurisdiction,
  type RegistrySourceSnapshot,
  type TexasDisclosures,
  type TierBBrokerDisclosures,
  type TierBBrokerEntry,
  type TierBCatalogSnapshot,
  type TierBContactKind,
  type TierBDeletionMetrics,
  type TierBRegulatedFlags,
  type TierBSkipRecommendation,
} from "./catalog-schema.js";
import { classifyPriorityAndTags, matchCascadeFamily } from "./cascade-families.js";
import type {
  BrokerEmailRequest,
  BrokerExclusion,
  CustomBroker,
  Household,
  PersonRecord,
} from "../people/types.js";

export const MAX_CPPA_CSV_BYTES = 5 * 1024 * 1024;
export const CPPA_REGISTRY_SOURCE_URL =
  "https://www.cppa.ca.gov/data_broker_registry/registry.csv";
export const CALIFORNIA_DROP_PORTAL_URL = "https://consumer.drop.privacy.ca.gov/";

const SIMPLE_EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

const STRONG_ROLE_SUBSTRINGS = [
  "privacy",
  "legal",
  "compliance",
  "dpo",
  "dsar",
  "ccpa",
  "cpra",
  "gdpr",
  "optout",
  "dataprotection",
  "dataprivacy",
  "donotsell",
  "deletion",
  "delete",
  "removal",
  "unsubscribe",
  "regulatory",
  "counsel",
  "security",
  "infosec",
  "governance",
  "trust",
  "databroker",
  "datasubject",
  "datarequest",
  "datarights",
  "californiadrop",
] as const;

const EXACT_ROLE_LOCALS = new Set([
  "support",
  "help",
  "helpdesk",
  "info",
  "contact",
  "contactus",
  "customercare",
  "customerservice",
  "consumerservice",
  "consumercare",
  "consumer",
  "care",
  "notices",
  "notice",
  "requests",
  "request",
  "rights",
  "abuse",
  "admin",
  "office",
  "inquiries",
  "inquiry",
  "policy",
  "drop",
  "hello",
  "general",
  "service",
  "services",
  "team",
  "operations",
  "ops",
  "itops",
  "data",
  "privacyoffice",
  "privacyteam",
  "legalteam",
  "legalsupport",
  "legalnotices",
  "legalnotice",
  "legaldept",
  "generalcounsel",
  "corporatesecretary",
  "californiaprivacy",
  "usprivacy",
  "globalprivacy",
  "datateam",
  "groupdpo",
  "infosec",
  "californiadrop",
]);

const COMPOUND_ROLE_PARTS = new Set<string>([
  ...EXACT_ROLE_LOCALS,
  ...STRONG_ROLE_SUBSTRINGS,
  "ca",
  "us",
  "na",
  "eu",
  "uk",
  "global",
  "americas",
  "corp",
  "corporate",
  "group",
  "dept",
  "department",
  "center",
  "centre",
  "portal",
  "web",
  "mail",
  "email",
  "my",
  "your",
  "no",
  "reply",
  "noreply",
  "client",
  "clients",
  "member",
  "members",
  "user",
  "users",
  "broker",
  "brokers",
  "marketing",
  "sales",
  "hr",
  "finance",
  "billing",
  "it",
  "tech",
  "webmaster",
  "postmaster",
  "feedback",
  "ethics",
  "risk",
  "safety",
  "california",
  "usa",
  "intl",
  "international",
  "management",
  "mgmt",
  "protection",
  "subject",
  "access",
  "opt",
  "out",
  "do",
  "not",
  "sell",
]);

function hasControlChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Returns true only for validated corporate/compliance role mailboxes
 * (e.g., privacy@, legal@, compliance@, dpo@, optout@, support@) and rejects
 * individual human-name mailboxes so no personal employee emails are committed
 * to the public repository.
 */
export function isPublicRoleComplianceEmail(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254 || hasControlChar(trimmed)) return false;
  if (!SIMPLE_EMAIL_RE.test(trimmed)) return false;

  const atIdx = trimmed.indexOf("@");
  const local = trimmed.slice(0, atIdx).toLowerCase();
  if (EXACT_ROLE_LOCALS.has(local)) return true;
  if (local.startsWith("ca_drop") || local.startsWith("ca-drop")) return true;

  const tokens = local.split(/[._+-]+/).filter(Boolean);
  if (tokens.length === 0) return false;
  const isStrongRoleToken = (token: string): boolean =>
    STRONG_ROLE_SUBSTRINGS.some((kw) => token.includes(kw));
  if (tokens.some(isStrongRoleToken)) {
    // Reject personal employee mailboxes combining multiple non-role name tokens
    // with a role keyword (e.g., "john.smith.privacy@" or "alice.jones+optout@").
    const unknownTokens = tokens.filter(
      (token) => !isStrongRoleToken(token) && !COMPOUND_ROLE_PARTS.has(token),
    );
    if (unknownTokens.length >= 2) return false;
    return true;
  }
  return tokens.every((token) => COMPOUND_ROLE_PARTS.has(token));
}

export const MAX_CPPA_CSV_ROWS = 5_000;
export const MAX_CPPA_CSV_COLUMNS = 200;
export const MAX_CPPA_CSV_FIELD_CHARS = 32_768;

/**
 * Strict RFC 4180 CSV parser supporting quoted multiline fields, escaped quotes (""),
 * CRLF/LF endings, and optional UTF-8 BOM, with incremental row/column/field bounds.
 */
export function parseRfc4180Csv(input: string): string[][] {
  const text = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let justClosedQuote = false;

  const pushCell = () => {
    if (row.length >= MAX_CPPA_CSV_COLUMNS) {
      throw new Error(
        `Malformed CSV: row ${rows.length + 1} exceeds maximum column count (${MAX_CPPA_CSV_COLUMNS}).`,
      );
    }
    row.push(field);
    field = "";
    justClosedQuote = false;
  };

  const pushRow = () => {
    if (rows.length >= MAX_CPPA_CSV_ROWS) {
      throw new Error(`Malformed CSV: exceeds maximum row count (${MAX_CPPA_CSV_ROWS}).`);
    }
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          if (field.length >= MAX_CPPA_CSV_FIELD_CHARS) {
            throw new Error(
              `Malformed CSV: field exceeds maximum length (${MAX_CPPA_CSV_FIELD_CHARS} chars).`,
            );
          }
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
          justClosedQuote = true;
        }
      } else {
        if (field.length >= MAX_CPPA_CSV_FIELD_CHARS) {
          throw new Error(
            `Malformed CSV: field exceeds maximum length (${MAX_CPPA_CSV_FIELD_CHARS} chars).`,
          );
        }
        field += ch;
      }
      continue;
    }

    if (justClosedQuote) {
      if (ch === ",") {
        pushCell();
        continue;
      }
      if (ch === "\r") {
        if (text[i + 1] === "\n") i += 1;
        pushCell();
        pushRow();
        continue;
      }
      if (ch === "\n") {
        pushCell();
        pushRow();
        continue;
      }
      throw new Error(
        `Malformed CSV: unexpected character after closing quote on row ${rows.length + 1}.`,
      );
    }

    if (ch === '"') {
      if (field.length === 0) {
        inQuotes = true;
      } else {
        throw new Error(
          `Malformed CSV: unexpected quote inside unquoted field on row ${rows.length + 1}.`,
        );
      }
    } else if (ch === ",") {
      pushCell();
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i += 1;
      pushCell();
      pushRow();
    } else if (ch === "\n") {
      pushCell();
      pushRow();
    } else {
      if (field.length >= MAX_CPPA_CSV_FIELD_CHARS) {
        throw new Error(
          `Malformed CSV: field exceeds maximum length (${MAX_CPPA_CSV_FIELD_CHARS} chars).`,
        );
      }
      field += ch;
    }
  }

  if (inQuotes) {
    throw new Error("Malformed CSV: unclosed quoted field.");
  }

  if (field.length > 0 || row.length > 0 || justClosedQuote) {
    pushCell();
    pushRow();
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function trimUrlWrappers(input: string): string {
  const trimmed = input.trim();
  let start = 0;
  let end = trimmed.length;
  while (start < end) {
    const ch = trimmed[start];
    if (ch === '"' || ch === "'" || ch === "<" || ch === "(" || ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      start += 1;
    } else {
      break;
    }
  }
  while (end > start) {
    const ch = trimmed[end - 1];
    if (
      ch === '"' ||
      ch === "'" ||
      ch === ">" ||
      ch === ")" ||
      ch === "." ||
      ch === "," ||
      ch === ";" ||
      ch === " " ||
      ch === "\t" ||
      ch === "\n" ||
      ch === "\r"
    ) {
      end -= 1;
    } else {
      break;
    }
  }
  return trimmed.slice(start, end);
}

export function normalizeHttpsUrl(raw: string): string | undefined {
  const cleaned = trimUrlWrappers(raw);
  if (!cleaned) return undefined;
  if (/^(?:javascript|data|file|ftp|mailto):/i.test(cleaned)) return undefined;

  const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
    if (parsed.username || parsed.password) return undefined;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return undefined;
    parsed.protocol = "https:";
    const out = parsed.toString();
    return out.length <= 512 ? out : undefined;
  } catch {
    return undefined;
  }
}

export function parseUrlList(raw: string): string[] {
  const parts = raw
    .replaceAll("\r", "\n")
    .split(/[;\n,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const part of parts) {
    // Handle space-separated URLs inside a single semicolon chunk
    for (const token of part.split(/\s+/)) {
      const normalized = normalizeHttpsUrl(token);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        urls.push(normalized);
      }
    }
  }
  return urls;
}

export function parseDbaList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .replaceAll("\r", "\n")
        .split(/[;\n]+/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && item.length <= 200 && !/^(?:n\/a|none|-)$/i.test(item)),
    ),
  );
}

function parseYesNo(raw: string | undefined, rowNumber?: number, columnName?: string): boolean {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v || v === "no" || v === "false" || v === "n" || v === "n/a" || v === "na" || v === "-") {
    return false;
  }
  if (v === "yes" || v === "true" || v === "y") {
    return true;
  }
  throw new Error(
    `Invalid boolean disclosure value "${(raw ?? "").trim().slice(0, 40)}"${rowNumber ? ` at CSV row ${rowNumber}` : ""}${columnName ? ` (${columnName})` : ""}.`,
  );
}

function parseNonNegativeInt(raw: string | undefined): number | undefined {
  const cleaned = (raw ?? "").trim().replace(/,/g, "");
  if (!cleaned || /^(?:n\/a|na|none|-)$/i.test(cleaned)) return undefined;
  if (!/^\d+$/.test(cleaned)) return undefined;
  const n = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

function parseNonNegativeFloat(raw: string | undefined): number | undefined {
  const cleaned = (raw ?? "").trim().replace(/,/g, "");
  if (!cleaned || /^(?:n\/a|na|none|-)$/i.test(cleaned)) return undefined;
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return undefined;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

export function extractRootHost(url: string): string | undefined {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

export function buildTierADomainMap(): Map<string, string> {
  const domainToAdapterId = new Map<string, string>();
  for (const id of listBrokerIds()) {
    const adapter = getBrokerAdapter(id);
    if (!adapter) continue;
    for (const rawUrl of [adapter.searchUrl, adapter.optOutUrl]) {
      const host = rawUrl ? extractRootHost(rawUrl) : undefined;
      if (host) domainToAdapterId.set(host, id);
    }
  }
  return domainToAdapterId;
}

export function matchTierAAdapters(
  websites: readonly string[],
  privacyUrl: string | undefined,
  domainMap: Map<string, string>,
): string[] {
  const matched = new Set<string>();
  const allUrls = privacyUrl ? [...websites, privacyUrl] : [...websites];
  for (const url of allUrls) {
    const host = extractRootHost(url);
    if (!host) continue;
    for (const [tierAHost, adapterId] of domainMap.entries()) {
      if (host === tierAHost || host.endsWith(`.${tierAHost}`)) {
        matched.add(adapterId);
      }
    }
  }
  return Array.from(matched).sort();
}

export function classifyTierBSkipRecommendation(
  tierAAdapterIds: readonly string[],
  disclosures: TierBBrokerDisclosures,
  regulated: TierBRegulatedFlags,
): { skipRecommendation: TierBSkipRecommendation; skipReason?: string } {
  if (tierAAdapterIds.length > 0) {
    return {
      skipRecommendation: "tier_a_covered",
      skipReason: `Covered by live-search Tier A adapter(s): ${tierAAdapterIds.join(", ")}. Prefer the match-gated Tier A workflow.`,
    };
  }
  if (disclosures.biometrics || disclosures.govIds || disclosures.accountLogins) {
    const reasons: string[] = [];
    if (disclosures.biometrics) reasons.push("biometrics");
    if (disclosures.govIds) reasons.push("government IDs");
    if (disclosures.accountLogins) reasons.push("account logins");
    return {
      skipRecommendation: "asks_too_much",
      skipReason: `Discloses collecting ${reasons.join(", ")}; verification may demand sensitive documents.`,
    };
  }
  if (regulated.fcra || regulated.glba || regulated.hipaa || regulated.cmia || regulated.iippa) {
    const regimes: string[] = [];
    if (regulated.fcra) regimes.push("FCRA");
    if (regulated.glba) regimes.push("GLBA");
    if (regulated.hipaa) regimes.push("HIPAA");
    if (regulated.cmia) regimes.push("CMIA");
    if (regulated.iippa) regimes.push("IIPPA");
    return {
      skipRecommendation: "regulated_exempt",
      skipReason: `Regulated under ${regimes.join("/")}; general state deletion rights may be partially or wholly exempt.`,
    };
  }
  return { skipRecommendation: "none" };
}

export interface ParseCppaRegistryCsvOptions {
  /** ISO date YYYY-MM-DD for the source file's Last-Modified date. */
  lastModified?: string;
  /**
   * When false (default — required for committed repo snapshots), individual
   * non-role emails are omitted and contactKind becomes "privacy_portal".
   * When true (local encrypted household import only), any RFC-valid email is kept.
   */
  includeNonRoleEmails?: boolean;
  /** Optional source URL override. */
  sourceUrl?: string;
}

function findColumnIndex(headers: readonly string[], matcher: RegExp, label: string): number {
  const idx = headers.findIndex((h) => matcher.test(h.trim()));
  if (idx < 0) {
    throw new Error(`Invalid CalPrivacy registry CSV: missing required column "${label}".`);
  }
  return idx;
}

function findOptionalColumnIndex(headers: readonly string[], matcher: RegExp): number {
  return headers.findIndex((h) => matcher.test(h.trim()));
}

/**
 * Deterministically parses an official CalPrivacy / CPPA `registry.csv` file
 * into a schema-validated `TierBCatalogSnapshot`.
 */
export function parseCppaRegistryCsv(
  csvText: string,
  options: ParseCppaRegistryCsvOptions = {},
): TierBCatalogSnapshot {
  if (typeof csvText !== "string" || csvText.trim().length === 0) {
    throw new Error("CalPrivacy registry CSV input must be a non-empty string.");
  }
  if (Buffer.byteLength(csvText, "utf8") > MAX_CPPA_CSV_BYTES) {
    throw new Error(
      `CalPrivacy registry CSV exceeds maximum allowed size (${MAX_CPPA_CSV_BYTES} bytes).`,
    );
  }

  const rows = parseRfc4180Csv(csvText);
  if (rows.length < 2) {
    throw new Error("CalPrivacy registry CSV must contain a header row and at least one broker row.");
  }

  const headers = rows[0]!;
  const seenHeaders = new Set<string>();
  for (const rawHeader of headers) {
    const normalized = rawHeader.trim().toLowerCase();
    if (!normalized) continue;
    if (seenHeaders.has(normalized)) {
      throw new Error(`Invalid CalPrivacy registry CSV: duplicate header column "${rawHeader.trim()}".`);
    }
    seenHeaders.add(normalized);
  }
  const colId = findColumnIndex(headers, /^broker\s*id$/i, "Broker ID");
  const colName = findColumnIndex(headers, /^data broker name/i, "Data broker name");
  const colDba = findOptionalColumnIndex(headers, /doing business as/i);
  const colWebsite = findColumnIndex(headers, /^data broker primary website/i, "Primary website");
  const colEmail = findColumnIndex(
    headers,
    /^data broker primary contact email/i,
    "Primary contact email",
  );
  const colPrivacyUrl = findOptionalColumnIndex(headers, /exercise their ca consumer privacy rights/i);

  const colMinors = findOptionalColumnIndex(headers, /personal information of minors/i);
  const colLogins = findOptionalColumnIndex(headers, /account logins or numbers/i);
  const colGovIds = findOptionalColumnIndex(headers, /government.*identification numbers/i);
  const colCitizenship = findOptionalColumnIndex(headers, /citizenship data/i);
  const colUnion = findOptionalColumnIndex(headers, /union membership/i);
  const colSexualOrientation = findOptionalColumnIndex(headers, /sexual orientation/i);
  const colGenderIdentity = findOptionalColumnIndex(headers, /gender identity/i);
  const colBiometrics = findOptionalColumnIndex(headers, /biometric data/i);
  const colGeo = findOptionalColumnIndex(headers, /precise geolocation/i);
  const colReproHealth = findOptionalColumnIndex(headers, /reproductive health care/i);
  const colForeign = findOptionalColumnIndex(headers, /foreign actor/i);
  const colFederal = findOptionalColumnIndex(headers, /federal government/i);
  const colState = findOptionalColumnIndex(headers, /other state governments/i);
  const colLawEnforcement = findOptionalColumnIndex(headers, /law enforcement/i);
  const colGenAi = findOptionalColumnIndex(headers, /genai system or model/i);

  const colFcra = findOptionalColumnIndex(headers, /regulated by the federal fair credit reporting/i);
  const colGlba = findOptionalColumnIndex(headers, /regulated by the gramm/i);
  const colIippa = findOptionalColumnIndex(headers, /regulated by the california insurance/i);
  const colCmia = findOptionalColumnIndex(headers, /regulated by the california confidentiality/i);
  const colHipaa = findOptionalColumnIndex(headers, /regulated by the hipaa/i);

  const colDelReceived = findOptionalColumnIndex(
    headers,
    /^requests to delete - total requests received$/i,
  );
  const colDelWhole = findOptionalColumnIndex(
    headers,
    /^requests to delete - total requests received - complied in whole$/i,
  );
  const colDelPart = findOptionalColumnIndex(
    headers,
    /^requests to delete - total requests received - complied in part$/i,
  );
  const colDelDenied = findOptionalColumnIndex(
    headers,
    /^requests to delete - total requests received - denied$/i,
  );
  const colDelMean = findOptionalColumnIndex(headers, /^requests to delete - .*mean$/i);
  const colDelMedian = findOptionalColumnIndex(headers, /^requests to delete - .*median$/i);

  const domainMap = buildTierADomainMap();
  const seenIds = new Set<string>();
  const entries: TierBBrokerEntry[] = [];
  const includeNonRoleEmails = options.includeNonRoleEmails === true;

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r]!;
    if (row.length !== headers.length) {
      throw new Error(
        `Invalid CalPrivacy registry CSV row ${r + 1}: expected ${headers.length} columns, received ${row.length}.`,
      );
    }
    const rawId = (row[colId] ?? "").trim();
    const rawName = (row[colName] ?? "").trim();
    if (!rawId || !rawName) {
      throw new Error(`Invalid CalPrivacy registry CSV row ${r + 1}: missing Broker ID or name.`);
    }

    const safeSlug = rawId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (!safeSlug) {
      throw new Error(`Invalid CalPrivacy registry CSV row ${r + 1}: non-alphanumeric Broker ID.`);
    }
    const id = `cppa-${safeSlug}`;
    if (seenIds.has(id)) {
      throw new Error(`Duplicate Broker ID "${rawId}" at CSV row ${r + 1}.`);
    }
    seenIds.add(id);

    const websites = parseUrlList(row[colWebsite] ?? "");
    const privacyUrls = colPrivacyUrl >= 0 ? parseUrlList(row[colPrivacyUrl] ?? "") : [];
    const privacyUrl = privacyUrls[0] ?? websites[0];
    const dba = colDba >= 0 ? parseDbaList(row[colDba] ?? "") : [];

    const rawEmail = (row[colEmail] ?? "").trim().toLowerCase();
    const isValidEmail =
      rawEmail.length > 0 &&
      rawEmail.length <= 254 &&
      !hasControlChar(rawEmail) &&
      SIMPLE_EMAIL_RE.test(rawEmail);
    const keepEmail =
      isValidEmail && (includeNonRoleEmails || isPublicRoleComplianceEmail(rawEmail));

    const disclosures: TierBBrokerDisclosures = {
      minors: colMinors >= 0 ? parseYesNo(row[colMinors]) : false,
      accountLogins: colLogins >= 0 ? parseYesNo(row[colLogins]) : false,
      govIds: colGovIds >= 0 ? parseYesNo(row[colGovIds]) : false,
      citizenship: colCitizenship >= 0 ? parseYesNo(row[colCitizenship]) : false,
      union: colUnion >= 0 ? parseYesNo(row[colUnion]) : false,
      sexualOrientation: colSexualOrientation >= 0 ? parseYesNo(row[colSexualOrientation]) : false,
      genderIdentity: colGenderIdentity >= 0 ? parseYesNo(row[colGenderIdentity]) : false,
      biometrics: colBiometrics >= 0 ? parseYesNo(row[colBiometrics]) : false,
      preciseGeolocation: colGeo >= 0 ? parseYesNo(row[colGeo]) : false,
      reproductiveHealth: colReproHealth >= 0 ? parseYesNo(row[colReproHealth]) : false,
      sharedForeignActor: colForeign >= 0 ? parseYesNo(row[colForeign]) : false,
      sharedFederalGov: colFederal >= 0 ? parseYesNo(row[colFederal]) : false,
      sharedStateGov: colState >= 0 ? parseYesNo(row[colState]) : false,
      sharedLawEnforcementNoSubpoena:
        colLawEnforcement >= 0 ? parseYesNo(row[colLawEnforcement]) : false,
      sharedGenAiDeveloper: colGenAi >= 0 ? parseYesNo(row[colGenAi]) : false,
    };

    const regulated: TierBRegulatedFlags = {
      fcra: colFcra >= 0 ? parseYesNo(row[colFcra]) : false,
      glba: colGlba >= 0 ? parseYesNo(row[colGlba]) : false,
      iippa: colIippa >= 0 ? parseYesNo(row[colIippa]) : false,
      cmia: colCmia >= 0 ? parseYesNo(row[colCmia]) : false,
      hipaa: colHipaa >= 0 ? parseYesNo(row[colHipaa]) : false,
    };

    const metrics: TierBDeletionMetrics = {};
    const received = colDelReceived >= 0 ? parseNonNegativeInt(row[colDelReceived]) : undefined;
    const compliedWhole = colDelWhole >= 0 ? parseNonNegativeInt(row[colDelWhole]) : undefined;
    const compliedPart = colDelPart >= 0 ? parseNonNegativeInt(row[colDelPart]) : undefined;
    const denied = colDelDenied >= 0 ? parseNonNegativeInt(row[colDelDenied]) : undefined;
    const meanDays = colDelMean >= 0 ? parseNonNegativeFloat(row[colDelMean]) : undefined;
    const medianDays = colDelMedian >= 0 ? parseNonNegativeFloat(row[colDelMedian]) : undefined;
    if (received !== undefined) metrics.received = received;
    if (compliedWhole !== undefined) metrics.compliedWhole = compliedWhole;
    if (compliedPart !== undefined) metrics.compliedPart = compliedPart;
    if (denied !== undefined) metrics.denied = denied;
    if (meanDays !== undefined) metrics.meanDays = meanDays;
    if (medianDays !== undefined) metrics.medianDays = medianDays;

    const tierAAdapterIds = matchTierAAdapters(websites, privacyUrl, domainMap);
    const { skipRecommendation, skipReason } = classifyTierBSkipRecommendation(
      tierAAdapterIds,
      disclosures,
      regulated,
    );
    const contactKind: TierBContactKind = keepEmail ? "role_email" : "privacy_portal";
    const cascadeFamily = matchCascadeFamily({
      name: rawName,
      dba,
      websites,
      privacyUrl,
    });
    const { priorityTier, tags } = classifyPriorityAndTags({
      registries: ["ca"],
      disclosures,
      regulated,
      tierAAdapterIds,
      contactKind,
      skipRecommendation,
      cascadeFamily,
    });

    entries.push({
      id,
      cppaBrokerId: rawId,
      registries: ["ca"],
      registryIds: { ca: rawId },
      name: rawName.slice(0, 240),
      dba,
      websites,
      ...(privacyUrl ? { privacyUrl } : {}),
      ...(keepEmail ? { complianceEmail: rawEmail } : {}),
      contactKind,
      disclosures,
      regulated,
      metrics,
      tierAAdapterIds,
      priorityTier,
      ...(cascadeFamily
        ? { parentFamilyId: cascadeFamily.id, parentFamilyName: cascadeFamily.name }
        : {}),
      tags,
      skipRecommendation,
      ...(skipReason ? { skipReason } : {}),
    });
  }

  entries.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));

  const lastModified = options.lastModified ?? new Date().toISOString().slice(0, 10);
  return TierBCatalogSnapshotSchema.parse({
    version: 1,
    source: "cppa-california-data-broker-registry",
    sourceUrl: options.sourceUrl ?? CPPA_REGISTRY_SOURCE_URL,
    lastModified,
    recordCount: entries.length,
    entries,
  });
}

let cachedBundledCatalog: TierBCatalogSnapshot | null = null;

/** Path to the bundled multi-state Master Broker Catalog JSON snapshot. */
export function bundledTierBCatalogPath(): string {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  return resolve(currentDir, "../../data/master-broker-catalog.json");
}

/** Loads and validates the bundled Tier B catalog snapshot (memoized). */
export function loadBundledTierBCatalog(): TierBCatalogSnapshot {
  if (cachedBundledCatalog) return cachedBundledCatalog;
  const raw = readFileSync(bundledTierBCatalogPath(), "utf8");
  const parsed = TierBCatalogSnapshotSchema.parse(JSON.parse(raw));
  cachedBundledCatalog = parsed;
  return parsed;
}

/** Clears the in-memory memoized Tier B catalog cache (primarily for tests). */
export function clearBundledTierBCatalogCache(): void {
  cachedBundledCatalog = null;
}

/** Returns the active Tier B snapshot (household local CSV override if present, else bundled). */
export function resolveActiveTierBCatalog(household?: Household | null): TierBCatalogSnapshot {
  return household?.tierBCatalogOverride ?? loadBundledTierBCatalog();
}

/** Looks up a single Tier B entry by broker ID (`cppa-*`). */
export function getTierBBrokerById(
  brokerId: string,
  household?: Household | null,
): TierBBrokerEntry | undefined {
  return resolveActiveTierBCatalog(household).entries.find((e) => e.id === brokerId);
}

/**
 * Unified email target resolution across Tier A adapters, Tier B catalog
 * entries, and encrypted household Custom Brokers.
 */
export interface ResolvedBrokerTarget {
  brokerId: string;
  brokerName: string;
  legalEntityName?: string;
  tier: "tier_a" | "tier_b" | "custom";
  complianceEmail?: string;
  privacyUrl?: string;
  allowedProfileHosts: string[];
  adapter?: BrokerAdapter;
  tierBEntry?: TierBBrokerEntry;
  customBroker?: CustomBroker;
}

export function resolveBrokerTarget(
  brokerId: string,
  household?: Household | null,
  adapterLookup: (id: string) => BrokerAdapter | undefined = getBrokerAdapter,
): ResolvedBrokerTarget | undefined {
  const adapter = adapterLookup(brokerId);
  if (adapter) {
    const allowedProfileHosts = Array.from(
      new Set(
        [adapter.optOutUrl, adapter.searchUrl]
          .map((u) => (u ? extractRootHost(u) : undefined))
          .filter((h): h is string => Boolean(h)),
      ),
    );
    const linkedTierB = resolveActiveTierBCatalog(household).entries.find((entry) =>
      entry.tierAAdapterIds.includes(adapter.brokerId),
    );
    return {
      brokerId: adapter.brokerId,
      brokerName: adapter.brokerName,
      legalEntityName: adapter.legalEntityName,
      tier: "tier_a",
      complianceEmail: adapter.complianceEmail,
      privacyUrl: adapter.optOutUrl,
      allowedProfileHosts,
      adapter,
      ...(linkedTierB ? { tierBEntry: linkedTierB } : {}),
    };
  }

  const tierB = getTierBBrokerById(brokerId, household);
  if (tierB) {
    const allowedProfileHosts = Array.from(
      new Set(
        [tierB.privacyUrl, ...tierB.websites]
          .map((u) => (u ? extractRootHost(u) : undefined))
          .filter((h): h is string => Boolean(h)),
      ),
    );
    return {
      brokerId: tierB.id,
      brokerName: tierB.dba[0] ?? tierB.name,
      legalEntityName: tierB.name,
      tier: "tier_b",
      complianceEmail: tierB.complianceEmail,
      privacyUrl: tierB.privacyUrl ?? tierB.websites[0],
      allowedProfileHosts,
      tierBEntry: tierB,
    };
  }

  const custom = household?.customBrokers?.find((b) => b.id === brokerId);
  if (custom) {
    const allowedProfileHosts = Array.from(
      new Set(
        [custom.privacyUrl, custom.website]
          .map((u) => (u ? extractRootHost(u) : undefined))
          .filter((h): h is string => Boolean(h)),
      ),
    );
    return {
      brokerId: custom.id,
      brokerName: custom.name,
      legalEntityName: custom.legalEntityName ?? custom.name,
      tier: "custom",
      complianceEmail: custom.complianceEmail,
      privacyUrl: custom.privacyUrl ?? custom.website,
      allowedProfileHosts,
      customBroker: custom,
    };
  }

  return undefined;
}

/**
 * Returns any registered Tier A live-search adapter IDs that cover the same
 * broker or compliance mailbox as `target`. Used to prevent Tier B or custom
 * non-public email routes from bypassing Tier A's >= 60% match-confidence gate.
 */
export function findTierACoveredAdapterIds(
  target: ResolvedBrokerTarget,
  resolveAdapter: (id: string) => BrokerAdapter | undefined = getBrokerAdapter,
): string[] {
  if (target.tier === "tier_a") return [target.brokerId];
  const covered = new Set<string>();
  for (const id of target.tierBEntry?.tierAAdapterIds ?? []) {
    if (resolveAdapter(id)) covered.add(id);
  }
  const targetEmail = target.complianceEmail?.trim().toLowerCase();
  if (targetEmail) {
    for (const id of listBrokerIds()) {
      const adapter = resolveAdapter(id);
      if (adapter?.complianceEmail?.trim().toLowerCase() === targetEmail) {
        covered.add(id);
      }
    }
  }
  return Array.from(covered).sort();
}

export function hasAnyRegulatedFlag(regulated: TierBRegulatedFlags | undefined): boolean {
  if (!regulated) return false;
  return Boolean(
    regulated.fcra || regulated.glba || regulated.hipaa || regulated.cmia || regulated.iippa,
  );
}

export function asksTooMuchFromDisclosures(
  disclosures: TierBBrokerDisclosures | undefined,
): boolean {
  if (!disclosures) return false;
  return Boolean(disclosures.biometrics || disclosures.govIds || disclosures.accountLogins);
}

export type CatalogTierFilter = "all" | "tier_a" | "tier_b" | "custom";
export type CatalogRegistryFilter = "all" | RegistryJurisdiction | "multi";
export type CatalogPriorityFilter = "all" | BrokerPriorityTier;

export interface CatalogQueryOptions {
  query?: string;
  tier?: CatalogTierFilter;
  registry?: CatalogRegistryFilter;
  priority?: CatalogPriorityFilter;
  familyId?: string;
  emailableOnly?: boolean;
  filterGenAi?: boolean;
  filterGeolocation?: boolean;
  filterLawEnforcement?: boolean;
  filterBiometrics?: boolean;
  filterExempt?: boolean;
  filterAsksTooMuch?: boolean;
  filterBreached?: boolean;
  filterChildData?: boolean;
  filterCascade?: boolean;
  excludedOnly?: boolean;
  hideExcluded?: boolean;
  hideSkipped?: boolean;
  personId?: string;
  limit?: number;
  offset?: number;
}

export interface UnifiedCatalogItem {
  brokerId: string;
  tier: "tier_a" | "tier_b" | "custom";
  name: string;
  legalEntityName?: string;
  dba: string[];
  websites: string[];
  privacyUrl?: string;
  complianceEmail?: string;
  contactKind: "live_adapter" | "role_email" | "privacy_portal" | "directory_only" | "custom";
  searchCapability?: string;
  optOutCapability?: string;
  cppaBrokerId?: string;
  registries?: RegistryJurisdiction[];
  registryIds?: RegistryIds;
  tierAAdapterIds: string[];
  disclosures?: TierBBrokerDisclosures;
  regulated?: TierBRegulatedFlags;
  metrics?: TierBDeletionMetrics;
  txDisclosures?: TexasDisclosures;
  orRegistration?: OregonRegistration;
  priorityTier?: BrokerPriorityTier;
  parentFamilyId?: string;
  parentFamilyName?: string;
  cascadeSubsidiaryCount?: number;
  tags?: string[];
  skipRecommendation: TierBSkipRecommendation;
  skipReason?: string;
  notes?: string;
  excluded: boolean;
  exclusion?: BrokerExclusion;
  emailRequest?: BrokerEmailRequest;
  lastRunAt?: string;
  lastStatus?: string;
}

export interface CatalogFacetCounts {
  totalAll: number;
  tierA: number;
  tierB: number;
  custom: number;
  emailable: number;
  excluded: number;
  skipRecommended: number;
  genAi: number;
  geolocation: number;
  lawEnforcement: number;
  biometrics: number;
  regulatedExempt: number;
  ca: number;
  tx: number;
  or: number;
  vt: number;
  multiState: number;
  critical: number;
  high: number;
  standard: number;
  low: number;
  breached: number;
  childData: number;
  cascadeHubs: number;
}

export interface CatalogQueryResult {
  catalogMeta: {
    source: string;
    sourceUrl: string;
    sources: RegistrySourceSnapshot[];
    lastModified: string;
    isLocalOverride: boolean;
    californiaDropUrl: string;
  };
  facets: CatalogFacetCounts;
  totalMatched: number;
  limit: number;
  offset: number;
  items: UnifiedCatalogItem[];
}

export function queryBrokerCatalog(
  household: Household | null | undefined,
  options: CatalogQueryOptions = {},
  adapterLookup: (id: string) => BrokerAdapter | undefined = getBrokerAdapter,
): CatalogQueryResult {
  const tierBSnapshot = resolveActiveTierBCatalog(household);
  const exclusionsById = new Map<string, BrokerExclusion>(
    (household?.excludedBrokers ?? []).map((ex) => [ex.brokerId, ex]),
  );
  const person: PersonRecord | undefined = options.personId
    ? household?.people.find((p) => p.id === options.personId)
    : undefined;

  const allItems: UnifiedCatalogItem[] = [];

  // 1. Tier A live-search adapters
  for (const id of listBrokerIds()) {
    const adapter = adapterLookup(id);
    if (!adapter) continue;
    const history = person?.brokerRunHistory[id];
    const exclusion = exclusionsById.get(id);
    const websites = adapter.searchUrl ? [adapter.searchUrl] : [];
    const cascadeFamily = matchCascadeFamily({
      name: adapter.brokerName,
      dba: adapter.legalEntityName ? [adapter.legalEntityName] : [],
      websites,
      privacyUrl: adapter.optOutUrl,
    });
    allItems.push({
      brokerId: id,
      tier: "tier_a",
      name: adapter.brokerName,
      legalEntityName: adapter.legalEntityName,
      dba: [],
      websites,
      privacyUrl: adapter.optOutUrl,
      complianceEmail: adapter.complianceEmail,
      contactKind: "live_adapter",
      searchCapability: adapter.searchCapability,
      optOutCapability: adapter.optOutCapability,
      tierAAdapterIds: [id],
      priorityTier: "critical",
      ...(cascadeFamily
        ? { parentFamilyId: cascadeFamily.id, parentFamilyName: cascadeFamily.name }
        : {}),
      tags: cascadeFamily ? ["people_search", "cascade_hub"] : ["people_search"],
      skipRecommendation: "none",
      excluded: Boolean(exclusion),
      ...(exclusion ? { exclusion } : {}),
      ...(history?.emailRequest ? { emailRequest: history.emailRequest } : {}),
      ...(history?.lastRunAt ? { lastRunAt: history.lastRunAt } : {}),
      ...(history?.lastStatus ? { lastStatus: history.lastStatus } : {}),
    });
  }

  // 2. Household custom brokers
  for (const custom of household?.customBrokers ?? []) {
    const history = person?.brokerRunHistory[custom.id];
    const exclusion = exclusionsById.get(custom.id);
    allItems.push({
      brokerId: custom.id,
      tier: "custom",
      name: custom.name,
      legalEntityName: custom.legalEntityName,
      dba: [],
      websites: custom.website ? [custom.website] : [],
      privacyUrl: custom.privacyUrl ?? custom.website,
      complianceEmail: custom.complianceEmail,
      contactKind: "custom",
      tierAAdapterIds: [],
      priorityTier: "standard",
      tags: [],
      skipRecommendation: "none",
      ...(custom.notes ? { notes: custom.notes } : {}),
      excluded: Boolean(exclusion),
      ...(exclusion ? { exclusion } : {}),
      ...(history?.emailRequest ? { emailRequest: history.emailRequest } : {}),
      ...(history?.lastRunAt ? { lastRunAt: history.lastRunAt } : {}),
      ...(history?.lastStatus ? { lastStatus: history.lastStatus } : {}),
    });
  }

  // 3. Tier B official registry entries
  for (const entry of tierBSnapshot.entries) {
    const history = person?.brokerRunHistory[entry.id];
    const exclusion = exclusionsById.get(entry.id);
    allItems.push({
      brokerId: entry.id,
      tier: "tier_b",
      name: entry.name,
      legalEntityName: entry.name,
      dba: entry.dba,
      websites: entry.websites,
      privacyUrl: entry.privacyUrl,
      complianceEmail: entry.complianceEmail,
      contactKind: entry.contactKind,
      cppaBrokerId: entry.cppaBrokerId,
      registries: entry.registries,
      registryIds: entry.registryIds,
      tierAAdapterIds: entry.tierAAdapterIds,
      disclosures: entry.disclosures,
      regulated: entry.regulated,
      metrics: entry.metrics,
      ...(entry.txDisclosures ? { txDisclosures: entry.txDisclosures } : {}),
      ...(entry.orRegistration ? { orRegistration: entry.orRegistration } : {}),
      priorityTier: entry.priorityTier,
      ...(entry.parentFamilyId ? { parentFamilyId: entry.parentFamilyId } : {}),
      ...(entry.parentFamilyName ? { parentFamilyName: entry.parentFamilyName } : {}),
      ...(entry.cascadeSubsidiaryCount !== undefined
        ? { cascadeSubsidiaryCount: entry.cascadeSubsidiaryCount }
        : {}),
      tags: entry.tags,
      skipRecommendation: entry.skipRecommendation,
      skipReason: entry.skipReason,
      excluded: Boolean(exclusion),
      ...(exclusion ? { exclusion } : {}),
      ...(history?.emailRequest ? { emailRequest: history.emailRequest } : {}),
      ...(history?.lastRunAt ? { lastRunAt: history.lastRunAt } : {}),
      ...(history?.lastStatus ? { lastStatus: history.lastStatus } : {}),
    });
  }

  const facets: CatalogFacetCounts = {
    totalAll: allItems.length,
    tierA: allItems.filter((i) => i.tier === "tier_a").length,
    tierB: allItems.filter((i) => i.tier === "tier_b").length,
    custom: allItems.filter((i) => i.tier === "custom").length,
    emailable: allItems.filter((i) => Boolean(i.complianceEmail)).length,
    excluded: allItems.filter((i) => i.excluded).length,
    skipRecommended: allItems.filter((i) => i.skipRecommendation !== "none").length,
    genAi: allItems.filter((i) => i.disclosures?.sharedGenAiDeveloper).length,
    geolocation: allItems.filter((i) => i.disclosures?.preciseGeolocation).length,
    lawEnforcement: allItems.filter((i) => i.disclosures?.sharedLawEnforcementNoSubpoena).length,
    biometrics: allItems.filter((i) => i.disclosures?.biometrics).length,
    regulatedExempt: allItems.filter((i) => hasAnyRegulatedFlag(i.regulated)).length,
    ca: allItems.filter((i) => i.registries?.includes("ca")).length,
    tx: allItems.filter((i) => i.registries?.includes("tx")).length,
    or: allItems.filter((i) => i.registries?.includes("or")).length,
    vt: allItems.filter((i) => i.registries?.includes("vt")).length,
    multiState: allItems.filter((i) => (i.registries?.length ?? 0) >= 2).length,
    critical: allItems.filter((i) => i.priorityTier === "critical").length,
    high: allItems.filter((i) => i.priorityTier === "high").length,
    standard: allItems.filter((i) => i.priorityTier === "standard").length,
    low: allItems.filter((i) => i.priorityTier === "low").length,
    breached: allItems.filter((i) => (i.txDisclosures?.securityBreaches ?? 0) > 0).length,
    childData: allItems.filter((i) =>
      Boolean(i.disclosures?.minors || i.txDisclosures?.dataOfKnownChild),
    ).length,
    cascadeHubs: allItems.filter((i) => Boolean(i.parentFamilyId)).length,
  };

  const q = options.query?.trim().toLowerCase() ?? "";
  const tier = options.tier ?? "all";
  const registry = options.registry ?? "all";
  const priority = options.priority ?? "all";
  const familyFilter = options.familyId?.trim().toLowerCase() ?? "";

  const filtered = allItems.filter((item) => {
    if (tier !== "all" && item.tier !== tier) return false;
    if (registry === "multi") {
      if ((item.registries?.length ?? 0) < 2) return false;
    } else if (registry !== "all") {
      if (!item.registries?.includes(registry)) return false;
    }
    if (priority !== "all" && item.priorityTier !== priority) return false;
    if (familyFilter && item.parentFamilyId?.toLowerCase() !== familyFilter) return false;
    if (options.emailableOnly && !item.complianceEmail) return false;
    if (options.excludedOnly && !item.excluded) return false;
    if (options.hideExcluded && item.excluded) return false;
    if (options.hideSkipped && item.skipRecommendation !== "none") return false;
    if (options.filterGenAi && !item.disclosures?.sharedGenAiDeveloper) return false;
    if (options.filterGeolocation && !item.disclosures?.preciseGeolocation) return false;
    if (options.filterLawEnforcement && !item.disclosures?.sharedLawEnforcementNoSubpoena) {
      return false;
    }
    if (options.filterBiometrics && !item.disclosures?.biometrics) return false;
    if (options.filterExempt && !hasAnyRegulatedFlag(item.regulated)) return false;
    if (options.filterAsksTooMuch && !asksTooMuchFromDisclosures(item.disclosures)) return false;
    if (options.filterBreached && (item.txDisclosures?.securityBreaches ?? 0) <= 0) return false;
    if (
      options.filterChildData &&
      !item.disclosures?.minors &&
      !item.txDisclosures?.dataOfKnownChild
    ) {
      return false;
    }
    if (options.filterCascade && !item.parentFamilyId) return false;

    if (q) {
      const haystack = [
        item.brokerId,
        item.cppaBrokerId ?? "",
        item.registryIds?.tx ?? "",
        item.registryIds?.or ?? "",
        item.registryIds?.vt ?? "",
        item.name,
        item.legalEntityName ?? "",
        item.parentFamilyName ?? "",
        ...item.dba,
        ...item.websites,
        ...(item.tags ?? []),
        item.privacyUrl ?? "",
        item.complianceEmail ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50), 1), 500);
  const offset = Math.max(Math.trunc(options.offset ?? 0), 0);

  return {
    catalogMeta: {
      source: tierBSnapshot.source,
      sourceUrl: tierBSnapshot.sourceUrl,
      sources: tierBSnapshot.sources ?? [],
      lastModified: tierBSnapshot.lastModified,
      isLocalOverride: Boolean(household?.tierBCatalogOverride),
      californiaDropUrl: CALIFORNIA_DROP_PORTAL_URL,
    },
    facets,
    totalMatched: filtered.length,
    limit,
    offset,
    items: filtered.slice(offset, offset + limit),
  };
}
