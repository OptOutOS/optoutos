import { z } from "zod";

const BROKER_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

const HttpsUrlSchema = z
  .string()
  .url()
  .refine((u) => u.startsWith("https://"), "URL must use https://");

export const SearchUrlTemplateSchema = z.object({
  /**
   * Template placeholders supported:
   * - `{first}` / `{last}`: lowercase hyphen slug
   * - `{First}` / `{Last}`: URL-encoded trimmed raw name
   * - `{nameHyphen}`: `john-smith`
   * - `{namePlus}`: `john+smith`
   * - `{nameSpace}`: `John%20Smith`
   * - `{state}`: lowercase 2-letter US state code (`tx`)
   * - `{STATE}`: uppercase 2-letter US state code (`TX`)
   * - `{stateName}`: lowercase hyphenated full US state name (`texas`, `new-york`)
   * - `{city}`: lowercase hyphen city slug
   */
  withState: HttpsUrlSchema,
  withoutState: HttpsUrlSchema,
  withCityState: HttpsUrlSchema.optional(),
});

export const CardParserConfigSchema = z.object({
  mode: z.literal("card"),
  cardSelector: z.string().min(1),
  nameSelector: z.string().min(1),
  fallbackNameSelector: z.string().min(1).optional(),
  stripFromNameSelector: z.string().min(1).optional(),
  profileLinkSelector: z.string().min(1).optional(),
  allowedProfilePathPrefixes: z.array(z.string().min(1)).optional(),
  allowedProfileOrigins: z.array(HttpsUrlSchema).optional(),
  ageSelector: z.string().min(1).optional(),
  ageAttr: z.string().min(1).optional(),
  locationSelector: z.string().min(1).optional(),
  locationAttr: z.string().min(1).optional(),
  priorAddressSelector: z.string().min(1).optional(),
  relativeSelector: z.string().min(1).optional(),
  aliasSelector: z.string().min(1).optional(),
  labeledBlockSelector: z.string().min(1).optional(),
});

export const JsonLdPersonParserConfigSchema = z.object({
  mode: z.literal("jsonld_person"),
  cardSelector: z.string().min(1),
  profileLinkSelector: z.string().min(1).optional(),
  nameSelector: z.string().min(1).optional(),
  allowedProfilePathPrefixes: z.array(z.string().min(1)).optional(),
  allowedProfileOrigins: z.array(HttpsUrlSchema).optional(),
});

export const NarrativeParserConfigSchema = z.object({
  mode: z.literal("narrative"),
  cardSelector: z.string().min(1),
  nameLinkSelector: z.string().min(1),
  allowedProfilePathPrefixes: z.array(z.string().min(1)).optional(),
});

export const ParserConfigSchema = z.discriminatedUnion("mode", [
  CardParserConfigSchema,
  JsonLdPersonParserConfigSchema,
  NarrativeParserConfigSchema,
]);

export const SharedPortalFamilySchema = z.object({
  portalName: z.string().min(1),
  portalUrl: HttpsUrlSchema.optional(),
  relatedBrands: z.array(z.string().min(1)).min(1),
  exclusions: z.array(z.string().min(1)).optional(),
});

export const DeclarativeBrokerSpecSchema = z
  .object({
    brokerId: z.string().regex(BROKER_ID_RE, "brokerId must be a lowercase slug"),
    brokerName: z.string().min(1).max(120),
    origin: HttpsUrlSchema,
    searchUrl: HttpsUrlSchema,
    optOutUrl: HttpsUrlSchema,
    legalEntityName: z.string().min(1).max(160),
    complianceEmail: z.string().email().max(254).optional(),
    complianceSource: z.string().min(1).max(240),
    sharedPortalFamily: SharedPortalFamilySchema.optional(),
    method: z.enum(["form", "email", "api"]).default("form"),
    searchTransport: z.enum(["playwright", "challenge_solver", "blocked"]),
    searchCapability: z.enum([
      "working",
      "requires_flaresolverr",
      "requires_turnstile_solver",
      "blocked_manual",
    ]),
    searchCapabilityReason: z.string().min(1).max(320),
    optOutCapability: z.enum([
      "automated",
      "manual_captcha",
      "manual_email",
      "manual_account",
      "unavailable",
    ]),
    optOutCapabilityReason: z.string().min(1).max(320),
    blockedErrorCode: z.string().min(1).max(64).optional(),
    /** Optional per-broker challenge solver timeout override in ms (clamped 10_000..300_000, Issue #112). */
    solverTimeoutMs: z.number().int().min(10_000).max(300_000).optional(),
    searchUrlTemplate: SearchUrlTemplateSchema.optional(),
    parser: ParserConfigSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.searchTransport !== "blocked") {
      if (!val.searchUrlTemplate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Live searchTransport '${val.searchTransport}' requires searchUrlTemplate`,
          path: ["searchUrlTemplate"],
        });
      }
      if (!val.parser) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Live searchTransport '${val.searchTransport}' requires parser config`,
          path: ["parser"],
        });
      }
    }
  });

export type DeclarativeBrokerSpec = z.infer<typeof DeclarativeBrokerSpecSchema>;
