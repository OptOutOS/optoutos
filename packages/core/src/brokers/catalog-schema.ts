import { z } from "zod";

export const REGISTRY_JURISDICTIONS = ["ca", "tx", "or", "vt"] as const;
export type RegistryJurisdiction = (typeof REGISTRY_JURISDICTIONS)[number];
export const RegistryJurisdictionSchema = z.enum(REGISTRY_JURISDICTIONS);

export const BROKER_PRIORITY_TIERS = ["critical", "high", "standard", "low"] as const;
export type BrokerPriorityTier = (typeof BROKER_PRIORITY_TIERS)[number];
export const BrokerPriorityTierSchema = z.enum(BROKER_PRIORITY_TIERS);

export const TIER_B_CONTACT_KINDS = ["role_email", "privacy_portal", "directory_only"] as const;
export type TierBContactKind = (typeof TIER_B_CONTACT_KINDS)[number];
export const TierBContactKindSchema = z.enum(TIER_B_CONTACT_KINDS);

export const RegistryIdsSchema = z.object({
  ca: z.string().min(1).max(64).optional(),
  tx: z.string().min(1).max(64).optional(),
  or: z.string().min(1).max(64).optional(),
  vt: z.string().min(1).max(64).optional(),
});
export type RegistryIds = z.infer<typeof RegistryIdsSchema>;

export const TexasDisclosuresSchema = z.object({
  dataOfKnownChild: z.boolean().default(false),
  purchaserCredentialing: z.boolean().default(false),
  securityBreaches: z.number().int().nonnegative().default(0),
  submittedOn: z.string().max(64).optional(),
});
export type TexasDisclosures = z.infer<typeof TexasDisclosuresSchema>;

export const OregonRegistrationSchema = z.object({
  licenseNumber: z.string().min(1).max(32),
  startDate: z.string().max(32).optional(),
  renewalDate: z.string().max(32).optional(),
});
export type OregonRegistration = z.infer<typeof OregonRegistrationSchema>;

export const RegistrySourceSnapshotSchema = z.object({
  state: RegistryJurisdictionSchema,
  agency: z.string().min(1).max(160),
  statute: z.string().min(1).max(160),
  sourceUrl: z.string().url().max(512),
  lastModified: z.string().max(64),
  rawRecordCount: z.number().int().nonnegative(),
  status: z.enum(["active", "upcoming_2027"]),
});
export type RegistrySourceSnapshot = z.infer<typeof RegistrySourceSnapshotSchema>;

export const TIER_B_SKIP_RECOMMENDATIONS = [
  "none",
  "tier_a_covered",
  "asks_too_much",
  "regulated_exempt",
] as const;

export type TierBSkipRecommendation = (typeof TIER_B_SKIP_RECOMMENDATIONS)[number];

export const TierBSkipRecommendationSchema = z.enum(TIER_B_SKIP_RECOMMENDATIONS);

export const TierBBrokerDisclosuresSchema = z.object({
  minors: z.boolean().default(false),
  accountLogins: z.boolean().default(false),
  govIds: z.boolean().default(false),
  citizenship: z.boolean().default(false),
  union: z.boolean().default(false),
  sexualOrientation: z.boolean().default(false),
  genderIdentity: z.boolean().default(false),
  biometrics: z.boolean().default(false),
  preciseGeolocation: z.boolean().default(false),
  reproductiveHealth: z.boolean().default(false),
  sharedForeignActor: z.boolean().default(false),
  sharedFederalGov: z.boolean().default(false),
  sharedStateGov: z.boolean().default(false),
  sharedLawEnforcementNoSubpoena: z.boolean().default(false),
  sharedGenAiDeveloper: z.boolean().default(false),
});

export type TierBBrokerDisclosures = z.infer<typeof TierBBrokerDisclosuresSchema>;

export const TierBRegulatedFlagsSchema = z.object({
  fcra: z.boolean().default(false),
  glba: z.boolean().default(false),
  iippa: z.boolean().default(false),
  cmia: z.boolean().default(false),
  hipaa: z.boolean().default(false),
});

export type TierBRegulatedFlags = z.infer<typeof TierBRegulatedFlagsSchema>;

export const TierBDeletionMetricsSchema = z.object({
  received: z.number().int().nonnegative().optional(),
  compliedWhole: z.number().int().nonnegative().optional(),
  compliedPart: z.number().int().nonnegative().optional(),
  denied: z.number().int().nonnegative().optional(),
  meanDays: z.number().nonnegative().optional(),
  medianDays: z.number().nonnegative().optional(),
});

export type TierBDeletionMetrics = z.infer<typeof TierBDeletionMetricsSchema>;

export const TierBBrokerEntrySchema = z.object({
  id: z.string().regex(/^(?:cppa|tx|or|vt)-[a-z0-9-]+$/),
  cppaBrokerId: z.string().min(1).max(32).optional(),
  registries: z.array(RegistryJurisdictionSchema).min(1).default(["ca"]),
  registryIds: RegistryIdsSchema.default({}),
  name: z.string().min(1).max(240),
  dba: z.array(z.string().min(1).max(200)).default([]),
  websites: z.array(z.string().url().max(512)).default([]),
  privacyUrl: z.string().url().max(512).optional(),
  complianceEmail: z.string().email().max(254).optional(),
  contactKind: TierBContactKindSchema,
  disclosures: TierBBrokerDisclosuresSchema,
  regulated: TierBRegulatedFlagsSchema,
  metrics: TierBDeletionMetricsSchema.default({}),
  txDisclosures: TexasDisclosuresSchema.optional(),
  orRegistration: OregonRegistrationSchema.optional(),
  tierAAdapterIds: z.array(z.string().min(1).max(64)).default([]),
  priorityTier: BrokerPriorityTierSchema.default("standard"),
  parentFamilyId: z.string().min(1).max(64).optional(),
  parentFamilyName: z.string().min(1).max(120).optional(),
  /** Total number of matched Tier B catalog entities in this parent cascade family (including parent + subsidiaries). */
  cascadeSubsidiaryCount: z.number().int().nonnegative().optional(),
  tags: z.array(z.string().min(1).max(48)).default([]),
  skipRecommendation: TierBSkipRecommendationSchema,
  skipReason: z.string().max(320).optional(),
});

export type TierBBrokerEntry = z.infer<typeof TierBBrokerEntrySchema>;

export const TierBCatalogSnapshotSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  source: z.enum([
    "cppa-california-data-broker-registry",
    "abrogare-multi-state-registry-catalog",
  ]),
  sourceUrl: z.string().url().max(512),
  sources: z.array(RegistrySourceSnapshotSchema).optional(),
  lastModified: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recordCount: z.number().int().nonnegative(),
  entries: z.array(TierBBrokerEntrySchema),
});

export type TierBCatalogSnapshot = z.infer<typeof TierBCatalogSnapshotSchema>;
