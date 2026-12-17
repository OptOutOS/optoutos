export interface UsAddressInput {
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
}

export interface NormalizedUsAddress {
  street: string;
  city: string;
  state: string;
  zip: string;
  country: "US";
}

export interface OfflineAddressValidationResult {
  normalized: NormalizedUsAddress;
  changed: boolean;
  warnings: string[];
  errors: string[];
  source: "offline_usps_pub28";
}

export interface CensusAddressSuggestion {
  matchedAddress: string;
  address: NormalizedUsAddress;
  source: "us_census_geocoder";
}

export interface CensusVerificationResult {
  matched: boolean;
  suggestions: CensusAddressSuggestion[];
  message: string;
  source: "us_census_geocoder";
}

const US_STATE_NAMES_TO_CODE: Record<string, string> = {
  ALABAMA: "AL",
  ALASKA: "AK",
  ARIZONA: "AZ",
  ARKANSAS: "AR",
  CALIFORNIA: "CA",
  COLORADO: "CO",
  CONNECTICUT: "CT",
  DELAWARE: "DE",
  "DISTRICT OF COLUMBIA": "DC",
  FLORIDA: "FL",
  GEORGIA: "GA",
  HAWAII: "HI",
  IDAHO: "ID",
  ILLINOIS: "IL",
  INDIANA: "IN",
  IOWA: "IA",
  KANSAS: "KS",
  KENTUCKY: "KY",
  LOUISIANA: "LA",
  MAINE: "ME",
  MARYLAND: "MD",
  MASSACHUSETTS: "MA",
  MICHIGAN: "MI",
  MINNESOTA: "MN",
  MISSISSIPPI: "MS",
  MISSOURI: "MO",
  MONTANA: "MT",
  NEBRASKA: "NE",
  NEVADA: "NV",
  "NEW HAMPSHIRE": "NH",
  "NEW JERSEY": "NJ",
  "NEW MEXICO": "NM",
  "NEW YORK": "NY",
  "NORTH CAROLINA": "NC",
  "NORTH DAKOTA": "ND",
  OHIO: "OH",
  OKLAHOMA: "OK",
  OREGON: "OR",
  PENNSYLVANIA: "PA",
  "RHODE ISLAND": "RI",
  "SOUTH CAROLINA": "SC",
  "SOUTH DAKOTA": "SD",
  TENNESSEE: "TN",
  TEXAS: "TX",
  UTAH: "UT",
  VERMONT: "VT",
  VIRGINIA: "VA",
  WASHINGTON: "WA",
  "WEST VIRGINIA": "WV",
  WISCONSIN: "WI",
  WYOMING: "WY",
  "PUERTO RICO": "PR",
  GUAM: "GU",
  "VIRGIN ISLANDS": "VI",
  "AMERICAN SAMOA": "AS",
  "NORTHERN MARIANA ISLANDS": "MP",
};

const VALID_STATE_CODES = new Set(Object.values(US_STATE_NAMES_TO_CODE));

/**
 * Official USPS 3-digit ZIP prefix ranges mapped to state/territory codes.
 * Used for offline sanity checks (e.g., flagging 78701 entered with state "WA").
 */
const ZIP_PREFIX_RANGES: ReadonlyArray<readonly [number, number, string]> = [
  [6, 7, "PR"], [8, 8, "VI"], [9, 9, "PR"],
  [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"], [39, 49, "ME"],
  [50, 59, "VT"], [60, 69, "CT"], [70, 89, "NJ"],
  [100, 149, "NY"], [150, 196, "PA"], [197, 199, "DE"],
  [200, 200, "DC"], [201, 201, "VA"], [202, 205, "DC"], [206, 219, "MD"],
  [220, 246, "VA"], [247, 268, "WV"], [270, 289, "NC"], [290, 299, "SC"],
  [300, 319, "GA"], [320, 349, "FL"], [350, 369, "AL"], [370, 385, "TN"],
  [386, 397, "MS"], [398, 399, "GA"],
  [400, 427, "KY"], [430, 459, "OH"], [460, 479, "IN"], [480, 499, "MI"],
  [500, 528, "IA"], [530, 549, "WI"], [550, 567, "MN"], [570, 577, "SD"],
  [580, 588, "ND"], [590, 599, "MT"],
  [600, 629, "IL"], [630, 658, "MO"], [660, 679, "KS"], [680, 693, "NE"],
  [700, 714, "LA"], [716, 729, "AR"], [730, 731, "OK"], [733, 733, "TX"],
  [734, 749, "OK"], [750, 799, "TX"],
  [800, 816, "CO"], [820, 831, "WY"], [832, 838, "ID"], [840, 847, "UT"],
  [850, 865, "AZ"], [870, 884, "NM"], [885, 885, "TX"], [889, 898, "NV"],
  [900, 961, "CA"], [967, 968, "HI"], [969, 969, "GU"], [970, 979, "OR"],
  [980, 994, "WA"], [995, 999, "AK"],
];

function expectedStateForZip5(zip5: string): string | undefined {
  if (!/^\d{5}$/.test(zip5)) return undefined;
  const prefix = Number(zip5.slice(0, 3));
  for (const [lo, hi, st] of ZIP_PREFIX_RANGES) {
    if (prefix >= lo && prefix <= hi) return st;
  }
  return undefined;
}

/** USPS Publication 28 Appendix B: Directionals */
const DIRECTIONALS: Record<string, string> = {
  NORTH: "N", N: "N",
  SOUTH: "S", S: "S",
  EAST: "E", E: "E",
  WEST: "W", W: "W",
  NORTHEAST: "NE", NE: "NE",
  NORTHWEST: "NW", NW: "NW",
  SOUTHEAST: "SE", SE: "SE",
  SOUTHWEST: "SW", SW: "SW",
};

/** USPS Publication 28 Appendix C1: Common Street Suffix Abbreviations */
const STREET_SUFFIXES: Record<string, string> = {
  ALLEY: "ALY", ALY: "ALY",
  AVENUE: "AVE", AV: "AVE", AVE: "AVE", AVEN: "AVE",
  BOULEVARD: "BLVD", BLVD: "BLVD", BOUL: "BLVD",
  BYPASS: "BYP", BYP: "BYP",
  CAUSEWAY: "CSWY", CSWY: "CSWY",
  CENTER: "CTR", CTR: "CTR",
  CIRCLE: "CIR", CIR: "CIR", CIRC: "CIR",
  COURT: "CT", CT: "CT", CRT: "CT",
  COVE: "CV", CV: "CV",
  CREEK: "CRK", CRK: "CRK",
  CROSSING: "XING", XING: "XING",
  DRIVE: "DR", DR: "DR", DRV: "DR",
  EXPRESSWAY: "EXPY", EXPY: "EXPY",
  FREEWAY: "FWY", FWY: "FWY",
  GARDEN: "GDN", GDN: "GDN",
  GROVE: "GRV", GRV: "GRV",
  HEIGHTS: "HTS", HTS: "HTS",
  HIGHWAY: "HWY", HWY: "HWY",
  HILL: "HL", HL: "HL",
  HOLLOW: "HOLW", HOLW: "HOLW",
  JUNCTION: "JCT", JCT: "JCT",
  KNOLL: "KNL", KNL: "KNL",
  LANE: "LN", LN: "LN",
  LOOP: "LOOP",
  MANOR: "MNR", MNR: "MNR",
  MEADOW: "MDW", MDW: "MDW",
  MOUNT: "MT", MT: "MT",
  MOUNTAIN: "MTN", MTN: "MTN",
  PARK: "PARK",
  PARKWAY: "PKWY", PKWY: "PKWY", PKY: "PKWY",
  PASS: "PASS",
  PATH: "PATH",
  PIKE: "PIKE",
  PLACE: "PL", PL: "PL",
  PLAZA: "PLZ", PLZ: "PLZ",
  POINT: "PT", PT: "PT",
  RIDGE: "RDG", RDG: "RDG",
  ROAD: "RD", RD: "RD",
  ROUTE: "RTE", RTE: "RTE",
  ROW: "ROW",
  RUN: "RUN",
  SHORE: "SHR", SHR: "SHR",
  SPRING: "SPG", SPG: "SPG",
  SPRINGS: "SPGS", SPGS: "SPGS",
  SQUARE: "SQ", SQ: "SQ",
  STATION: "STA", STA: "STA",
  STREET: "ST", ST: "ST", STR: "ST",
  SUMMIT: "SMT", SMT: "SMT",
  TERRACE: "TER", TER: "TER", TERR: "TER",
  TRACE: "TRCE", TRCE: "TRCE",
  TRACK: "TRAK", TRAK: "TRAK",
  TRAIL: "TRL", TRL: "TRL",
  TURNPIKE: "TPKE", TPKE: "TPKE",
  VALLEY: "VLY", VLY: "VLY",
  VIEW: "VW", VW: "VW",
  VILLAGE: "VLG", VLG: "VLG",
  VISTA: "VIS", VIS: "VIS",
  WALK: "WALK",
  WAY: "WAY",
  WELLS: "WLS", WLS: "WLS",
};

/** USPS Publication 28 Appendix C2: Secondary Unit Designators */
const SECONDARY_UNITS: Record<string, string> = {
  APARTMENT: "APT", APT: "APT",
  BUILDING: "BLDG", BLDG: "BLDG",
  DEPARTMENT: "DEPT", DEPT: "DEPT",
  FLOOR: "FL", FL: "FL",
  LOT: "LOT",
  OFFICE: "OFC", OFC: "OFC",
  PENTHOUSE: "PH", PH: "PH",
  ROOM: "RM", RM: "RM",
  SPACE: "SPC", SPC: "SPC",
  SUITE: "STE", STE: "STE",
  TRAILER: "TRLR", TRLR: "TRLR",
  UNIT: "UNIT",
};

function cleanTokens(raw: string): string[] {
  return raw
    .toUpperCase()
    .replace(/[.,]/g, " ")
    .replace(/#\s*/g, "# ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Splits off a trailing USPS secondary unit designator (e.g. "APT 4B",
 * "SUITE 200", "# 12") from a street line and standardizes it.
 */
export function extractAndStandardizeUnit(rawStreet: string): {
  primaryTokens: string[];
  unitText: string;
} {
  const tokens = cleanTokens(rawStreet);
  if (tokens.length < 3) {
    return { primaryTokens: tokens, unitText: "" };
  }
  for (let i = 2; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === "#" && i + 1 < tokens.length) {
      return {
        primaryTokens: tokens.slice(0, i),
        unitText: `# ${tokens.slice(i + 1).join(" ")}`,
      };
    }
    const mapped = SECONDARY_UNITS[tok];
    if (mapped && i + 1 < tokens.length) {
      return {
        primaryTokens: tokens.slice(0, i),
        unitText: `${mapped} ${tokens.slice(i + 1).join(" ")}`,
      };
    }
  }
  return { primaryTokens: tokens, unitText: "" };
}

function standardizeStreetLine(rawStreet: string): string {
  const { primaryTokens, unitText } = extractAndStandardizeUnit(rawStreet);
  if (primaryTokens.length === 0) return "";

  const out = [...primaryTokens];
  let idx = 0;

  // Skip leading house number (e.g. 123, 123A, 123-45)
  if (/^\d+[A-Z0-9-]*$/.test(out[0])) {
    idx = 1;
  }

  // Handle trailing post-directional first (e.g. "123 MAIN ST NW")
  let suffixIdx = out.length - 1;
  if (suffixIdx > idx + 1 && DIRECTIONALS[out[suffixIdx]]) {
    out[suffixIdx] = DIRECTIONALS[out[suffixIdx]];
    suffixIdx -= 1;
  }

  // Standardize street suffix only when there is at least one street-name token before it
  if (suffixIdx > idx && STREET_SUFFIXES[out[suffixIdx]]) {
    out[suffixIdx] = STREET_SUFFIXES[out[suffixIdx]];
  }

  // Standardize pre-directional ONLY when at least one non-suffix street-name
  // token follows it (so "450 North Street" stays "450 NORTH ST", while
  // "123 North Main Street" becomes "123 N MAIN ST").
  const streetBodyEnd =
    suffixIdx > idx && STREET_SUFFIXES[primaryTokens[suffixIdx]] ? suffixIdx - 1 : suffixIdx;
  if (idx < streetBodyEnd && DIRECTIONALS[out[idx]]) {
    out[idx] = DIRECTIONALS[out[idx]];
  }

  const primary = out.join(" ");
  return unitText ? `${primary} ${unitText}` : primary;
}

/**
 * 100% offline USPS Publication 28 address standardizer and validator.
 * Zero network calls, zero PII egress.
 */
export function standardizeUsAddressOffline(
  input: UsAddressInput,
): OfflineAddressValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const rawStreet = (input.street ?? "").trim();
  const rawCity = (input.city ?? "").trim();
  const rawState = (input.state ?? "").trim();
  const rawZip = (input.zip ?? "").trim();

  const street = rawStreet ? standardizeStreetLine(rawStreet) : "";
  const city = rawCity
    ? rawCity.toUpperCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim()
    : "";

  let state = rawState.toUpperCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (state && US_STATE_NAMES_TO_CODE[state]) {
    state = US_STATE_NAMES_TO_CODE[state];
  }
  if (state && !VALID_STATE_CODES.has(state)) {
    errors.push(`Unrecognized US state or territory code: "${rawState}".`);
  }

  let zip = rawZip.replace(/\s+/g, "");
  if (zip) {
    if (/^\d{9}$/.test(zip)) {
      zip = `${zip.slice(0, 5)}-${zip.slice(5)}`;
    }
    if (!/^\d{5}(-\d{4})?$/.test(zip)) {
      errors.push(`ZIP code "${rawZip}" must be 5 digits (e.g. 98101) or ZIP+4 (e.g. 98101-1234).`);
    } else if (state && VALID_STATE_CODES.has(state)) {
      const expectedState = expectedStateForZip5(zip.slice(0, 5));
      if (expectedState && expectedState !== state) {
        warnings.push(
          `ZIP ${zip.slice(0, 5)} belongs to ${expectedState}, which conflicts with state "${state}".`,
        );
      }
    }
  }

  if (!street && !city && !state && !zip) {
    errors.push("Enter at least a street, city, state, or ZIP code to validate.");
  }

  const normalized: NormalizedUsAddress = {
    street,
    city,
    state,
    zip,
    country: "US",
  };

  const changed =
    normalized.street !== rawStreet ||
    normalized.city !== rawCity ||
    normalized.state !== rawState ||
    normalized.zip !== rawZip;

  return {
    normalized,
    changed,
    warnings,
    errors,
    source: "offline_usps_pub28",
  };
}

interface CensusApiResponse {
  result?: {
    addressMatches?: Array<{
      matchedAddress?: string;
      addressComponents?: {
        fromAddress?: string;
        preDirection?: string;
        preQualifier?: string;
        preType?: string;
        streetName?: string;
        suffixType?: string;
        suffixDirection?: string;
        postDirection?: string;
        city?: string;
        state?: string;
        zip?: string;
      };
    }>;
  };
}

const CENSUS_GEOCODER_ENDPOINT =
  "https://geocoding.geo.census.gov/geocoder/locations/address";

/**
 * Explicit opt-in verification against the free, keyless federal US Census
 * Bureau Geocoder (MAF/TIGER). Preserves any secondary apartment/suite number
 * from the caller's input since Census interpolates street ranges without units.
 */
export async function verifyAddressWithCensus(
  input: UsAddressInput,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<CensusVerificationResult> {
  const offline = standardizeUsAddressOffline(input);
  const { primaryTokens, unitText } = extractAndStandardizeUnit(offline.normalized.street);
  const primaryStreet = primaryTokens.join(" ");

  if (!primaryStreet || (!offline.normalized.zip && (!offline.normalized.city || !offline.normalized.state))) {
    return {
      matched: false,
      suggestions: [],
      message: "Enter a street address plus either a 5-digit ZIP or city + state to verify with US Census.",
      source: "us_census_geocoder",
    };
  }

  const params = new URLSearchParams({
    street: primaryStreet,
    benchmark: "Public_AR_Current",
    format: "json",
  });
  if (offline.normalized.city) params.set("city", offline.normalized.city);
  if (offline.normalized.state) params.set("state", offline.normalized.state);
  if (offline.normalized.zip) params.set("zip", offline.normalized.zip.slice(0, 5));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${CENSUS_GEOCODER_ENDPOINT}?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "Abrogare/0.1 (local address verification)",
      },
    });
    if (!res.ok) {
      return {
        matched: false,
        suggestions: [],
        message: `US Census Geocoder returned HTTP ${res.status}. You can still save the standardized address.`,
        source: "us_census_geocoder",
      };
    }

    const data = (await res.json()) as CensusApiResponse;
    const matches = data?.result?.addressMatches ?? [];
    if (matches.length === 0) {
      return {
        matched: false,
        suggestions: [],
        message:
          "No exact match found in US Census MAF/TIGER (new developments or PO boxes may not appear). You can keep your standardized address.",
        source: "us_census_geocoder",
      };
    }

    // Preserve the house number the user typed (Census `fromAddress` is the
    // block range start, whereas `matchedAddress` starts with the matched house number).
    const suggestions: CensusAddressSuggestion[] = matches.slice(0, 3).map((m) => {
      const comp = m.addressComponents ?? {};
      const matchedParts = (m.matchedAddress ?? "").split(",").map((p) => p.trim());
      const baseStreet =
        matchedParts[0] ||
        [
          comp.fromAddress,
          comp.preDirection,
          comp.preQualifier,
          comp.preType,
          comp.streetName,
          comp.suffixType,
          comp.postDirection || comp.suffixDirection,
        ]
          .filter(Boolean)
          .join(" ");

      const street = unitText ? `${baseStreet} ${unitText}` : baseStreet;
      const city = (comp.city || matchedParts[1] || offline.normalized.city).toUpperCase();
      const state = (comp.state || matchedParts[2] || offline.normalized.state).toUpperCase();
      const zip = comp.zip || matchedParts[3] || offline.normalized.zip;

      return {
        matchedAddress: m.matchedAddress || `${street}, ${city}, ${state} ${zip}`,
        address: { street, city, state, zip, country: "US" },
        source: "us_census_geocoder",
      };
    });

    return {
      matched: true,
      suggestions,
      message: `Verified against US Census Bureau MAF/TIGER (${suggestions.length} official match${suggestions.length === 1 ? "" : "es"}).`,
      source: "us_census_geocoder",
    };
  } catch {
    return {
      matched: false,
      suggestions: [],
      message: "Could not reach US Census Geocoder (timeout or network error). Offline USPS Pub 28 standardization is still available.",
      source: "us_census_geocoder",
    };
  } finally {
    clearTimeout(timer);
  }
}
