import { z } from "zod";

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
  id: z.string().regex(/^cppa-[a-z0-9-]+$/),
  cppaBrokerId: z.string().min(1).max(32),
  name: z.string().min(1).max(240),
  dba: z.array(z.string().min(1).max(200)).default([]),
  websites: z.array(z.string().url().max(512)).default([]),
  privacyUrl: z.string().url().max(512).optional(),
  complianceEmail: z.string().email().max(254).optional(),
  contactKind: z.enum(["role_email", "privacy_portal"]),
  disclosures: TierBBrokerDisclosuresSchema,
  regulated: TierBRegulatedFlagsSchema,
  metrics: TierBDeletionMetricsSchema.default({}),
  tierAAdapterIds: z.array(z.string().min(1).max(64)).default([]),
  skipRecommendation: TierBSkipRecommendationSchema,
  skipReason: z.string().max(320).optional(),
});

export type TierBBrokerEntry = z.infer<typeof TierBBrokerEntrySchema>;

export const TierBCatalogSnapshotSchema = z.object({
  version: z.literal(1),
  source: z.literal("cppa-california-data-broker-registry"),
  sourceUrl: z.string().url().max(512),
  lastModified: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recordCount: z.number().int().nonnegative(),
  entries: z.array(TierBBrokerEntrySchema),
});

export type TierBCatalogSnapshot = z.infer<typeof TierBCatalogSnapshotSchema>;
