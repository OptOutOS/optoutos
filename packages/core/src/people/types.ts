import { z } from "zod";

/**
 * Types for the persistent, multi-person household PII store.
 *
 * DESIGN NOTE — physical isolation over application-level ACLs (per project
 * decision 2026-09-09): each unrelated top-level "household" gets its own
 * separate encrypted store instance (own file, own BWS secret) rather than
 * one shared database with row-level access control. A deployment serving
 * several unrelated people just constructs multiple PeopleStore instances
 * pointed at different backing files/secrets. This means there is no shared
 * storage layer where an access-control bug could leak one household's PII
 * into another's — isolation is structural, not logical.
 */

const uuidSchema = z.string().uuid();

export const EmailRequestStateSchema = z.enum([
  "sent",
  "received",
  "wants_id",
  "wants_details",
  "use_form",
  "click_link",
  "refused",
  "final_notice_sent",
  "escalated",
  "done_claimed",
  "no_record",
  "bounced",
]);

export type EmailRequestState = z.infer<typeof EmailRequestStateSchema>;

export const BrokerEmailRequestSchema = z.object({
  ref: z.string().regex(/^req-[0-9a-f]{8}$/),
  state: EmailRequestStateSchema,
  sentAt: z.string().datetime(), // ISO 8601
  dueAt: z.string().datetime(), // ISO 8601
  brokerTicketId: z.string().max(80).optional(),
  refusalCount: z.number().int().nonnegative().default(0),
  lastUpdatedAt: z.string().datetime(), // ISO 8601
});

export type BrokerEmailRequest = z.infer<typeof BrokerEmailRequestSchema>;

/**
 * Record of a broker candidate that the user explicitly marked "Not a match"
 * ("Not me"). Stored strictly inside the encrypted household store — never
 * written to plaintext run logs.
 *
 * Used in two ways:
 *   1. Exact same-broker suppression: future searches on the same broker ignore
 *      this candidateId / normalized profileUrl so it never re-appears as an
 *      eligible match or opt-out target.
 *   2. Cross-broker doppelgänger intelligence: non-user observed facts (middle
 *      name/initial, city/state, age, relatives) transparently penalize and
 *      flag matching doppelgänger listings on OTHER brokers without ever
 *      hard-hiding them or penalizing facts that belong to the real user.
 */
export const DismissedCandidateSchema = z.object({
  brokerId: z.string().min(1),
  candidateId: z.string().min(1),
  profileUrl: z.string().optional(),
  observedName: z.string().optional(),
  observedCity: z.string().optional(),
  observedState: z.string().optional(),
  observedAgeRange: z.string().optional(),
  observedRelatives: z.array(z.string()).default([]),
  dismissedAt: z.string().datetime(),
  reason: z.string().max(160).optional(),
});

export type DismissedCandidate = z.infer<typeof DismissedCandidateSchema>;

export const AUTHORIZATION_ROLES = ["self", "minor_child", "authorized_adult"] as const;
export type AuthorizationRole = (typeof AUTHORIZATION_ROLES)[number];
export const AuthorizationRoleSchema = z.enum(AUTHORIZATION_ROLES);

export const PersonRecordSchema = z.object({
  id: uuidSchema,
  firstName: z.string(),
  lastName: z.string(),
  middleName: z.string().optional(),
  dateOfBirth: z.string().optional(), // ISO 8601 date
  /**
   * Legal capacity in which OptOutOS submits opt-out/deletion requests for this
   * household member. Defaults logically to "self" when omitted.
   *   - "self": primary user acting for themselves
   *   - "minor_child": parent or legal guardian acting for a minor child
   *   - "authorized_adult": authorized agent acting for an adult with explicit permission
   */
  authorizationRole: AuthorizationRoleSchema.optional(),
  /**
   * For "authorized_adult" profiles, records locally whether signed written
   * permission (e.g. per Cal. 11 CCR § 7063) is on file.
   */
  writtenPermissionOnFile: z.boolean().optional(),
  emails: z.array(z.string().email()).default([]),
  phones: z.array(z.string()).default([]),
  addresses: z
    .array(
      z.object({
        street: z.string(),
        city: z.string(),
        state: z.string(),
        zip: z.string(),
        country: z.string().default("US"),
      }),
    )
    .default([]),
  /**
   * Free-text notes about this person, e.g. "Ex-spouse, do not contact" —
   * never sent to any broker, local reference only.
   */
  notes: z.string().optional(),
  /**
   * Compact per-broker rollup of the last run against this broker, keyed by
   * brokerId. This is the scheduler's source of truth for "is a re-check
   * due" (see scheduling/scheduler.ts) — a full audit trail of every run
   * lives separately in the non-PII JSONL run log
   * (see logging/run-logger.ts), which this deliberately does NOT
   * duplicate. Only the single most recent outcome per broker is kept here,
   * since that's all "is this due" needs, and it keeps the encrypted store
   * from growing unboundedly with history on every scheduled run.
   */
  brokerRunHistory: z
    .record(
      z.string(),
      z.object({
        lastRunAt: z.string(), // ISO 8601
        lastStatus: z.string(),
        emailRequest: BrokerEmailRequestSchema.optional(),
      }),
    )
    .default({}),
  /**
   * Candidates explicitly marked as "Not a match" by the user. Always stored
   * inside the encrypted household store; never written to plaintext logs.
   */
  dismissedCandidates: z.array(DismissedCandidateSchema).default([]),
});

export type PersonRecord = z.infer<typeof PersonRecordSchema>;

/**
 * Typed relationship edge between two people in the SAME household store.
 * Deliberately does not support a free-text fallback: a relative you don't
 * want a full PersonRecord for should not be represented here at all (add
 * them as a minimal PersonRecord with just a name if you want them tracked,
 * or omit — see docs/PEOPLE_STORE.md for the rationale).
 */
export const RELATIONSHIP_TYPES = ["spouse", "parent", "child", "sibling", "other"] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const RelationshipEdgeSchema = z
  .object({
    personA: uuidSchema,
    personB: uuidSchema,
    type: z.enum(RELATIONSHIP_TYPES),
  })
  .refine((edge) => edge.personA !== edge.personB, {
    message: "personA and personB must be different people (no self-relationships)",
  });

export type RelationshipEdge = z.infer<typeof RelationshipEdgeSchema>;

export const HouseholdSettingsSchema = z.object({
  flaresolverrUrl: z.string().trim().max(256).optional(),
  flaresolverrTimeoutMs: z.number().int().min(10_000).max(300_000).optional(),
  turnstileSolverUrl: z.string().trim().max(256).optional(),
  allowPaywallBypass: z.boolean().optional(),
  sessionIdleMinutes: z.number().int().min(0).max(1440).optional(),
});

export type HouseholdSettings = z.infer<typeof HouseholdSettingsSchema>;

export const HouseholdSchema = z
  .object({
    people: z.array(PersonRecordSchema).default([]),
    relationships: z.array(RelationshipEdgeSchema).default([]),
    settings: HouseholdSettingsSchema.optional(),
  })
  .superRefine((household, ctx) => {
    const seenIds = new Set<string>();
    for (const person of household.people) {
      if (seenIds.has(person.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate person id in household: ${person.id}`,
        });
      }
      seenIds.add(person.id);
    }

    for (const edge of household.relationships) {
      if (!seenIds.has(edge.personA)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Relationship references unknown personA id: ${edge.personA}`,
        });
      }
      if (!seenIds.has(edge.personB)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Relationship references unknown personB id: ${edge.personB}`,
        });
      }
    }
  });

export type Household = z.infer<typeof HouseholdSchema>;
