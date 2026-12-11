import type { PiiField, PiiProfile } from "../pii.js";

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

export interface MatchScoreResult {
  candidate: SearchCandidate;
  score: number; // 0.0 - 1.0
  matchedFields: string[];
  /** Per-field weighted breakdown for transparent human review in the UI. */
  signals: MatchSignal[];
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
): MatchScoreResult {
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

  // Name: require last name plus first name (or 3-char first-name prefix for nicknames like John/Johnathan)
  const candName = normalize(candidate.observedName);
  const firstNorm = normalize(fullProfile.firstName);
  const lastNorm = normalize(fullProfile.lastName);
  const nameMatch =
    !!firstNorm &&
    !!lastNorm &&
    candName.includes(lastNorm) &&
    (candName.includes(firstNorm) || (firstNorm.length >= 3 && candName.includes(firstNorm.slice(0, 3))));
  weight("name", !!candidate.observedName, 0.3, nameMatch, candidate.observedName);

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
    const relativeMatch = candidate.observedRelatives.some((r) =>
      (fullProfile.relatives ?? []).some((fr) => normalize(fr) === normalize(r)),
    );
    weight("relatives", true, 0.1, relativeMatch, candidate.observedRelatives.slice(0, 3).join(", "));
  }

  const normalizedScore = totalWeight > 0 ? score / totalWeight : 0;
  return { candidate, score: normalizedScore, matchedFields, signals };
}

/** Fields typically sufficient for an initial search — never the full profile. */
export const DEFAULT_SEARCH_FIELDS: readonly PiiField[] = ["firstName", "lastName", "addresses"];
