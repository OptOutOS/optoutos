import { randomUUID } from "node:crypto";
import type { PiiProfile } from "../pii.js";
import type { PeopleStore } from "./store.js";
import type {
  AuthorizationRole,
  BrokerEmailRequest,
  DismissedCandidate,
  Household,
  PersonRecord,
  RelationshipEdge,
  RelationshipType,
} from "./types.js";
import { normalizeProfileUrlForDismissal } from "../brokers/matching.js";

/**
 * Fields accepted for creating/editing a PersonRecord — shared by both the
 * CLI (apps/cli/src/args.ts) and the web GUI (apps/web), which each have
 * their own way of collecting these (flags vs a form) but must funnel into
 * this one implementation so household mutation logic isn't duplicated.
 */
export interface PersonFieldsInput {
  firstName?: string;
  lastName?: string;
  middleName?: string | null;
  emails?: string[];
  phones?: string[];
  addresses?: { street: string; city: string; state: string; zip: string }[];
  dateOfBirth?: string | null;
  notes?: string | null;
  authorizationRole?: AuthorizationRole | null;
  writtenPermissionOnFile?: boolean | null;
}

function normalizeOptionalString(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function addPerson(
  store: PeopleStore,
  fields: PersonFieldsInput & { firstName: string; lastName: string },
): Promise<PersonRecord> {
  const household = await store.load();

  const newPerson: PersonRecord = {
    id: randomUUID(),
    firstName: fields.firstName,
    lastName: fields.lastName,
    middleName: normalizeOptionalString(fields.middleName),
    emails: fields.emails ?? [],
    phones: fields.phones ?? [],
    addresses: fields.addresses?.map((a) => ({ ...a, country: "US" })) ?? [],
    dateOfBirth: normalizeOptionalString(fields.dateOfBirth),
    notes: normalizeOptionalString(fields.notes),
    ...(fields.authorizationRole ? { authorizationRole: fields.authorizationRole } : {}),
    ...(typeof fields.writtenPermissionOnFile === "boolean"
      ? { writtenPermissionOnFile: fields.writtenPermissionOnFile }
      : {}),
    brokerRunHistory: {},
    dismissedCandidates: [],
  };

  await store.save({ ...household, people: [...household.people, newPerson] });
  return newPerson;
}

export async function editPerson(
  store: PeopleStore,
  id: string,
  fields: PersonFieldsInput,
): Promise<PersonRecord> {
  const household = await store.load();
  const existing = household.people.find((p) => p.id === id);
  if (!existing) {
    throw new Error(`Person not found: ${id}`);
  }

  const updated: PersonRecord = {
    ...existing,
    ...(fields.firstName !== undefined && { firstName: fields.firstName }),
    ...(fields.lastName !== undefined && { lastName: fields.lastName }),
    ...(fields.middleName !== undefined && {
      middleName: normalizeOptionalString(fields.middleName),
    }),
    ...(fields.emails !== undefined && { emails: fields.emails }),
    ...(fields.phones !== undefined && { phones: fields.phones }),
    ...(fields.addresses !== undefined && {
      addresses: fields.addresses.map((a) => ({ ...a, country: "US" })),
    }),
    ...(fields.dateOfBirth !== undefined && {
      dateOfBirth: normalizeOptionalString(fields.dateOfBirth),
    }),
    ...(fields.notes !== undefined && { notes: normalizeOptionalString(fields.notes) }),
    ...(fields.authorizationRole !== undefined && {
      authorizationRole: fields.authorizationRole ?? undefined,
    }),
    ...(fields.writtenPermissionOnFile !== undefined && {
      writtenPermissionOnFile:
        typeof fields.writtenPermissionOnFile === "boolean"
          ? fields.writtenPermissionOnFile
          : undefined,
    }),
  };

  const people = household.people.map((p) => (p.id === id ? updated : p));
  await store.save({ ...household, people });
  return updated;
}

/**
 * Deletes a person and any relationship edges referencing them so the
 * saved Household always satisfies HouseholdSchema's referential integrity.
 */
export async function deletePerson(store: PeopleStore, id: string): Promise<void> {
  const household = await store.load();
  const exists = household.people.some((p) => p.id === id);
  if (!exists) {
    throw new Error(`Person not found: ${id}`);
  }

  const people = household.people.filter((p) => p.id !== id);
  const relationships = household.relationships.filter(
    (edge) => edge.personA !== id && edge.personB !== id,
  );
  await store.save({ ...household, people, relationships });
}

export async function listPeople(store: PeopleStore): Promise<PersonRecord[]> {
  const household = await store.load();
  return household.people;
}

export async function listRelationships(store: PeopleStore): Promise<RelationshipEdge[]> {
  const household = await store.load();
  return household.relationships;
}

export async function linkPeople(
  store: PeopleStore,
  personA: string,
  personB: string,
  type: RelationshipType,
): Promise<void> {
  const household = await store.load();
  const ids = new Set(household.people.map((p) => p.id));

  if (!ids.has(personA)) throw new Error(`Person not found: ${personA}`);
  if (!ids.has(personB)) throw new Error(`Person not found: ${personB}`);

  await store.save({
    ...household,
    relationships: [...household.relationships, { personA, personB, type }],
  });
}

export async function unlinkPeople(
  store: PeopleStore,
  personA: string,
  personB: string,
  type?: RelationshipType,
): Promise<void> {
  const household = await store.load();
  const matches = (edge: RelationshipEdge) => {
    const samePair =
      (edge.personA === personA && edge.personB === personB) ||
      (edge.personA === personB && edge.personB === personA);
    if (!samePair) return false;
    return type === undefined || edge.type === type;
  };

  const remaining = household.relationships.filter((edge) => !matches(edge));
  if (remaining.length === household.relationships.length) {
    throw new Error(`Relationship not found between ${personA} and ${personB}`);
  }

  await store.save({ ...household, relationships: remaining });
}

export async function saveBrokerEmailRequest(
  store: PeopleStore,
  personId: string,
  brokerId: string,
  emailRequest: BrokerEmailRequest,
): Promise<PersonRecord> {
  const household = await store.load();
  const existing = household.people.find((p) => p.id === personId);
  if (!existing) {
    throw new Error(`Person not found: ${personId}`);
  }

  const prevHistory = existing.brokerRunHistory[brokerId];
  const updated: PersonRecord = {
    ...existing,
    brokerRunHistory: {
      ...existing.brokerRunHistory,
      [brokerId]: {
        lastRunAt: prevHistory?.lastRunAt ?? emailRequest.lastUpdatedAt,
        lastStatus: prevHistory?.lastStatus ?? "dry_run_match_found",
        emailRequest,
      },
    },
  };

  const people = household.people.map((p) => (p.id === personId ? updated : p));
  await store.save({ ...household, people });
  return updated;
}

export interface DismissCandidateInput {
  brokerId: string;
  candidateId: string;
  profileUrl?: string;
  observedName?: string;
  observedCity?: string;
  observedState?: string;
  observedAgeRange?: string;
  observedRelatives?: string[];
  reason?: string;
  dismissedAt?: string;
}

/**
 * Records a broker candidate as "Not a match" inside the person's encrypted
 * household record. Deduplicates by (brokerId, candidateId) or
 * (brokerId, normalized profileUrl).
 */
export async function dismissCandidate(
  store: PeopleStore,
  personId: string,
  input: DismissCandidateInput,
): Promise<PersonRecord> {
  const household = await store.load();
  const existing = household.people.find((p) => p.id === personId);
  if (!existing) {
    throw new Error(`Person not found: ${personId}`);
  }

  const normalizedUrl = normalizeProfileUrlForDismissal(input.profileUrl);
  const entry: DismissedCandidate = {
    brokerId: input.brokerId.trim(),
    candidateId: input.candidateId.trim(),
    ...(input.profileUrl?.trim() ? { profileUrl: input.profileUrl.trim() } : {}),
    ...(input.observedName?.trim() ? { observedName: input.observedName.trim() } : {}),
    ...(input.observedCity?.trim() ? { observedCity: input.observedCity.trim() } : {}),
    ...(input.observedState?.trim() ? { observedState: input.observedState.trim() } : {}),
    ...(input.observedAgeRange?.trim() ? { observedAgeRange: input.observedAgeRange.trim() } : {}),
    observedRelatives: (input.observedRelatives ?? [])
      .map((r) => r.trim())
      .filter((r) => r.length > 0)
      .slice(0, 12),
    dismissedAt: input.dismissedAt ?? new Date().toISOString(),
    ...(input.reason?.trim() ? { reason: input.reason.trim().slice(0, 160) } : {}),
  };

  const prev = existing.dismissedCandidates ?? [];
  const filtered = prev.filter((item) => {
    if (item.brokerId !== entry.brokerId) return true;
    if (item.candidateId === entry.candidateId) return false;
    if (normalizedUrl && normalizeProfileUrlForDismissal(item.profileUrl) === normalizedUrl) {
      return false;
    }
    return true;
  });

  const updated: PersonRecord = {
    ...existing,
    dismissedCandidates: [...filtered, entry],
  };

  const people = household.people.map((p) => (p.id === personId ? updated : p));
  await store.save({ ...household, people });
  return updated;
}

/**
 * Removes a previously dismissed candidate (undo "Not a match").
 */
export async function restoreDismissedCandidate(
  store: PeopleStore,
  personId: string,
  brokerId: string,
  candidateId: string,
  profileUrl?: string,
): Promise<PersonRecord> {
  const household = await store.load();
  const existing = household.people.find((p) => p.id === personId);
  if (!existing) {
    throw new Error(`Person not found: ${personId}`);
  }

  const normalizedUrl = normalizeProfileUrlForDismissal(profileUrl);
  const prev = existing.dismissedCandidates ?? [];
  const remaining = prev.filter((item) => {
    if (item.brokerId !== brokerId) return true;
    if (item.candidateId === candidateId) return false;
    if (normalizedUrl && normalizeProfileUrlForDismissal(item.profileUrl) === normalizedUrl) {
      return false;
    }
    return true;
  });

  const updated: PersonRecord = {
    ...existing,
    dismissedCandidates: remaining,
  };

  const people = household.people.map((p) => (p.id === personId ? updated : p));
  await store.save({ ...household, people });
  return updated;
}

export async function listDismissedCandidates(
  store: PeopleStore,
  personId: string,
  brokerId?: string,
): Promise<DismissedCandidate[]> {
  const household = await store.load();
  const existing = household.people.find((p) => p.id === personId);
  if (!existing) {
    throw new Error(`Person not found: ${personId}`);
  }
  const all = existing.dismissedCandidates ?? [];
  return brokerId ? all.filter((item) => item.brokerId === brokerId) : all;
}

/**
 * Converts a stored PersonRecord into the PiiProfile shape consumed by
 * runRemoval() and scoreCandidate(). When `household` is provided, directly
 * linked household members (never unrelated housemates) are projected into
 * `relatives` so local candidate scoring uses relationship data without
 * sending it to any broker.
 */
export function personToPiiProfile(person: PersonRecord, household?: Household): PiiProfile {
  let relatives: string[] = [];
  if (household) {
    const linkedIds = new Set<string>();
    for (const edge of household.relationships) {
      if (edge.personA === person.id) linkedIds.add(edge.personB);
      if (edge.personB === person.id) linkedIds.add(edge.personA);
    }
    relatives = household.people
      .filter((p) => linkedIds.has(p.id))
      .map((p) => {
        const mid = p.middleName?.trim();
        return mid ? `${p.firstName} ${mid} ${p.lastName}` : `${p.firstName} ${p.lastName}`;
      });
  }

  return {
    firstName: person.firstName,
    lastName: person.lastName,
    middleName: person.middleName,
    dateOfBirth: person.dateOfBirth,
    emails: person.emails,
    phones: person.phones,
    addresses: person.addresses,
    relatives,
  };
}
