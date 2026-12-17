import type { BrokerEmailRequest, Household } from "../people/types.js";
import { getBrokerAdapter, listBrokerIds } from "../brokers/registry.js";
import { loadBundledTierBCatalog } from "../brokers/catalog.js";

/**
 * Thrown when any Tier 1 MCP tool response accidentally contains a raw
 * household PII token, credential, or unallowlisted email address.
 * Callers MUST catch this and return a sanitized fail-closed error rather than
 * forwarding the payload to an external LLM client.
 */
export class McpPiiBoundaryError extends Error {
  constructor(message = "MCP PII boundary blocked a response containing household PII.") {
    super(message);
    this.name = "McpPiiBoundaryError";
  }
}

export interface OpaquePersonIdentity {
  personKey: string;
  personRef: string;
}

export interface SanitizedMcpEmailRequest {
  ref: string;
  state: BrokerEmailRequest["state"];
  sentAt: string;
  dueAt: string;
  isOverdue: boolean;
  refusalCount: number;
  transport: "manual" | "smtp" | null;
  lastUpdatedAt: string;
}

export type MatchScoreBand = "high" | "medium" | "low" | "none";

const EMAIL_TOKEN_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;

/**
 * Strict allowlist of non-PII scalar keys permitted in `optoutos_get_audit_log`
 * evidence objects (defense-in-depth over RunLogger's denylist). Any unknown
 * or free-text key (`note`, `reason`, `profileUrl`, `html`, etc.) is dropped.
 */
const ALLOWED_AUDIT_EVIDENCE_KEYS = new Set([
  "dryRun",
  "method",
  "transport",
  "tier",
  "httpStatus",
  "blocker",
  "replyClass",
  "emailState",
  "ref",
  "emailConfirmationRequired",
  "hasVerifiedListingUrl",
  "complianceEmail",
  "candidatesFound",
  "candidatesReturned",
  "eligibleMatchCount",
  "dismissedCount",
  "bestScore",
  "threshold",
  "bestScoreBand",
  "status",
  "reasonCode",
]);

const SAFE_AUDIT_SCALAR_STRING_RE = /^[A-Za-z0-9._@:/-]{1,80}$/;

function getAllowedBrokerComplianceEmails(): Set<string> {
  const allowed = new Set<string>();
  for (const brokerId of listBrokerIds()) {
    const email = getBrokerAdapter(brokerId)?.complianceEmail?.trim().toLowerCase();
    if (email) allowed.add(email);
  }
  try {
    const tierB = loadBundledTierBCatalog();
    for (const entry of tierB.entries) {
      const email = entry.complianceEmail?.trim().toLowerCase();
      if (email) allowed.add(email);
    }
  } catch {
    // Fail closed to Tier A allowlist only if bundled catalog is unavailable.
  }
  return allowed;
}

function addToken(tokens: Set<string>, raw: string | undefined, minLength = 3): void {
  const cleaned = raw?.trim().toLowerCase();
  if (!cleaned || cleaned.length < minLength) return;
  tokens.add(cleaned);
}

function addShortWordToken(tokens: Set<string>, raw: string | undefined): void {
  const cleaned = raw?.trim().toLowerCase();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 2) return;
  tokens.add(cleaned);
}

function extractAlnumWords(lowerText: string): Set<string> {
  const words = new Set<string>();
  let start = -1;
  for (let i = 0; i <= lowerText.length; i += 1) {
    const code = i < lowerText.length ? lowerText.charCodeAt(i) : 0;
    const isAlnum =
      (code >= 97 && code <= 122) || // a-z
      (code >= 48 && code <= 57); // 0-9
    if (isAlnum) {
      if (start === -1) start = i;
    } else if (start !== -1) {
      words.add(lowerText.slice(start, i));
      start = -1;
    }
  }
  return words;
}

function extractDigitRuns(text: string): Set<string> {
  const runs = new Set<string>();
  let start = -1;
  for (let i = 0; i <= text.length; i += 1) {
    const code = i < text.length ? text.charCodeAt(i) : 0;
    const isDigit = code >= 48 && code <= 57;
    if (isDigit) {
      if (start === -1) start = i;
    } else if (start !== -1) {
      runs.add(text.slice(start, i));
      start = -1;
    }
  }
  return runs;
}

/**
 * Projects a `.runs.jsonl` evidence record through a strict allowlist so no
 * arbitrary or future free-text adapter field can cross the MCP PII boundary.
 */
export function sanitizeAuditEvidenceForMcp(
  evidence: Record<string, unknown> | undefined,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!evidence) return out;
  const allowedComplianceEmails = getAllowedBrokerComplianceEmails();

  for (const [key, value] of Object.entries(evidence)) {
    if (!ALLOWED_AUDIT_EVIDENCE_KEYS.has(key)) continue;
    if (typeof value === "boolean") {
      out[key] = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
    } else if (typeof value === "string") {
      const trimmed = value.trim();
      if (key === "complianceEmail") {
        if (allowedComplianceEmails.has(trimmed.toLowerCase())) {
          out[key] = trimmed.toLowerCase();
        }
      } else if (SAFE_AUDIT_SCALAR_STRING_RE.test(trimmed)) {
        out[key] = trimmed;
      }
    }
  }
  return out;
}

/**
 * Builds deterministic opaque person keys (`person_1`, `person_2`, ...) sorted
 * by stable person UUID so MCP tools never emit real names or raw store UUIDs.
 */
export function buildOpaquePersonMap(household: Household): Map<string, OpaquePersonIdentity> {
  const sorted = [...household.people].sort((a, b) => a.id.localeCompare(b.id));
  const map = new Map<string, OpaquePersonIdentity>();
  sorted.forEach((person, idx) => {
    map.set(person.id, {
      personKey: `person_${idx + 1}`,
      personRef: person.id.slice(0, 8),
    });
  });
  return map;
}

/**
 * Collects sensitive household PII and vault credential tokens used by
 * `assertNoPiiInMcpOutput()` as a last-line exfiltration barrier.
 */
export function collectHouseholdPiiTokens(household: Household): Set<string> {
  const tokens = new Set<string>();

  for (const person of household.people) {
    // Full UUIDs are kept internal; MCP exposes opaque person_N + 8-char ref only.
    addToken(tokens, person.id, 12);
    addToken(tokens, person.firstName, 3);
    addToken(tokens, person.lastName, 3);
    addToken(tokens, person.middleName, 3);
    for (const former of person.formerNames ?? []) {
      addToken(tokens, former, 3);
      for (const word of former.split(/\s+/)) {
        addToken(tokens, word, 3);
      }
    }
    addToken(tokens, person.dateOfBirth, 6);
    addToken(tokens, person.notes, 6);

    for (const email of person.emails) {
      addToken(tokens, email, 4);
    }
    for (const phone of person.phones) {
      addToken(tokens, phone, 7);
      const digits = phone.replace(/\D+/g, "");
      if (digits.length >= 7) {
        tokens.add(digits);
      }
    }
    for (const addr of person.addresses) {
      addToken(tokens, addr.street, 4);
      addToken(tokens, addr.city, 3);
      addToken(tokens, addr.zip, 5);
    }
    for (const history of Object.values(person.brokerRunHistory)) {
      const req = history.emailRequest;
      if (!req) continue;
      addToken(tokens, req.replyAlias, 4);
      addToken(tokens, req.messageId, 6);
      addToken(tokens, req.lastReplyMessageId, 6);
      addToken(tokens, req.brokerTicketId, 5);
    }
    for (const dismissed of person.dismissedCandidates) {
      addToken(tokens, dismissed.observedName, 3);
      addToken(tokens, dismissed.profileUrl, 10);
      addToken(tokens, dismissed.observedCity, 3);
      for (const rel of dismissed.observedRelatives) {
        addToken(tokens, rel, 3);
      }
    }
  }

  const mail = household.settings?.emailTransport;
  if (mail) {
    addToken(tokens, mail.username, 4);
    addToken(tokens, mail.fromAddress, 4);
    addToken(tokens, mail.password, 4);
    addToken(tokens, mail.imapPassword, 4);
    addToken(tokens, mail.aliasDomain, 4);
  }

  for (const custom of household.customBrokers ?? []) {
    addToken(tokens, custom.id, 8);
    addToken(tokens, custom.name, 4);
    addToken(tokens, custom.legalEntityName, 4);
    addToken(tokens, custom.complianceEmail, 4);
    addToken(tokens, custom.website, 10);
    addToken(tokens, custom.privacyUrl, 10);
    addToken(tokens, custom.notes, 6);
  }

  return tokens;
}

/**
 * Strips PII-bearing or correlation-sensitive email metadata (`replyAlias`,
 * `messageId`, `lastReplyMessageId`, `brokerTicketId`) before returning request
 * tracking status to an MCP client.
 */
export function sanitizeEmailRequestForMcp(
  req: BrokerEmailRequest,
  now: Date = new Date(),
): SanitizedMcpEmailRequest {
  const dueMs = Date.parse(req.dueAt);
  const isTerminal =
    req.state === "done_claimed" || req.state === "no_record" || req.state === "bounced";
  return {
    ref: req.ref,
    state: req.state,
    sentAt: req.sentAt,
    dueAt: req.dueAt,
    isOverdue: !isTerminal && Number.isFinite(dueMs) && now.getTime() > dueMs,
    refusalCount: req.refusalCount,
    transport: req.transport ?? null,
    lastUpdatedAt: req.lastUpdatedAt,
  };
}

/** Converts a numeric match score into a coarse, non-PII confidence band. */
export function scoreToBand(score: number): MatchScoreBand {
  if (score >= 0.85) return "high";
  if (score >= 0.6) return "medium";
  if (score > 0) return "low";
  return "none";
}

export function collectHouseholdShortWordTokens(household: Household): Set<string> {
  const tokens = new Set<string>();
  for (const person of household.people) {
    addShortWordToken(tokens, person.firstName);
    addShortWordToken(tokens, person.lastName);
    addShortWordToken(tokens, person.middleName);
    for (const addr of person.addresses) {
      addShortWordToken(tokens, addr.city);
    }
    for (const dismissed of person.dismissedCandidates) {
      addShortWordToken(tokens, dismissed.observedName);
      addShortWordToken(tokens, dismissed.observedCity);
    }
  }
  return tokens;
}

export function collectHouseholdPhoneDigitTokens(household: Household): Set<string> {
  const digitsSet = new Set<string>();
  for (const person of household.people) {
    for (const phone of person.phones) {
      const digits = phone.replace(/\D+/g, "");
      if (digits.length >= 4) {
        digitsSet.add(digits);
      }
    }
  }
  return digitsSet;
}

/**
 * Fails closed with `McpPiiBoundaryError` if a serialized MCP output contains
 * any household PII token (including 2-char names on word boundaries and >=4-digit
 * phone values), stored vault secret, or email address outside the registered
 * broker compliance directory.
 */
export function assertNoPiiInMcpOutput<T>(payload: T, household: Household | null): T {
  const serialized = JSON.stringify(payload);
  const lower = serialized.toLowerCase();

  if (household) {
    const tokens = collectHouseholdPiiTokens(household);
    for (const token of tokens) {
      if (lower.includes(token)) {
        throw new McpPiiBoundaryError();
      }
    }

    const shortWords = collectHouseholdShortWordTokens(household);
    if (shortWords.size > 0) {
      const wordsInOutput = extractAlnumWords(lower);
      for (const shortWord of shortWords) {
        if (wordsInOutput.has(shortWord)) {
          throw new McpPiiBoundaryError();
        }
      }
    }

    const phoneDigits = collectHouseholdPhoneDigitTokens(household);
    if (phoneDigits.size > 0) {
      const digitRuns = extractDigitRuns(serialized);
      for (const digits of phoneDigits) {
        if (digitRuns.has(digits)) {
          throw new McpPiiBoundaryError();
        }
      }
    }
  }

  const allowedComplianceEmails = getAllowedBrokerComplianceEmails();
  const emailsInOutput = serialized.match(EMAIL_TOKEN_RE) ?? [];
  for (const foundEmail of emailsInOutput) {
    if (!allowedComplianceEmails.has(foundEmail.toLowerCase())) {
      throw new McpPiiBoundaryError();
    }
  }

  return payload;
}
