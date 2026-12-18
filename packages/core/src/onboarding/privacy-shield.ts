import type { Household, PersonRecord, PrivacyShieldEntry } from "../people/types.js";

export type PrivacyShieldCategory =
  | "credit_freeze"
  | "search_deindexing"
  | "biometric_optout"
  | "prescreened_offers"
  | "telemarketing_mail"
  | "ad_networks"
  | "specialty_bureaus"
  | "government_portals"
  | "special_protections";

export type PrivacyShieldCost = "free" | "nominal_fee";

export interface PrivacyShieldModule {
  id: string;
  category: PrivacyShieldCategory;
  title: string;
  summary: string;
  officialUrl: string;
  estimatedMinutes: number;
  cost: PrivacyShieldCost;
  /** Required explanation when cost === "nominal_fee" (e.g., ANA DMAchoice). */
  costNote?: string;
  /** Optional inline safety warning (e.g., ID redaction/watermarking for biometric portals). */
  cautionNote?: string;
  /** Optional US state scope (e.g. "CA" for California DROP). */
  stateScope?: string;
  recommendedReviewDays?: number;
}

export interface PrivacyShieldModuleWithStatus extends PrivacyShieldModule {
  completed: boolean;
  completedAt: string | null;
  notes: string | null;
  nextReviewAt: string | null;
}

export interface PrivacyShieldSummary {
  totalModules: number;
  completedCount: number;
  completionPct: number;
  modules: PrivacyShieldModuleWithStatus[];
}

/**
 * Clean-room curated catalog of official, free, HTTPS-only non-broker privacy
 * defenses that complement people-search data broker removals.
 */
export const PRIVACY_SHIELD_MODULES: readonly PrivacyShieldModule[] = [
  {
    id: "freeze-equifax",
    category: "credit_freeze",
    title: "Equifax Credit Security Freeze",
    summary:
      "Freeze your Equifax credit file for free under federal law (15 U.S.C. § 1681c-1) to block unauthorized new-account credit inquiries.",
    officialUrl: "https://www.equifax.com/personal/credit-report-services/credit-freeze/",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "freeze-experian",
    category: "credit_freeze",
    title: "Experian Credit Security Freeze",
    summary:
      "Place a free federal security freeze on your Experian credit file and save your PIN/account recovery details in your password manager.",
    officialUrl: "https://www.experian.com/freeze/center.html",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "freeze-transunion",
    category: "credit_freeze",
    title: "TransUnion Credit Security Freeze",
    summary:
      "Place a free federal security freeze on your TransUnion credit file (distinct from paid 'Credit Lock' upsells).",
    officialUrl: "https://www.transunion.com/credit-freeze",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "freeze-innovis",
    category: "credit_freeze",
    title: "Innovis Credit Security Freeze",
    summary:
      "Freeze the fourth US consumer credit bureau (Innovis), often missed by basic checklists.",
    officialUrl: "https://www.innovis.com/personal/securityFreeze",
    estimatedMinutes: 4,
    cost: "free",
  },
  {
    id: "freeze-chexsystems",
    category: "credit_freeze",
    title: "ChexSystems Banking Security Freeze",
    summary:
      "Freeze your ChexSystems deposit-account consumer file to prevent fraudulent checking and savings accounts.",
    officialUrl: "https://www.chexsystems.com/security-freeze/place-freeze",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "optout-prescreen",
    category: "prescreened_offers",
    title: "OptOutPrescreen (Credit & Insurance Offers)",
    summary:
      "Official joint consumer bureau portal to stop firm credit card and insurance mailings for 5 years (online) or permanently (mail).",
    officialUrl: "https://www.optoutprescreen.com/",
    estimatedMinutes: 3,
    cost: "free",
    recommendedReviewDays: 1825,
  },
  {
    id: "ftc-do-not-call",
    category: "telemarketing_mail",
    title: "FTC National Do Not Call Registry",
    summary:
      "Register household phone numbers with the official US FTC National Do Not Call Registry (never expires once verified).",
    officialUrl: "https://www.donotcall.gov/",
    estimatedMinutes: 2,
    cost: "free",
  },
  {
    id: "lexisnexis-optout",
    category: "specialty_bureaus",
    title: "LexisNexis Consumer Opt-Out & Suppression",
    summary:
      "Submit a consumer suppression / state privacy opt-out directly to LexisNexis Risk Solutions (major aggregator feeding insurers and background sites).",
    officialUrl: "https://optout.lexisnexis.com/",
    estimatedMinutes: 6,
    cost: "free",
    recommendedReviewDays: 365,
  },
  {
    id: "california-drop",
    category: "government_portals",
    title: "California Delete Act DROP Portal",
    summary:
      "California residents can file a single statutory deletion request covering all registered California data brokers via the CPPA DROP platform.",
    officialUrl: "https://consumer.drop.privacy.ca.gov/",
    estimatedMinutes: 5,
    cost: "free",
    stateScope: "CA",
    recommendedReviewDays: 180,
  },
  {
    id: "ftc-identitytheft-playbook",
    category: "government_portals",
    title: "FTC IdentityTheft.gov Recovery Bookmark",
    summary:
      "Bookmark the official US FTC identity theft reporting and recovery-plan portal for immediate action if a breach or fraudulent account occurs.",
    officialUrl: "https://www.identitytheft.gov/",
    estimatedMinutes: 2,
    cost: "free",
  },
  // Search-Engine De-Indexing & Maps Blurring (3)
  {
    id: "google-results-about-you",
    category: "search_deindexing",
    title: "Google 'Results About You' De-Indexing",
    summary:
      "Monitors and removes Google Search results exposing your personal phone number, home address, or email address directly from search listings.",
    officialUrl: "https://myactivity.google.com/results-about-you",
    estimatedMinutes: 5,
    cost: "free",
    recommendedReviewDays: 180,
  },
  {
    id: "google-maps-street-view-blur",
    category: "search_deindexing",
    title: "Google Maps Street View Home Blurring",
    summary:
      "Permanently blurs imagery of your residence, vehicles, and license plates on Google Street View (open Street View -> Report a problem -> My home).",
    officialUrl: "https://support.google.com/maps/answer/7011973",
    estimatedMinutes: 4,
    cost: "free",
  },
  {
    id: "bing-content-removal",
    category: "search_deindexing",
    title: "Microsoft Bing Personal Info & Cache Removal",
    summary:
      "Purges outdated cached data-broker profile pages and exposed personal contact details from Microsoft Bing search results.",
    officialUrl: "https://www.bing.com/webmasters/tools/contentremovalform",
    estimatedMinutes: 5,
    cost: "free",
  },
  // Biometric & Face-Search Opt-Outs (2)
  {
    id: "pimeyes-optout",
    category: "biometric_optout",
    title: "PimEyes Face-Search Opt-Out",
    summary:
      "Suppresses your facial biometric embeddings from public PimEyes reverse-face searches.",
    cautionNote:
      "ID verification required: redact/black out your ID number, home address, signature, and barcode, and watermark the image 'FOR PIMEYES OPT-OUT ONLY' before uploading.",
    officialUrl: "https://pimeyes.com/en/opt-out-request-form",
    estimatedMinutes: 8,
    cost: "free",
  },
  {
    id: "facecheck-optout",
    category: "biometric_optout",
    title: "FaceCheck.ID Biometric Photo Removal",
    summary:
      "Removes indexed photos of your face from FaceCheck.ID reverse-image search results.",
    cautionNote:
      "Strip EXIF metadata and upload only a tight face crop. If ID review is requested, redact all document numbers/addresses and watermark the copy before submission.",
    officialUrl: "https://facecheck.id/Face-Search/RemoveMyPhotos",
    estimatedMinutes: 6,
    cost: "free",
  },
  // Direct Mail & Ad-Network Opt-Outs (4)
  {
    id: "catalogchoice-optout",
    category: "telemarketing_mail",
    title: "CatalogChoice Free Direct Mail Opt-Out",
    summary:
      "Nonprofit service to stop unsolicited paper catalogs, commercial mailers, and promotional flyers sent to your residence.",
    officialUrl: "https://www.catalogchoice.org/",
    estimatedMinutes: 5,
    cost: "free",
  },
  {
    id: "valpak-optout",
    category: "telemarketing_mail",
    title: "Valpak Envelope Address Removal",
    summary:
      "Removes your physical household address from recurring Valpak coupon envelope mailings.",
    officialUrl: "https://www.valpak.com/remove-address",
    estimatedMinutes: 2,
    cost: "free",
  },
  {
    id: "dmachoice-mail-optout",
    category: "telemarketing_mail",
    title: "ANA DMAchoice Direct Mail Preference",
    summary:
      "Industry-wide direct mail preference service covering ANA member marketers across catalog, credit, and magazine lists.",
    officialUrl: "https://www.dmachoice.org/",
    estimatedMinutes: 5,
    cost: "nominal_fee",
    costNote: "$6 / 10 years (ANA verification fee)",
    recommendedReviewDays: 3650,
  },
  {
    id: "daa-aboutads-optout",
    category: "ad_networks",
    title: "DAA WebChoices Behavioral Ad Opt-Out",
    summary:
      "Opts your browser out of participating Digital Advertising Alliance cross-site interest-based ad networks (pair with Global Privacy Control).",
    officialUrl: "https://optout.aboutads.info/",
    estimatedMinutes: 3,
    cost: "free",
    recommendedReviewDays: 365,
  },
  // Special-Circumstance Protections (3)
  {
    id: "healthcare-npi-privacy",
    category: "special_protections",
    title: "Healthcare Clinician NPI & Directory Privacy",
    summary:
      "Replaces home addresses in the public federal CMS NPPES NPI registry (which feeds OpenNPI, Doximity, and people-search scrapers) with a practice or business address.",
    cautionNote:
      "Never put your residential street address in CMS NPPES — federal NPI files are public-domain feeds continuously scraped by data brokers.",
    officialUrl: "https://nppes.cms.hhs.gov/",
    estimatedMinutes: 10,
    cost: "free",
  },
  {
    id: "state-acp-directory",
    category: "special_protections",
    title: "State Address Confidentiality Programs (ACP)",
    summary:
      "NNEDV directory of state Safe-at-Home / ACP mail-forwarding programs shielding survivors' home addresses from voter, DMV, and public records.",
    officialUrl: "https://www.techsafety.org/address-confidentiality-programs",
    estimatedMinutes: 10,
    cost: "free",
  },
  {
    id: "minor-credit-freeze-guide",
    category: "special_protections",
    title: "Protected Consumer (Minor / Incapacitated Adult) Credit Freeze",
    summary:
      "Free federal security freeze under 15 U.S.C. § 1681c-1(j) for minors under 16 or protected adults — use Abrogare's local letter generator to prepare bureau packets.",
    officialUrl: "https://consumer.ftc.gov/articles/credit-freezes-and-fraud-alerts",
    estimatedMinutes: 15,
    cost: "free",
  },
];

export type ProtectedConsumerBureauId = "equifax" | "experian" | "transunion" | "innovis";

interface BureauMailingInfo {
  readonly id: ProtectedConsumerBureauId;
  readonly name: string;
  readonly mailingAddress: string;
}

export const PROTECTED_CONSUMER_BUREAUS: Readonly<
  Record<ProtectedConsumerBureauId, BureauMailingInfo>
> = {
  equifax: {
    id: "equifax",
    name: "Equifax Information Services LLC",
    mailingAddress: "Equifax Information Services LLC\nP.O. Box 105788\nAtlanta, GA 30348-5788",
  },
  experian: {
    id: "experian",
    name: "Experian Security Freeze",
    mailingAddress: "Experian Security Freeze\nP.O. Box 9554\nAllen, TX 75013",
  },
  transunion: {
    id: "transunion",
    name: "TransUnion Protected Consumer Freeze",
    mailingAddress: "TransUnion\nP.O. Box 380\nWoodlyn, PA 19094",
  },
  innovis: {
    id: "innovis",
    name: "Innovis Consumer Assistance",
    mailingAddress: "Innovis Consumer Assistance\nP.O. Box 530086\nAtlanta, GA 30353-0086",
  },
};

export interface ProtectedConsumerFreezeLetter {
  bureauId: ProtectedConsumerBureauId;
  bureauName: string;
  mailingAddress: string;
  subject: string;
  body: string;
  generatedAt: string;
}

function sanitizeLetterLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/**
 * Generates a vault-local federal Protected Consumer Security Freeze request
 * letter under 15 U.S.C. § 1681c-1(j) (Fair Credit Reporting Act) for a
 * household member marked as "minor_child" or "authorized_adult".
 * Fails closed for "self" profiles or unsupported bureau IDs.
 */
export function generateProtectedConsumerFreezeLetter(input: {
  person: PersonRecord;
  bureau: ProtectedConsumerBureauId;
  representativeName?: string;
  now?: Date;
}): ProtectedConsumerFreezeLetter {
  const role = input.person.authorizationRole ?? "self";
  if (role !== "minor_child" && role !== "authorized_adult") {
    throw new Error(
      `Protected consumer freeze letters require authorizationRole "minor_child" or "authorized_adult" (got "${role}").`,
    );
  }
  const bureauInfo = PROTECTED_CONSUMER_BUREAUS[input.bureau];
  if (!bureauInfo) {
    throw new Error(`Unsupported credit bureau "${String(input.bureau)}".`);
  }

  const now = input.now ?? new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const protectedName = sanitizeLetterLine(
    [input.person.firstName, input.person.middleName, input.person.lastName]
      .filter(Boolean)
      .join(" "),
  );
  const repName = sanitizeLetterLine(
    input.representativeName ||
      input.person.authorizedAgentName ||
      "[Parent / Legal Guardian / Representative Full Name]",
  );
  const roleLabel =
    role === "minor_child"
      ? "parent or legal guardian of a minor under age 16"
      : "authorized representative / legal guardian of a protected incapacitated adult";
  const primaryAddr = input.person.addresses?.[0];
  const addrLine = primaryAddr
    ? sanitizeLetterLine(
        [primaryAddr.street, primaryAddr.city, primaryAddr.state, primaryAddr.zip]
          .filter(Boolean)
          .join(", "),
      )
    : "[Current Residential Street Address, City, State, ZIP]";
  const dobLine = input.person.dateOfBirth
    ? sanitizeLetterLine(input.person.dateOfBirth)
    : "[Protected Consumer Date of Birth: YYYY-MM-DD]";

  const subject = `Request for Protected Consumer Security Freeze (15 U.S.C. § 1681c-1(j)) — ${protectedName}`;
  const body = [
    `Date: ${dateStr}`,
    "",
    bureauInfo.mailingAddress,
    "",
    `RE: ${subject}`,
    "",
    "To Whom It May Concern:",
    "",
    `Pursuant to the federal Fair Credit Reporting Act, 15 U.S.C. § 1681c-1(j), I am writing as the ${roleLabel} to request that ${bureauInfo.name} immediately place a free Protected Consumer Security Freeze on the credit file (or create and freeze a protected record if none exists) for the following protected consumer:`,
    "",
    `  Protected Consumer Full Name: ${protectedName}`,
    `  Date of Birth:                ${dobLine}`,
    `  Current Residential Address:  ${addrLine}`,
    `  Social Security Number:       [Write SSN manually on printed copy only — not stored by Abrogare]`,
    "",
    `  Representative Full Name:     ${repName}`,
    `  Representative Contact Email: ${sanitizeLetterLine(input.person.authorizedAgentEmail || input.person.emails?.[0] || "[Representative Email]")}`,
    "",
    "Enclosed with this mailed request (attach copies before mailing):",
    "  1. Sufficient Proof of Authority (e.g., certified birth certificate, court order, guardianship letters, or valid power of attorney).",
    "  2. Sufficient Proof of Identity for the Representative (copy of government-issued ID and current utility bill/statement showing address).",
    "  3. Sufficient Proof of Identity for the Protected Consumer (copy of Social Security card and/or birth certificate).",
    "",
    "Please send written confirmation that the Protected Consumer Security Freeze has been placed, along with instructions and any unique personal identification number (PIN) or record identifier required to manage the freeze in the future.",
    "",
    "Sincerely,",
    "",
    "________________________________________",
    repName,
    `Date: ${dateStr}`,
    "",
  ].join("\n");

  return {
    bureauId: bureauInfo.id,
    bureauName: bureauInfo.name,
    mailingAddress: bureauInfo.mailingAddress,
    subject,
    body,
    generatedAt: now.toISOString(),
  };
}

const MODULE_BY_ID = new Map<string, PrivacyShieldModule>(
  PRIVACY_SHIELD_MODULES.map((m) => [m.id, m]),
);

export function getPrivacyShieldModule(moduleId: string): PrivacyShieldModule | undefined {
  return MODULE_BY_ID.get(moduleId);
}

export function summarizePrivacyShield(
  household: Household,
  options?: { includeOutOfState?: boolean },
): PrivacyShieldSummary {
  const hasCaliforniaResident = household.people.some((person) =>
    person.addresses.some((addr) => addr.state.trim().toUpperCase() === "CA"),
  );
  const includeOutOfState = options?.includeOutOfState ?? false;
  const progress = household.privacyShieldProgress ?? {};

  const applicable = PRIVACY_SHIELD_MODULES.filter(
    (mod) =>
      includeOutOfState ||
      !mod.stateScope ||
      (mod.stateScope === "CA" && hasCaliforniaResident),
  );

  const modules: PrivacyShieldModuleWithStatus[] = applicable.map((mod) => {
    const entry = progress[mod.id];
    return {
      ...mod,
      completed: Boolean(entry),
      completedAt: entry?.completedAt ?? null,
      notes: entry?.notes ?? null,
      nextReviewAt: entry?.nextReviewAt ?? null,
    };
  });

  const completedCount = modules.filter((m) => m.completed).length;
  const totalModules = modules.length;
  const completionPct =
    totalModules === 0 ? 100 : Math.round((completedCount / totalModules) * 100);

  return {
    totalModules,
    completedCount,
    completionPct,
    modules,
  };
}

export function setPrivacyShieldModuleStatus(
  household: Household,
  moduleId: string,
  input: { completed: boolean; notes?: string; now?: Date },
): PrivacyShieldEntry | null {
  const mod = getPrivacyShieldModule(moduleId);
  if (!mod) {
    throw new Error(`Unknown Privacy Shield module: ${moduleId}`);
  }
  const progress = { ...(household.privacyShieldProgress ?? {}) };
  if (!input.completed) {
    delete progress[moduleId];
    household.privacyShieldProgress = progress;
    return null;
  }

  const now = input.now ?? new Date();
  const nextReviewAt = mod.recommendedReviewDays
    ? new Date(now.getTime() + mod.recommendedReviewDays * 86_400_000).toISOString()
    : undefined;

  const entry: PrivacyShieldEntry = {
    completedAt: now.toISOString(),
    ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 240) } : {}),
    ...(nextReviewAt ? { nextReviewAt } : {}),
  };
  progress[moduleId] = entry;
  household.privacyShieldProgress = progress;
  return entry;
}
