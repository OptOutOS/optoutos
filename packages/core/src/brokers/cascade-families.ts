import type {
  BrokerPriorityTier,
  RegistryJurisdiction,
  TexasDisclosures,
  TierBBrokerDisclosures,
  TierBContactKind,
  TierBRegulatedFlags,
  TierBSkipRecommendation,
} from "./catalog-schema.js";

/**
 * Clean-room, independently verified parent-company cascade families.
 *
 * Authored strictly from primary corporate privacy portals, public regulatory
 * disclosures, and Abrogare's own Tier A `sharedPortalFamily` metadata.
 * Zero data derived from CC BY-NC-SA or commercial third-party lists.
 */
export interface CascadeFamilyDefinition {
  id: string;
  name: string;
  /** Root domains (lowercase, without leading www.) owned by this family. */
  domains: readonly string[];
  /** Compact alphanumeric legal/DBA name needles (lowercase, length >= 5). */
  nameNeedles: readonly string[];
  /** Whether this family is a high-impact consumer people-search or core data hub. */
  isCriticalHub: boolean;
}

export const CASCADE_FAMILIES: readonly CascadeFamilyDefinition[] = [
  {
    id: "peopleconnect",
    name: "PeopleConnect (Intelius / TruthFinder / Instant Checkmate)",
    domains: [
      "peopleconnect.us",
      "intelius.com",
      "truthfinder.com",
      "instantcheckmate.com",
      "ussearch.com",
      "classmates.com",
      "zabasearch.com",
      "addresses.com",
      "anywho.com",
      "peoplelookup.com",
      "publicrecords.com",
      "privateeye.com",
      "idtrue.com",
    ],
    nameNeedles: ["peopleconnect", "intelius", "truthfinder", "instantcheckmate", "ussearch"],
    isCriticalHub: true,
  },
  {
    id: "beenverified",
    name: "BeenVerified / The Control Group",
    domains: [
      "beenverified.com",
      "peoplelooker.com",
      "ownerly.com",
      "neighborwho.com",
      "numberguru.com",
      "peoplewhiz.com",
      "bumper.com",
      "thecontrolgroup.com",
    ],
    nameNeedles: ["beenverified", "peoplelooker", "ownerly", "neighborwho", "numberguru", "thecontrolgroup"],
    isCriticalHub: true,
  },
  {
    id: "peoplefinders",
    name: "PeopleFinders / Confi-Chek",
    domains: [
      "peoplefinders.com",
      "advancedbackgroundchecks.com",
      "usphonebook.com",
      "publicrecordsnow.com",
      "confichek.com",
    ],
    nameNeedles: ["peoplefinders", "confichek", "advancedbackgroundchecks", "usphonebook", "publicrecordsnow"],
    isCriticalHub: true,
  },
  {
    id: "lexisnexis",
    name: "LexisNexis / RELX",
    domains: ["lexisnexis.com", "accurint.com", "relx.com"],
    nameNeedles: ["lexisnexis", "accurint"],
    isCriticalHub: true,
  },
  {
    id: "transunion",
    name: "TransUnion / Neustar / TLOxp",
    domains: ["transunion.com", "tlo.com", "home.neustar", "neustar.biz", "sontiq.com"],
    nameNeedles: ["transunion", "neustar"],
    isCriticalHub: true,
  },
  {
    id: "experian",
    name: "Experian",
    domains: ["experian.com", "tapad.com"],
    nameNeedles: ["experian"],
    isCriticalHub: true,
  },
  {
    id: "equifax",
    name: "Equifax",
    domains: ["equifax.com", "kount.com"],
    nameNeedles: ["equifax"],
    isCriticalHub: true,
  },
  {
    id: "acxiom",
    name: "Acxiom / IPG",
    domains: ["acxiom.com", "kinesso.com"],
    nameNeedles: ["acxiom", "kinesso"],
    isCriticalHub: true,
  },
  {
    id: "epsilon",
    name: "Epsilon / Publicis",
    domains: ["epsilon.com", "conversantmedia.com"],
    nameNeedles: ["epsilondata", "epsilonabacus", "conversant"],
    isCriticalHub: true,
  },
  {
    id: "liveramp",
    name: "LiveRamp",
    domains: ["liveramp.com"],
    nameNeedles: ["liveramp"],
    isCriticalHub: true,
  },
  {
    id: "corelogic",
    name: "CoreLogic / Cotality",
    domains: ["corelogic.com", "cotality.com"],
    nameNeedles: ["corelogic", "cotality"],
    isCriticalHub: true,
  },
  {
    id: "spokeo",
    name: "Spokeo",
    domains: ["spokeo.com"],
    nameNeedles: ["spokeo"],
    isCriticalHub: true,
  },
  {
    id: "whitepages",
    name: "Whitepages",
    domains: ["whitepages.com", "411.com"],
    nameNeedles: ["whitepages"],
    isCriticalHub: true,
  },
  {
    id: "thomsonreuters",
    name: "Thomson Reuters",
    domains: ["thomsonreuters.com"],
    nameNeedles: ["thomsonreuters"],
    isCriticalHub: true,
  },
  {
    id: "dunandbradstreet",
    name: "Dun & Bradstreet",
    domains: ["dnb.com"],
    nameNeedles: ["dunandbradstreet", "dunbradstreet"],
    isCriticalHub: true,
  },
  {
    id: "dataaxle",
    name: "Data Axle (Infogroup)",
    domains: ["data-axle.com", "infogroup.com", "infousa.com"],
    nameNeedles: ["dataaxle", "infogroup", "infousa"],
    isCriticalHub: true,
  },
  {
    id: "oracle",
    name: "Oracle Data Cloud",
    domains: ["oracle.com", "bluekai.com", "datalogix.com"],
    nameNeedles: ["oracleamerica", "oracledata", "bluekai", "datalogix"],
    isCriticalHub: true,
  },
  {
    id: "verisk",
    name: "Verisk Analytics",
    domains: ["verisk.com", "jornaya.com"],
    nameNeedles: ["verisk", "jornaya"],
    isCriticalHub: false,
  },
  {
    id: "peekyou",
    name: "PeekYou",
    domains: ["peekyou.com"],
    nameNeedles: ["peekyou"],
    isCriticalHub: true,
  },
  {
    id: "zoominfo",
    name: "ZoomInfo",
    domains: ["zoominfo.com", "discoverorg.com"],
    nameNeedles: ["zoominfo", "discoverorg"],
    isCriticalHub: true,
  },
];

function extractRegistrableHost(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function compactAlnum(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Matches a broker entry to a verified clean-room Parent-Company Cascade Family
 * by exact registrable domain match or compact legal/DBA name match.
 */
export function matchCascadeFamily(input: {
  name: string;
  dba: readonly string[];
  websites: readonly string[];
  privacyUrl?: string;
}): CascadeFamilyDefinition | null {
  const hosts = new Set<string>();
  for (const url of [...input.websites, ...(input.privacyUrl ? [input.privacyUrl] : [])]) {
    const host = extractRegistrableHost(url);
    if (host) hosts.add(host);
  }

  for (const family of CASCADE_FAMILIES) {
    for (const host of hosts) {
      if (family.domains.some((dom) => host === dom || host.endsWith(`.${dom}`))) {
        return family;
      }
    }
  }

  const compactNames = [input.name, ...input.dba].map(compactAlnum).filter((n) => n.length >= 4);
  for (const family of CASCADE_FAMILIES) {
    for (const compact of compactNames) {
      if (family.nameNeedles.some((needle) => compact.includes(needle))) {
        return family;
      }
    }
  }

  return null;
}

export interface PriorityAndTagsInput {
  registries: readonly RegistryJurisdiction[];
  disclosures: TierBBrokerDisclosures;
  regulated: TierBRegulatedFlags;
  txDisclosures?: TexasDisclosures;
  tierAAdapterIds: readonly string[];
  contactKind: TierBContactKind;
  skipRecommendation?: TierBSkipRecommendation;
  cascadeFamily: CascadeFamilyDefinition | null;
}

/**
 * Deterministic clean-room priority tier and risk-tag classifier derived solely
 * from official statutory disclosures, Tier A coverage, and verified cascade hubs.
 */
export function classifyPriorityAndTags(input: PriorityAndTagsInput): {
  priorityTier: BrokerPriorityTier;
  tags: string[];
} {
  const tags: string[] = [];

  if (input.registries.length >= 2) tags.push("multi_state");
  if (input.tierAAdapterIds.length > 0) tags.push("people_search");
  if (input.cascadeFamily) tags.push("cascade_hub");
  if ((input.txDisclosures?.securityBreaches ?? 0) > 0) tags.push("tx_breach_reported");
  if (input.disclosures.minors || input.txDisclosures?.dataOfKnownChild) tags.push("child_data");
  if (input.disclosures.sharedGenAiDeveloper) tags.push("genai_sharing");
  if (input.disclosures.preciseGeolocation) tags.push("geolocation");
  if (input.disclosures.sharedLawEnforcementNoSubpoena) tags.push("law_enforcement_no_subpoena");
  if (input.disclosures.biometrics) tags.push("biometrics");
  if (input.disclosures.govIds) tags.push("gov_ids");
  if (input.disclosures.reproductiveHealth) tags.push("reproductive_health");
  if (input.disclosures.sharedForeignActor) tags.push("foreign_actor_sharing");
  if (input.skipRecommendation === "asks_too_much") tags.push("id_verification_risk");
  if (input.skipRecommendation === "regulated_exempt") tags.push("regulated_exempt");

  const hasHighRiskDisclosure =
    input.disclosures.preciseGeolocation ||
    input.disclosures.biometrics ||
    input.disclosures.govIds ||
    input.disclosures.reproductiveHealth ||
    input.disclosures.sharedLawEnforcementNoSubpoena ||
    input.disclosures.sharedGenAiDeveloper ||
    input.disclosures.sharedForeignActor;

  let priorityTier: BrokerPriorityTier;
  if (
    input.tierAAdapterIds.length > 0 ||
    input.cascadeFamily?.isCriticalHub ||
    (input.txDisclosures?.securityBreaches ?? 0) > 0 ||
    input.disclosures.minors ||
    input.txDisclosures?.dataOfKnownChild
  ) {
    priorityTier = "critical";
  } else if (
    (input.registries.length >= 2 && hasHighRiskDisclosure) ||
    (input.registries.length >= 3 && input.skipRecommendation !== "regulated_exempt")
  ) {
    priorityTier = "high";
  } else if (
    input.skipRecommendation === "regulated_exempt" ||
    input.contactKind === "directory_only"
  ) {
    priorityTier = "low";
  } else {
    priorityTier = "standard";
  }

  return { priorityTier, tags };
}
