import type { PiiField, PiiProfile } from "../pii.js";
import type { SearchCandidate } from "./matching.js";

/**
 * The strict maximum allowlist of PII fields any Tier A broker adapter may
 * declare in `searchFields`. Street, ZIP, phone, email, DOB, relatives, and
 * former-name arrays are permanently forbidden in search queries.
 */
export const SEARCH_FIELDS_ALLOWLIST = ["firstName", "lastName", "addresses"] as const;
export type AllowedSearchField = (typeof SEARCH_FIELDS_ALLOWLIST)[number];

const ALLOWED_SEARCH_FIELD_SET: ReadonlySet<PiiField> = new Set<PiiField>(SEARCH_FIELDS_ALLOWLIST);

const SIMPLE_EMAIL_PATTERN =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;

/**
 * Branded reply-to contact email (ideally a per-broker alias) — the sole
 * user-supplied field allowed on a Tier A removal target alongside data
 * already displayed by the broker.
 */
export type BrokerReplyContact = string & { readonly __brand: "BrokerReplyContact" };

/**
 * Strictly broker-derived removal target for Tier A deletion requests.
 * Constructed purely from `SearchCandidate` + `BrokerReplyContact` —
 * `buildObservedRemovalTarget()` intentionally does NOT accept `PiiProfile`,
 * making accidental enrichment or correction of broker records unrepresentable
 * at the type level.
 */
export interface ObservedRemovalTarget {
  readonly candidateId: string;
  readonly profileUrl?: string;
  readonly displayName?: string;
  readonly observedCity?: string;
  readonly observedState?: string;
  readonly observedLocation?: string;
  readonly observedFields: readonly PiiField[];
  readonly replyContact: BrokerReplyContact;
}

export class AntiEnrichmentViolationError extends Error {
  readonly violatedTokens: readonly string[];
  readonly context: string;

  constructor(context: string, violatedTokens: readonly string[]) {
    super(
      `Anti-enrichment boundary violation in ${context}: outbound payload attempted to disclose ${violatedTokens.length} unobserved vault field(s).`,
    );
    this.name = "AntiEnrichmentViolationError";
    this.context = context;
    this.violatedTokens = [...violatedTokens];
  }
}

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code <= 0x1f || code === 0x7f;
  });
}

function cleanSingleLine(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned || hasControlCharacter(cleaned)) return undefined;
  return cleaned;
}

function hostMatchesAllowlist(hostname: string, allowedHosts: readonly string[]): boolean {
  const normalized = hostname.toLowerCase().replace(/^www\./, "");
  return allowedHosts.some((allowed) => {
    const clean = allowed.trim().toLowerCase().replace(/^www\./, "");
    return clean.length > 0 && (normalized === clean || normalized.endsWith(`.${clean}`));
  });
}

function safeHttpsCandidateUrl(
  value: string | undefined,
  allowedHosts?: readonly string[],
): string | undefined {
  if (!value) return undefined;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return undefined;
    if (allowedHosts !== undefined && !hostMatchesAllowlist(parsed.hostname, allowedHosts)) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function toBrokerReplyContact(email: string): BrokerReplyContact {
  const trimmed = email.trim();
  if (!trimmed || hasControlCharacter(trimmed) || !SIMPLE_EMAIL_PATTERN.test(trimmed)) {
    throw new Error("Invalid broker reply contact email address.");
  }
  return trimmed as BrokerReplyContact;
}

/**
 * Validate that a broker adapter's declared `searchFields` obey
 * `SEARCH_FIELDS_ALLOWLIST`. Fails closed with `AntiEnrichmentViolationError`.
 */
export function validateSearchFieldsAllowlist(
  brokerId: string,
  searchFields: readonly PiiField[],
): AllowedSearchField[] {
  const disallowed = searchFields.filter((field) => !ALLOWED_SEARCH_FIELD_SET.has(field));
  if (disallowed.length > 0) {
    throw new AntiEnrichmentViolationError(
      `searchFields(${brokerId})`,
      disallowed.map((field) => `searchField:${field}`),
    );
  }
  return [...searchFields] as AllowedSearchField[];
}

/**
 * Build a strictly minimized search profile from `fullProfile` honoring
 * `allowedFields`. Strips `street` and `zip` out of `addresses` so search
 * adapters structurally only ever receive `{ city, state }` even when
 * `"addresses"` is declared in `searchFields`.
 */
export function buildMinimizedSearchProfile(
  fullProfile: PiiProfile,
  allowedFields: readonly AllowedSearchField[],
): Partial<PiiProfile> {
  const out: Partial<PiiProfile> = {};
  for (const field of allowedFields) {
    if (field === "firstName") {
      out.firstName = fullProfile.firstName;
    } else if (field === "lastName") {
      out.lastName = fullProfile.lastName;
    } else if (field === "addresses") {
      out.addresses = fullProfile.addresses.map((addr) => ({
        street: "",
        city: addr.city,
        state: addr.state,
        zip: "",
        country: addr.country,
      }));
    }
  }
  return out;
}

/**
 * Build a strictly broker-observed removal target from `SearchCandidate` +
 * `BrokerReplyContact`. Intentionally does NOT take `PiiProfile`.
 */
export function buildObservedRemovalTarget(
  candidate: SearchCandidate,
  replyContact: BrokerReplyContact,
  options: {
    allowedProfileHosts?: readonly string[];
    fallbackMatchedName?: string;
  } = {},
): ObservedRemovalTarget {
  const displayName =
    cleanSingleLine(candidate.observedName) ?? cleanSingleLine(options.fallbackMatchedName);
  const observedCity = cleanSingleLine(candidate.observedCity);
  const observedState = cleanSingleLine(candidate.observedState);
  const observedLocation =
    [observedCity, observedState].filter(Boolean).join(", ") || undefined;
  const profileUrl = safeHttpsCandidateUrl(candidate.profileUrl, options.allowedProfileHosts);

  const observedFields: PiiField[] = [];
  if (displayName) {
    observedFields.push("firstName", "lastName");
  }
  if (observedLocation || cleanSingleLine(candidate.observedStreet) || cleanSingleLine(candidate.observedZip)) {
    observedFields.push("addresses");
  }
  if (cleanSingleLine(candidate.observedPhone)) {
    observedFields.push("phones");
  }
  if (cleanSingleLine(candidate.observedEmail)) {
    observedFields.push("emails");
  }
  if ((candidate.observedRelatives ?? []).length > 0) {
    observedFields.push("relatives");
  }

  return {
    candidateId: candidate.candidateId,
    ...(profileUrl ? { profileUrl } : {}),
    ...(displayName ? { displayName } : {}),
    ...(observedCity ? { observedCity } : {}),
    ...(observedState ? { observedState } : {}),
    ...(observedLocation ? { observedLocation } : {}),
    observedFields,
    replyContact,
  };
}

/**
 * Construct a strictly broker-observed `Partial<PiiProfile>` for web-form
 * `optOut()` submissions. Intentionally does NOT accept vault `PiiProfile` —
 * every field comes strictly from `candidate.observed*` plus the explicit
 * `replyContact` so adapters cannot accidentally fill current vault streets,
 * ZIPs, phones, middle names, or married surnames onto stale listings.
 */
export function buildObservedFormProfile(
  candidate: SearchCandidate,
  replyContact?: BrokerReplyContact,
): Partial<PiiProfile> {
  const out: Partial<PiiProfile> = {};
  const observedName = cleanSingleLine(candidate.observedName);
  const tokens = observedName ? observedName.split(/\s+/).filter(Boolean) : [];
  if (tokens.length >= 2) {
    out.firstName = tokens[0]!;
    out.lastName = tokens[tokens.length - 1]!;
    if (tokens.length >= 3) {
      out.middleName = tokens.slice(1, -1).join(" ");
    }
  }

  const street = cleanSingleLine(candidate.observedStreet);
  const city = cleanSingleLine(candidate.observedCity);
  const state = cleanSingleLine(candidate.observedState);
  const zip = cleanSingleLine(candidate.observedZip);
  if (street && city && state && zip) {
    out.addresses = [{ street, city, state, zip, country: "US" }];
  }

  const phone = cleanSingleLine(candidate.observedPhone);
  if (phone) {
    out.phones = [phone];
  }

  if (replyContact) {
    out.emails = [replyContact];
  }

  return out;
}

/**
 * Determine which fields in a Tier A adapter's `requiredFields` were NOT
 * visibly observed on the matched `SearchCandidate`.
 *
 * `"emails"` is permitted for opt-out confirmation / reply-to contact
 * (preferably a per-broker alias). `"firstName"`/`"lastName"` require at least
 * two observed name tokens (never falling back to vault legal names for
 * single-token or nameless listings). Full `"addresses"` submission requires
 * observed street, city, state, AND ZIP so partial broker address previews
 * never silently receive current vault street/ZIP data.
 */
export function computeUnobservedRequiredFields(
  requiredFields: readonly PiiField[],
  candidate: SearchCandidate,
): PiiField[] {
  const observedName = cleanSingleLine(candidate.observedName);
  const observedTokens = observedName ? observedName.split(/\s+/).filter(Boolean) : [];
  const missing: PiiField[] = [];

  for (const field of requiredFields) {
    switch (field) {
      case "emails":
        // Permitted for reply/confirmation link delivery (per-broker alias).
        break;
      case "firstName":
      case "lastName":
        if (observedTokens.length < 2) missing.push(field);
        break;
      case "middleName":
        if (observedTokens.length < 3) missing.push(field);
        break;
      case "addresses":
        if (
          !cleanSingleLine(candidate.observedStreet) ||
          !cleanSingleLine(candidate.observedCity) ||
          !cleanSingleLine(candidate.observedState) ||
          !cleanSingleLine(candidate.observedZip)
        ) {
          missing.push(field);
        }
        break;
      case "phones":
        if (!cleanSingleLine(candidate.observedPhone)) missing.push(field);
        break;
      case "relatives":
        if (!(candidate.observedRelatives && candidate.observedRelatives.length > 0)) {
          missing.push(field);
        }
        break;
      case "dateOfBirth":
      case "formerNames":
        // Brokers display age ranges, never full DOB or full alias lists.
        missing.push(field);
        break;
      default: {
        const exhaustive: never = field;
        throw new Error(`Unhandled PII field: ${String(exhaustive)}`);
      }
    }
  }
  return missing;
}

function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function digitsOnly(value: string): string {
  return value.replace(/\D+/g, "");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsWholePhrase(haystack: string, needle: string): boolean {
  const clean = normalizeForMatch(needle);
  if (!clean) return false;
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(clean)}([^a-z0-9]|$)`, "i");
  return pattern.test(haystack);
}

/**
 * Matches a 10-digit or 7-digit phone number allowing standard punctuation
 * (`-`, `.`, spaces, parentheses) while requiring non-digit boundaries so
 * unrelated digit sequences or hex ticket IDs do not collide.
 */
function containsFormattedPhone(haystack: string, rawDigits: string): boolean {
  const ten = rawDigits.length >= 10 ? rawDigits.slice(-10) : null;
  const seven = rawDigits.length >= 7 ? rawDigits.slice(-7) : null;
  const candidates = [ten, seven].filter((entry): entry is string => Boolean(entry));
  for (const digits of candidates) {
    const sep = "[\\s().-]{0,3}";
    const patternBody =
      digits.length === 10
        ? `${digits.slice(0, 3)}${sep}${digits.slice(3, 6)}${sep}${digits.slice(6, 10)}`
        : `${digits.slice(0, 3)}${sep}${digits.slice(3, 7)}`;
    const re = new RegExp(`(^|[^0-9])${patternBody}([^0-9]|$)`);
    if (re.test(haystack)) return true;
  }
  return false;
}

function dobVariants(isoDob: string): string[] {
  const variants = new Set<string>([normalizeForMatch(isoDob)]);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDob.trim());
  if (m) {
    const [, yyyy, mm, dd] = m;
    const mNum = String(Number(mm));
    const dNum = String(Number(dd));
    variants.add(`${mm}/${dd}/${yyyy}`);
    variants.add(`${mNum}/${dNum}/${yyyy}`);
    variants.add(`${mm}-${dd}-${yyyy}`);
    variants.add(`${yyyy}/${mm}/${dd}`);
  }
  return [...variants];
}

function stripSafeLiterals(text: string, stripList: readonly string[]): string {
  let sanitized = text;
  for (const literal of stripList) {
    sanitized = sanitized.split(literal).join(" ");
    const encoded = encodeURIComponent(literal);
    if (encoded !== literal) {
      sanitized = sanitized.split(encoded).join(" ");
    }
  }
  return sanitized;
}

function decodeBestEffort(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Runtime choke-point guard: inspects an outbound Tier A payload (email text,
 * mailto URI, or form values) against the user's full vault `PiiProfile` and
 * the broker's matched `SearchCandidate`. Throws `AntiEnrichmentViolationError`
 * if ANY vault-only fact not visibly observed on `candidate` appears in the
 * outbound payload.
 *
 * Pass A scans the entire unstripped payload (including URI-decoded text) for
 * high-specificity secrets (street, ZIP, DOB, phones, real vault email, full
 * multi-word unobserved legal/former/relative names, and unobserved "City, ST"
 * pairs). Pass B scans `options.dynamicText` (the variable/interpolated slots
 * when provided, or the full payload when omitted) for single-word vault tokens
 * (`firstName`, `lastName`, `middleName`, `city`, distinctive alias tokens) so
 * ordinary English words like "May", "State", or "Privacy" in static letter
 * prose never false-positive while any actual leak into dynamic slots fails
 * closed.
 */
export function assertAntiEnrichmentBoundary(
  outboundText: string,
  fullProfile: PiiProfile,
  candidate: SearchCandidate,
  options: {
    replyContact?: string;
    context?: string;
    ignoredSubstrings?: readonly string[];
    /**
     * Optional variable/interpolated text surface (dynamic slots + rendered
     * `valuesIncluded` + non-boilerplate lines). When provided, single-word
     * token scans run against this surface so static legal prose never
     * false-positives on ordinary words like "May", "State", or "Privacy".
     */
    dynamicText?: string;
  } = {},
): void {
  const context = options.context ?? "tier-a-outbound";

  // Strip ONLY exact benign context literals (replyContact, exact broker
  // profileUrl, broker/entity name, compliance mailbox). Never strip arbitrary
  // same-host URLs so unchecked query strings cannot hide vault leaks.
  const stripList = [
    options.replyContact,
    candidate.profileUrl,
    ...(options.ignoredSubstrings ?? []),
  ].filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);

  const sanitizedFull = stripSafeLiterals(outboundText, stripList);
  const fullScanText = normalizeForMatch(`${sanitizedFull}\n${decodeBestEffort(sanitizedFull)}`);

  const dynamicRaw = options.dynamicText !== undefined
    ? stripSafeLiterals(options.dynamicText, stripList)
    : sanitizedFull;
  const dynamicScanText = normalizeForMatch(`${dynamicRaw}\n${decodeBestEffort(dynamicRaw)}`);

  const observedNameNorm = normalizeForMatch(candidate.observedName ?? "");
  const observedCityNorm = normalizeForMatch(candidate.observedCity ?? "");
  const observedStateNorm = normalizeForMatch(candidate.observedState ?? "");
  const observedStreetNorm = normalizeForMatch(candidate.observedStreet ?? "");
  const observedZipNorm = normalizeForMatch(candidate.observedZip ?? "");
  const observedPhoneDigits = digitsOnly(candidate.observedPhone ?? "");
  const observedEmailNorm = normalizeForMatch(candidate.observedEmail ?? "");
  const observedRelativesNorm = (candidate.observedRelatives ?? []).map(normalizeForMatch);
  const replyNorm = normalizeForMatch(options.replyContact ?? "");

  // When a multi-word observedCity (e.g. "New York") is legitimately rendered,
  // remove that exact observed city phrase from the single-word city scan so
  // a different vault city like "York" is NOT treated as observed inside "New York",
  // yet rendering "New York" itself does not false-positive on "York".
  const dynamicForCityScan = observedCityNorm
    ? normalizeForMatch(dynamicScanText.split(observedCityNorm).join(" "))
    : dynamicScanText;

  const violations: string[] = [];

  // 1. Date of birth (ISO and common US formats — never observed in full)
  const dob = fullProfile.dateOfBirth?.trim();
  if (dob && dobVariants(dob).some((variant) => containsWholePhrase(fullScanText, variant))) {
    violations.push("dateOfBirth");
  }

  // 2. Middle name (forbidden unless visibly part of candidate.observedName)
  const middle = fullProfile.middleName?.trim();
  if (
    middle &&
    middle.length >= 2 &&
    !containsWholePhrase(observedNameNorm, middle) &&
    containsWholePhrase(dynamicScanText, middle)
  ) {
    violations.push("middleName");
  }

  // 3. Phone numbers (boundary-aware formatting match; forbidden unless digits match observedPhone)
  for (const phone of fullProfile.phones) {
    const digits = digitsOnly(phone);
    if (digits.length < 7) continue;
    const lastSeven = digits.slice(-7);
    const observedMatches =
      observedPhoneDigits.length >= 7 &&
      (observedPhoneDigits.includes(digits) || observedPhoneDigits.endsWith(lastSeven));
    if (!observedMatches && containsFormattedPhone(fullScanText, digits)) {
      violations.push("phones");
      break;
    }
  }

  // 4. Addresses: street, ZIP, unobserved "City, ST", and differing city
  for (const addr of fullProfile.addresses) {
    const street = addr.street.trim();
    if (
      street.length >= 4 &&
      (!observedStreetNorm || normalizeForMatch(street) !== observedStreetNorm) &&
      containsWholePhrase(fullScanText, street)
    ) {
      violations.push("address.street");
    }

    const zip = addr.zip.trim();
    if (
      zip.length >= 5 &&
      (!observedZipNorm || normalizeForMatch(zip) !== observedZipNorm) &&
      containsWholePhrase(fullScanText, zip)
    ) {
      violations.push("address.zip");
    }

    const city = addr.city.trim();
    const state = addr.state.trim();
    const cityNorm = normalizeForMatch(city);
    const stateNorm = normalizeForMatch(state);
    const cityObservedExactly = Boolean(observedCityNorm) && cityNorm === observedCityNorm;

    // High-specificity full "City, ST" check on unstripped full text
    if (city.length >= 2 && state.length >= 2 && !(cityObservedExactly && stateNorm === observedStateNorm)) {
      const cityStatePair = `${city}, ${state}`;
      if (containsWholePhrase(fullScanText, cityStatePair)) {
        violations.push("address.city");
      }
    }

    // Single-word / multi-word city check against dynamic surface (exact city equality,
    // so "York" is NOT excused by observedCity "New York")
    if (city.length >= 3 && !cityObservedExactly && containsWholePhrase(dynamicForCityScan, city)) {
      violations.push("address.city");
    }
  }

  // 5. Relatives (full phrase on unstripped full text; distinctive tokens on dynamic surface)
  for (const relative of fullProfile.relatives) {
    const cleanRel = relative.trim();
    if (cleanRel.length < 3) continue;
    const isObserved = observedRelativesNorm.some((obs) => containsWholePhrase(obs, cleanRel));
    if (!isObserved && containsWholePhrase(fullScanText, cleanRel)) {
      violations.push("relatives");
      break;
    }
  }

  // 6. Unused former names (full phrase on full text + distinctive tokens on dynamic surface)
  for (const former of fullProfile.formerNames ?? []) {
    const cleanFormer = former.trim();
    if (cleanFormer.length < 3 || containsWholePhrase(observedNameNorm, cleanFormer)) continue;
    if (containsWholePhrase(fullScanText, cleanFormer)) {
      violations.push("formerNames");
      break;
    }
    const distinctTokens = cleanFormer
      .split(/\s+/)
      .map((tok) => tok.trim())
      .filter((tok) => tok.length >= 3 && !containsWholePhrase(observedNameNorm, tok));
    if (distinctTokens.some((tok) => containsWholePhrase(dynamicScanText, tok))) {
      violations.push("formerNames");
      break;
    }
  }

  // 7. Current legal first/last name whenever NOT visibly observed on the
  //    broker listing — INCLUDING nameless candidates (observedNameNorm === "")!
  const first = fullProfile.firstName.trim();
  const last = fullProfile.lastName.trim();
  const fullLegalName = [first, last].filter(Boolean).join(" ");
  const legalNameObserved =
    Boolean(observedNameNorm) &&
    containsWholePhrase(observedNameNorm, first) &&
    containsWholePhrase(observedNameNorm, last);

  if (fullLegalName.length >= 4 && !legalNameObserved && containsWholePhrase(fullScanText, fullLegalName)) {
    violations.push("legalName");
  }
  if (first.length >= 2 && !containsWholePhrase(observedNameNorm, first) && containsWholePhrase(dynamicScanText, first)) {
    violations.push("firstName");
  }
  if (last.length >= 2 && !containsWholePhrase(observedNameNorm, last) && containsWholePhrase(dynamicScanText, last)) {
    violations.push("lastName");
  }

  // 8. Primary personal email when a distinct per-broker reply alias is in use
  for (const email of fullProfile.emails) {
    const emailNorm = normalizeForMatch(email);
    if (
      emailNorm &&
      replyNorm &&
      emailNorm !== replyNorm &&
      emailNorm !== observedEmailNorm &&
      fullScanText.includes(emailNorm)
    ) {
      violations.push("primaryEmail");
      break;
    }
  }

  if (violations.length > 0) {
    throw new AntiEnrichmentViolationError(context, [...new Set(violations)]);
  }
}
