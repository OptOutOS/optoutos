import type { PiiField, PiiProfile } from "../pii.js";
import type { DismissedCandidate } from "../people/types.js";

/**
 * The minimal subset of PII sent on an initial search request — never the
 * full profile. Adapters declare which fields they need to search with via
 * BrokerAdapter.searchFields (a subset of, and always smaller than,
 * requiredFields used for the actual opt-out submission).
 *
 * Rule (non-negotiable, see engine.ts): a broker never receives PII beyond
 * what's needed to search until a local confidence check confirms a match
 * against a candidate record IT publicly returned.
 */
export type MinimalSearchProfile = Partial<PiiProfile>;

/**
 * One candidate record as scraped/observed directly from the broker's own
 * public search results — not fabricated, not inferred. Fields are whatever
 * the broker actually displayed (may be partial/redacted by the broker
 * itself, e.g. "John S***, Seattle, WA, age 30-39").
 */
export interface SearchCandidate {
  /** Opaque per-broker identifier for this listing (URL, internal ID, etc). */
  candidateId: string;
  /** Optional direct https:// URL to view this listing on the broker site for human verification. */
  profileUrl?: string;
  /** Raw text fields as displayed by the broker, for local comparison only. */
  observedName?: string;
  observedCity?: string;
  observedState?: string;
  observedZip?: string;
  observedStreet?: string;
  observedPhone?: string;
  observedEmail?: string;
  observedAgeRange?: string;
  observedRelatives?: string[];
  /** Any other broker-specific fields useful for local comparison. */
  extra?: Record<string, string>;
}

export interface MatchSignal {
  field: string;
  weight: number;
  matched: boolean;
  observed?: string;
}

export interface DoppelgangerMatchInfo {
  fromBrokerId: string;
  reasons: string[];
}

export interface MatchScoreResult {
  candidate: SearchCandidate;
  score: number; // 0.0 - 1.0
  matchedFields: string[];
  /** Per-field weighted breakdown for transparent human review in the UI. */
  signals: MatchSignal[];
  /**
   * Set ONLY when the candidate's observedName matched one of the profile's
   * former/maiden names instead of the current primary legal name.
   */
  matchedName?: string;
  /** True when explicitly dismissed by the user on this broker. */
  dismissed?: boolean;
  /** Present when non-user facts corroborate a previously dismissed doppelgänger. */
  doppelgangerMatch?: DoppelgangerMatchInfo;
}

export interface NameVariant {
  firstName: string;
  lastName: string;
  middleName?: string;
  /** Display label for this variant (e.g. "Jane Reyes" or "Jenny Carter-Reyes"). */
  label: string;
  isPrimary: boolean;
}

/** Maximum secondary former-name search queries executed per broker run to respect rate limits. */
export const MAX_FORMER_NAME_SEARCHES = 3;

/**
 * Expands a profile's current legal name and optional `formerNames` into a
 * deduplicated list of searchable/matchable name variants.
 *
 * - Single-token former names (e.g. maiden surname `"Reyes"` or `"Carter-Reyes"`)
 *   combine with the member's primary `firstName` (`"Jane Reyes"`).
 * - Multi-token former names (e.g. `"Jenny Marie Carter-Reyes"`) use their own
 *   first and last tokens (ignoring trailing generational suffixes like Jr/III).
 */
export function parseNameVariants(
  profile: Pick<PiiProfile, "firstName" | "lastName" | "middleName" | "formerNames">,
): NameVariant[] {
  const variants: NameVariant[] = [];
  const seen = new Set<string>();

  const primaryFirst = profile.firstName.trim();
  const primaryLast = profile.lastName.trim();
  const primaryKey = `${normalize(primaryFirst)}|${normalize(primaryLast)}`;
  if (primaryFirst && primaryLast) {
    seen.add(primaryKey);
    variants.push({
      firstName: primaryFirst,
      lastName: primaryLast,
      ...(profile.middleName?.trim() ? { middleName: profile.middleName.trim() } : {}),
      label: `${primaryFirst} ${primaryLast}`,
      isPrimary: true,
    });
  }

  for (const raw of profile.formerNames ?? []) {
    const cleaned = raw.replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    const rawTokens = cleaned.split(" ").filter(Boolean);
    const tokens = rawTokens.filter(
      (tok, idx) => !(idx > 0 && idx === rawTokens.length - 1 && NAME_SUFFIXES.has(normalize(tok))),
    );
    if (tokens.length === 0) continue;

    let firstName: string;
    let lastName: string;
    let middleName: string | undefined;
    if (tokens.length === 1) {
      firstName = primaryFirst;
      lastName = tokens[0]!;
    } else {
      firstName = tokens[0]!;
      lastName = tokens[tokens.length - 1]!;
      if (tokens.length >= 3) {
        middleName = tokens.slice(1, -1).join(" ");
      }
    }
    if (!firstName || !lastName) continue;
    const key = `${normalize(firstName)}|${normalize(lastName)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    variants.push({
      firstName,
      lastName,
      ...(middleName ? { middleName } : {}),
      label: `${firstName} ${lastName}`,
      isPrimary: false,
    });
  }

  return variants;
}

export interface ScoreCandidateOptions {
  brokerId?: string;
  dismissedCandidates?: readonly DismissedCandidate[];
}

const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v", "2nd", "3rd", "4th"]);
const DOPPELGANGER_PENALTY = 0.35;

/**
 * Minimum denominator used when normalizing field match weights into a 0..1
 * confidence score. Prevents sparse profiles (e.g., first+last name only, or
 * name+state only) from dividing by a tiny totalWeight and falsely reaching
 * 100% or clearing the 60% takedown gate for every stranger sharing a name.
 */
export const MIN_EVIDENCE_WEIGHT = 0.85;

export interface AmbiguitySummary {
  ambiguous: boolean;
  topScore: number;
  tiedCount: number;
  tiedCandidateIds: string[];
}

/**
 * Detects when multiple active (non-dismissed) candidates tie for the top
 * confidence score — e.g., when a profile only contains a name or broad
 * state and several people match equally.
 */
export function detectAmbiguousMatches(
  scored: readonly MatchScoreResult[],
  minScoreToFlag = 0.3,
): AmbiguitySummary {
  const active = scored.filter((m) => !m.dismissed);
  if (active.length < 2) {
    return {
      ambiguous: false,
      topScore: active[0]?.score ?? 0,
      tiedCount: active.length,
      tiedCandidateIds: active.map((m) => m.candidate.candidateId),
    };
  }
  const topScore = Math.max(...active.map((m) => m.score));
  if (topScore < minScoreToFlag) {
    return { ambiguous: false, topScore, tiedCount: 0, tiedCandidateIds: [] };
  }
  const tied = active.filter((m) => Math.abs(m.score - topScore) <= 0.01);
  return {
    ambiguous: tied.length >= 2,
    topScore,
    tiedCount: tied.length,
    tiedCandidateIds: tied.map((m) => m.candidate.candidateId),
  };
}

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return value.slice(0, end);
}

/**
 * Canonicalizes a broker profile URL for dismissal matching so query params,
 * fragments, host casing, and trailing slashes do not defeat suppression.
 */
export function normalizeProfileUrlForDismissal(url: string | undefined): string | undefined {
  if (!url || !url.trim()) return undefined;
  try {
    const parsed = new URL(url.trim());
    const pathname = stripTrailingSlashes(parsed.pathname).toLowerCase();
    return `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}${pathname}`;
  } catch {
    return stripTrailingSlashes(url.trim()).toLowerCase();
  }
}

function extractMiddleToken(observedName: string | undefined): string | undefined {
  if (!observedName) return undefined;
  const tokens = observedName
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0 && !NAME_SUFFIXES.has(t));
  if (tokens.length < 3) return undefined;
  return tokens[1];
}

function middleTokensMatch(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length === 1 && b.startsWith(a)) return true;
  if (b.length === 1 && a.startsWith(b)) return true;
  return false;
}

interface ParsedPersonName {
  first: string;
  middle?: string;
  last: string;
}

function parsePersonNameTokens(raw: string | undefined): ParsedPersonName | undefined {
  if (!raw) return undefined;
  // Strip trailing age annotations like "(45)", ", 45", or "age 45"
  const stripped = raw
    .replace(/\(\s*\d{1,3}\s*\)/g, " ")
    .replace(/\bage\s*\d{1,3}\b/gi, " ")
    .replace(/,\s*\d{1,3}\b/g, " ");
  const tokens = stripped
    .replace(/[^a-zA-Z\s]/g, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0 && !NAME_SUFFIXES.has(t));
  if (tokens.length < 2) return undefined;
  const first = tokens[0]!;
  const last = tokens[tokens.length - 1]!;
  const middle = tokens.length >= 3 ? tokens[1] : undefined;
  return { first, ...(middle ? { middle } : {}), last };
}

/**
 * Compares two relative full names tolerating broker formatting differences
 * (middle initials, full middle names, suffixes like Jr/III, trailing ages,
 * and 3-char first-name nicknames) while rejecting conflicting middle names.
 */
export function relativeNamesMatch(a: string | undefined, b: string | undefined): boolean {
  const pa = parsePersonNameTokens(a);
  const pb = parsePersonNameTokens(b);
  if (!pa || !pb) return false;
  if (pa.last !== pb.last) return false;
  const firstMatches =
    pa.first === pb.first ||
    (pa.first.length >= 3 && pb.first.length >= 3 && (pa.first.startsWith(pb.first.slice(0, 3)) && pb.first.startsWith(pa.first.slice(0, 3))));
  if (!firstMatches) return false;
  if (pa.middle && pb.middle && !middleTokensMatch(pa.middle, pb.middle)) {
    return false;
  }
  return true;
}

/**
 * Counts how many DISTINCT profile relatives match at least one candidate relative.
 * Deduplicating by profile relative ensures repeated relative names in broker HTML
 * never inflate the match count.
 */
export function countDistinctMatchedRelatives(
  profileRelatives: readonly string[],
  candidateRelatives: readonly string[],
): number {
  let count = 0;
  for (const profileRel of profileRelatives) {
    if (candidateRelatives.some((candRel) => relativeNamesMatch(profileRel, candRel))) {
      count++;
    }
  }
  return count;
}

function extractSingleAge(observedAgeRange: string | undefined): number | undefined {
  if (!observedAgeRange) return undefined;
  const trimmed = observedAgeRange.trim();
  if (/^\d{1,3}\s*-\s*\d{1,3}$/.test(trimmed)) return undefined;
  const m = /^(\d{1,3})\+?$/.exec(trimmed) ?? /\b(\d{1,3})\b/.exec(trimmed);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 && n <= 125 ? n : undefined;
}

/**
 * Returns true if `candidate` was explicitly dismissed for this exact broker
 * (matching candidateId or canonical profileUrl).
 */
export function isCandidateDismissed(
  candidate: Pick<SearchCandidate, "candidateId" | "profileUrl">,
  brokerId: string | undefined,
  dismissedCandidates: readonly DismissedCandidate[] | undefined,
): boolean {
  if (!brokerId || !dismissedCandidates || dismissedCandidates.length === 0) return false;
  const candUrl = normalizeProfileUrlForDismissal(candidate.profileUrl);
  return dismissedCandidates.some((d) => {
    if (d.brokerId !== brokerId) return false;
    if (d.candidateId === candidate.candidateId) return true;
    if (candUrl && normalizeProfileUrlForDismissal(d.profileUrl) === candUrl) return true;
    return false;
  });
}

/**
 * Checks whether a candidate matches the non-user distinguishing signature of
 * a previously dismissed doppelgänger (across any broker).
 *
 * Deliberately conservative so it never penalizes the real user:
 *   - Only compares facts that do NOT belong to `fullProfile`.
 *   - Requires either a shared non-user relative OR at least 2 distinct
 *     corroborating non-user signals (city+state, age, or middle name/initial).
 */
export function findDismissedDoppelganger(
  candidate: SearchCandidate,
  fullProfile: PiiProfile,
  dismissedCandidates: readonly DismissedCandidate[] | undefined,
  currentBrokerId?: string,
): { matchedDismissed: DismissedCandidate; reasons: string[] } | null {
  if (!dismissedCandidates || dismissedCandidates.length === 0) return null;

  const profileAge = computeAgeFromDob(fullProfile.dateOfBirth);
  const profileMid = normalize(fullProfile.middleName);
  const profileCityStates = new Set(
    (fullProfile.addresses ?? [])
      .map((a) => {
        const c = normalize(a.city);
        const s = normalize(a.state);
        return c && s ? `${c}|${s}` : "";
      })
      .filter(Boolean),
  );

  const candMid = extractMiddleToken(candidate.observedName);
  const candAge = extractSingleAge(candidate.observedAgeRange);
  const candCityState =
    normalize(candidate.observedCity) && normalize(candidate.observedState)
      ? `${normalize(candidate.observedCity)}|${normalize(candidate.observedState)}`
      : "";

  // Skip facts that actually match the real user's profile.
  const candMidIsNonUser = Boolean(candMid && profileMid && !middleTokensMatch(candMid, profileMid));
  const candAgeIsNonUser = Boolean(
    candAge !== undefined && (profileAge === undefined || Math.abs(candAge - profileAge) >= 3),
  );
  const candCityStateIsNonUser = Boolean(candCityState && !profileCityStates.has(candCityState));

  let best: { matchedDismissed: DismissedCandidate; reasons: string[] } | null = null;

  for (const dismissed of dismissedCandidates) {
    // Skip exact same-broker record (handled by isCandidateDismissed).
    if (
      currentBrokerId &&
      dismissed.brokerId === currentBrokerId &&
      isCandidateDismissed(candidate, currentBrokerId, [dismissed])
    ) {
      continue;
    }

    const reasons: string[] = [];
    let hasSharedNonUserRelative = false;

    if (candMidIsNonUser) {
      const disMid = extractMiddleToken(dismissed.observedName);
      if (disMid && middleTokensMatch(candMid, disMid)) {
        reasons.push("non-user middle name");
      }
    }

    if (candCityStateIsNonUser) {
      const disCityState =
        normalize(dismissed.observedCity) && normalize(dismissed.observedState)
          ? `${normalize(dismissed.observedCity)}|${normalize(dismissed.observedState)}`
          : "";
      if (disCityState && disCityState === candCityState) {
        reasons.push(`city/state (${candidate.observedCity}, ${candidate.observedState})`);
      }
    }

    if (candAgeIsNonUser && candAge !== undefined) {
      const disAge = extractSingleAge(dismissed.observedAgeRange);
      if (disAge !== undefined && Math.abs(candAge - disAge) <= 1) {
        reasons.push(`age (~${candAge})`);
      }
    }

    const candRawRels = candidate.observedRelatives ?? [];
    if (candRawRels.length > 0 && (dismissed.observedRelatives ?? []).length > 0) {
      for (const rel of dismissed.observedRelatives ?? []) {
        const matchesCand = candRawRels.some((cr) => relativeNamesMatch(rel, cr));
        const matchesUserRel = (fullProfile.relatives ?? []).some((pr) => relativeNamesMatch(rel, pr));
        if (matchesCand && !matchesUserRel) {
          hasSharedNonUserRelative = true;
          reasons.push("shared non-user relative");
          break;
        }
      }
    }

    if (hasSharedNonUserRelative || reasons.length >= 2) {
      if (!best || reasons.length > best.reasons.length) {
        best = { matchedDismissed: dismissed, reasons };
      }
    }
  }

  return best;
}

/**
 * Confidence threshold below which a candidate is not considered a match.
 * Chosen conservatively: false negatives (missing a real listing) are far
 * less harmful than false positives (submitting a stranger's PII, or
 * needlessly disclosing the user's fuller PII to a broker that doesn't
 * actually have their data).
 */
export const MATCH_CONFIDENCE_THRESHOLD = 0.6;

function normalize(s: string | undefined): string {
  return (s ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function digitsOnly(s: string | undefined): string {
  return (s ?? "").replace(/\D/g, "");
}

function computeAgeFromDob(dob: string | undefined): number | undefined {
  if (!dob) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob.trim());
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!Number.isFinite(year) || year < 1900 || year > 2100) return undefined;
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) {
    age--;
  }
  return age >= 0 && age <= 130 ? age : undefined;
}

function matchesObservedAge(observedAgeRange: string | undefined, profileAge: number | undefined): boolean {
  if (!observedAgeRange || profileAge === undefined) return false;
  const trimmed = observedAgeRange.trim();
  const rangeMatch = /^(\d{1,3})\s*-\s*(\d{1,3})$/.exec(trimmed);
  if (rangeMatch) {
    const low = Number(rangeMatch[1]);
    const high = Number(rangeMatch[2]);
    return profileAge >= low - 1 && profileAge <= high + 1;
  }
  const plusMatch = /^(\d{1,3})\+$/.exec(trimmed);
  if (plusMatch) {
    return profileAge >= Number(plusMatch[1]) - 1;
  }
  const singleMatch = /(\d{1,3})/.exec(trimmed);
  if (singleMatch) {
    const obs = Number(singleMatch[1]);
    return Math.abs(obs - profileAge) <= 1;
  }
  return false;
}

/**
 * Score how well a broker's publicly-returned candidate record matches the
 * user's full local profile. Runs entirely locally — the full profile never
 * leaves the machine for this comparison.
 *
 * Weights are deliberately simple/explainable rather than ML-based: this is
 * a privacy-critical gate and must be auditable by inspection.
 */
export function scoreCandidate(
  candidate: SearchCandidate,
  fullProfile: PiiProfile,
  options: ScoreCandidateOptions = {},
): MatchScoreResult {
  if (isCandidateDismissed(candidate, options.brokerId, options.dismissedCandidates)) {
    return {
      candidate,
      score: 0,
      matchedFields: [],
      signals: [
        {
          field: "dismissed",
          weight: 0,
          matched: false,
          observed: "Dismissed by user as not a match",
        },
      ],
      dismissed: true,
    };
  }

  const matchedFields: string[] = [];
  const signals: MatchSignal[] = [];
  let score = 0;
  let totalWeight = 0;

  const weight = (
    field: string,
    available: boolean,
    w: number,
    matched: boolean,
    observed?: string,
  ) => {
    if (!available) return;
    totalWeight += w;
    signals.push({ field, weight: w, matched, ...(observed ? { observed } : {}) });
    if (matched) {
      score += w;
      matchedFields.push(field);
    }
  };

  // Name: compare against the primary legal name first, then any stored former/maiden names.
  // Total name weight stays strictly capped at ONE 0.3 signal (never inflated by multiple aliases).
  const variants = parseNameVariants(fullProfile);
  const matchesVariant = (rawName: string | undefined, variant: NameVariant): boolean => {
    const candNameNorm = normalize(rawName);
    const firstNorm = normalize(variant.firstName);
    const lastNorm = normalize(variant.lastName);
    if (!candNameNorm || !firstNorm || !lastNorm) return false;
    // Word-level surname check prevents unrelated substring hits (e.g. "Reyes" vs "Breyers")
    // while still supporting hyphenated/compound surnames ("Carter-Reyes" or "Carter Reyes").
    const rawTokens = (rawName ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    const tokenNorms = rawTokens.map((t) => normalize(t)).filter(Boolean);
    const lastMatched =
      tokenNorms.includes(lastNorm) ||
      (variant.lastName.includes("-") || variant.lastName.includes(" ")
        ? candNameNorm.includes(lastNorm)
        : rawTokens.some((t) => t.split("-").some((part) => normalize(part) === lastNorm)));
    if (!lastMatched) return false;
    const firstMatched =
      tokenNorms.includes(firstNorm) ||
      (firstNorm.length >= 3 &&
        tokenNorms.some((t) => t.startsWith(firstNorm.slice(0, 3)))) ||
      candNameNorm.includes(firstNorm);
    return firstMatched;
  };

  let nameMatch = false;
  let matchedName: string | undefined;
  let matchedPrimary = false;
  for (const variant of variants) {
    if (matchesVariant(candidate.observedName, variant)) {
      nameMatch = true;
      if (variant.isPrimary) {
        matchedPrimary = true;
      } else {
        matchedName = variant.label;
      }
      break;
    }
  }
  weight("name", !!candidate.observedName, 0.3, nameMatch, candidate.observedName);

  // Broker-displayed "Also Known As" (extra.aliases) corroboration:
  // Awarded AT MOST ONCE (0.15) when broker aliases corroborate a stored former name
  // (or primary name when observedName was a former name). Never penalizes absent aliases,
  // never inflates on duplicates, and does NOT bypass specific non-name corroboration.
  const secondaryVariants = variants.filter((v) => !v.isPrimary);
  const rawAliases = candidate.extra?.aliases?.trim();
  if (rawAliases && secondaryVariants.length > 0) {
    const aliasSegments = rawAliases
      .split(/[,;\n|]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const targets = matchedPrimary ? secondaryVariants : variants.filter((v) => v.isPrimary);
    let corroboratedAlias: string | undefined;
    for (const seg of aliasSegments) {
      if (targets.some((v) => matchesVariant(seg, v))) {
        corroboratedAlias = seg;
        break;
      }
    }
    if (corroboratedAlias) {
      weight("alias", true, 0.15, true, corroboratedAlias);
    }
  }

  // Middle name / initial: only scored when BOTH the local profile and the broker
  // display a middle token. A mismatch carries extra weight so a different middle
  // name actively lowers confidence instead of being silently ignored.
  const profileMiddle = normalize(fullProfile.middleName);
  const candMiddle = extractMiddleToken(candidate.observedName);
  if (profileMiddle && candMiddle) {
    const midMatch = middleTokensMatch(profileMiddle, candMiddle);
    weight("middleName", true, midMatch ? 0.1 : 0.15, midMatch, candMiddle.toUpperCase());
  }

  // Age (only scored when BOTH broker shows an age and local profile includes dateOfBirth)
  const profileAge = computeAgeFromDob(fullProfile.dateOfBirth);
  weight(
    "age",
    !!candidate.observedAgeRange && profileAge !== undefined,
    0.15,
    matchesObservedAge(candidate.observedAgeRange, profileAge),
    candidate.observedAgeRange,
  );

  // Addresses: compare against ALL stored addresses (current + prior), plus broker's priorAddresses/usedToLive text
  const addresses = fullProfile.addresses ?? [];
  const candCity = normalize(candidate.observedCity);
  const candState = normalize(candidate.observedState);
  const candZip = normalize(candidate.observedZip).slice(0, 5);
  const candStreet = normalize(candidate.observedStreet);
  const candPriorText = normalize(
    [candidate.extra?.priorAddresses, candidate.extra?.usedToLive].filter(Boolean).join(" "),
  );

  const hasCity = addresses.some((a) => !!normalize(a.city));
  if (candidate.observedCity && hasCity) {
    const cityMatch = addresses.some((a) => {
      const c = normalize(a.city);
      return !!c && (candCity === c || (!!candPriorText && candPriorText.includes(c)));
    });
    weight("city", true, 0.2, cityMatch, candidate.observedCity);
  }

  const hasState = addresses.some((a) => !!normalize(a.state));
  if (candidate.observedState && hasState) {
    const stateMatch = addresses.some((a) => {
      const s = normalize(a.state);
      return !!s && candState === s;
    });
    weight("state", true, 0.15, stateMatch, candidate.observedState);
  }

  const hasZip = addresses.some((a) => !!normalize(a.zip));
  if (candidate.observedZip && hasZip) {
    const zipMatch = addresses.some((a) => {
      const z = normalize(a.zip).slice(0, 5);
      return !!z && candZip === z;
    });
    weight("zip", true, 0.15, zipMatch, candidate.observedZip);
  }

  const hasStreet = addresses.some((a) => !!normalize(a.street));
  if (candidate.observedStreet && hasStreet) {
    const streetMatch = addresses.some((a) => {
      const st = normalize(a.street);
      return !!st && candStreet.startsWith(st.slice(0, 8));
    });
    weight("street", true, 0.2, streetMatch, candidate.observedStreet);
  }

  if (candidate.observedPhone && (fullProfile.phones ?? []).length > 0) {
    const phoneMatch = (fullProfile.phones ?? []).some(
      (p) => digitsOnly(p).slice(-10) === digitsOnly(candidate.observedPhone).slice(-10),
    );
    weight("phone", true, 0.25, phoneMatch, candidate.observedPhone);
  }

  if (candidate.observedEmail && (fullProfile.emails ?? []).length > 0) {
    const emailMatch = (fullProfile.emails ?? []).some(
      (e) => normalize(e) === normalize(candidate.observedEmail),
    );
    weight("email", true, 0.25, emailMatch, candidate.observedEmail);
  }

  if (candidate.observedRelatives?.length && (fullProfile.relatives ?? []).length > 0) {
    const profileRels = fullProfile.relatives ?? [];
    const matchedCount = countDistinctMatchedRelatives(profileRels, candidate.observedRelatives);
    const relativeMatch = matchedCount > 0;
    // Linked household relatives are strong identity corroboration (even when
    // brokers display stale/wrong ages), while zero overlap stays a mild 0.10
    // weight because brokers routinely truncate long relative lists.
    const relativeWeight =
      matchedCount >= 3 ? 0.55 : matchedCount === 2 ? 0.45 : matchedCount === 1 ? 0.3 : 0.1;
    weight(
      "relatives",
      true,
      relativeWeight,
      relativeMatch,
      candidate.observedRelatives.slice(0, 3).join(", "),
    );
  }

  const denominator = Math.max(totalWeight, MIN_EVIDENCE_WEIGHT);
  let normalizedScore = totalWeight > 0 ? score / denominator : 0;

  // Fail-closed primary-name guard: if the broker lists a primary name that does
  // NOT match the searched person (e.g., a spouse's or parent's own card at the
  // same address listing the user as a relative), never let it clear the gate.
  if (candidate.observedName && !nameMatch && normalizedScore > 0.45) {
    normalizedScore = 0.45;
    signals.push({
      field: "corroboration",
      weight: 0,
      matched: false,
      observed: "primary name mismatch — capped below match threshold",
    });
  }

  // Fail-closed corroboration guard: name (even with middle name or broad state
  // alone) is never enough to claim high confidence or pass the 60% takedown gate.
  const specificCorroborationFields = new Set([
    "city",
    "zip",
    "street",
    "age",
    "phone",
    "email",
    "relatives",
  ]);
  const hasSpecificCorroboration = matchedFields.some((f) => specificCorroborationFields.has(f));
  if (matchedFields.length > 0 && !hasSpecificCorroboration) {
    normalizedScore = Math.min(normalizedScore, 0.55);
    signals.push({
      field: "corroboration",
      weight: 0,
      matched: false,
      observed: "Name/state alone cannot confirm identity — add city, ZIP, DOB, phone, or email",
    });
  }

  let doppelgangerMatch: DoppelgangerMatchInfo | undefined;

  const doppelganger = findDismissedDoppelganger(
    candidate,
    fullProfile,
    options.dismissedCandidates,
    options.brokerId,
  );
  if (doppelganger) {
    normalizedScore = Math.max(0, Math.round((normalizedScore - DOPPELGANGER_PENALTY) * 1000) / 1000);
    doppelgangerMatch = {
      fromBrokerId: doppelganger.matchedDismissed.brokerId,
      reasons: doppelganger.reasons,
    };
    signals.push({
      field: "dismissedDoppelganger",
      weight: -DOPPELGANGER_PENALTY,
      matched: false,
      observed: `Matches dismissed record from ${doppelganger.matchedDismissed.brokerId} (${doppelganger.reasons.join(", ")})`,
    });
  }

  return {
    candidate,
    score: normalizedScore,
    matchedFields,
    signals,
    ...(matchedName ? { matchedName } : {}),
    ...(doppelgangerMatch ? { doppelgangerMatch } : {}),
  };
}

/** Fields typically sufficient for an initial search — never the full profile. */
export const DEFAULT_SEARCH_FIELDS: readonly PiiField[] = ["firstName", "lastName", "addresses"];
