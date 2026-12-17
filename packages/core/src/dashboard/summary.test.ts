import { describe, expect, it } from "vitest";
import { HouseholdSchema, type Household } from "../people/types.js";
import { buildHouseholdDashboard } from "./summary.js";

const NOW = new Date("2026-12-17T12:00:00.000Z");

describe("buildHouseholdDashboard (Spec 009 AC-1, AC-2)", () => {
  it("handles an empty household cleanly with zero counts and no division-by-zero", () => {
    const empty: Household = { people: [], relationships: [] };
    const summary = buildHouseholdDashboard(empty, {
      tierABrokerIds: ["spokeo", "whitepages", "intelius"],
      now: NOW,
    });

    expect(summary.peopleCount).toBe(0);
    expect(summary.pipeline).toEqual({
      totalTrackedPairs: 0,
      removedOrClear: 0,
      inProgress: 0,
      needsAction: 0,
      notCheckedOrDue: 0,
      coveragePct: 0,
      resolvedPct: 0,
    });
    expect(summary.totals.needsYou).toBe(0);
    expect(summary.needsYou).toEqual([]);
    expect(summary.people).toEqual([]);
  });

  it("AC-1 & AC-2: computes mutually exclusive pipeline buckets, skips excluded brokers, and prioritizes Needs You items across household members", () => {
    const household: Household = {
      people: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          firstName: "Elena",
          lastName: "Vasquez",
          formerNames: ["Morales"],
          emails: ["elena@example.com"],
          phones: [],
          addresses: [
            { street: "100 Main St", city: "San Diego", state: "CA", zip: "92101", country: "US" },
          ],
          brokerRunHistory: {
            // Overdue 45d CA deletion email -> critical overdue_deadline
            spokeo: {
              lastRunAt: "2026-10-01T10:00:00.000Z",
              lastStatus: "submitted",
              emailRequest: {
                ref: "req-11111111",
                state: "sent",
                sentAt: "2026-10-01T10:00:00.000Z",
                dueAt: "2026-11-15T10:00:00.000Z",
                refusalCount: 0,
                lastUpdatedAt: "2026-10-01T10:00:00.000Z",
                jurisdictionId: "us-ca",
              },
            },
            // Broker sent a confirmation link -> high confirmation_required
            whitepages: {
              lastRunAt: "2026-12-15T10:00:00.000Z",
              lastStatus: "submitted",
              emailRequest: {
                ref: "req-22222222",
                state: "click_link",
                sentAt: "2026-12-14T10:00:00.000Z",
                dueAt: "2027-01-28T10:00:00.000Z",
                refusalCount: 0,
                lastUpdatedAt: "2026-12-15T10:00:00.000Z",
                jurisdictionId: "us-ca",
              },
            },
            // Clear -> removedOrClear
            intelius: {
              lastRunAt: "2026-12-10T10:00:00.000Z",
              lastStatus: "no_match_found",
            },
            // Excluded broker -> must be skipped completely even if history exists
            radaris: {
              lastRunAt: "2026-09-01T10:00:00.000Z",
              lastStatus: "requires_manual_verification",
            },
            // Tracked Tier B email in progress (within statutory window)
            "cppa-0001": {
              lastRunAt: "2026-12-12T10:00:00.000Z",
              lastStatus: "submitted",
              emailRequest: {
                ref: "req-33333333",
                state: "received",
                sentAt: "2026-12-12T10:00:00.000Z",
                dueAt: "2027-01-26T10:00:00.000Z",
                refusalCount: 0,
                lastUpdatedAt: "2026-12-13T10:00:00.000Z",
                jurisdictionId: "us-ca",
              },
            },
          },
          dismissedCandidates: [],
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          firstName: "Marcus",
          lastName: "Chen",
          formerNames: [],
          emails: ["marcus@example.com"],
          phones: [],
          addresses: [
            { street: "55 Oak Ave", city: "Austin", state: "TX", zip: "78701", country: "US" },
          ],
          brokerRunHistory: {
            // Broker demands ID -> high broker_pushback
            spokeo: {
              lastRunAt: "2026-12-14T10:00:00.000Z",
              lastStatus: "submitted",
              emailRequest: {
                ref: "req-44444444",
                state: "wants_id",
                sentAt: "2026-12-13T10:00:00.000Z",
                dueAt: "2027-01-27T10:00:00.000Z",
                refusalCount: 1,
                lastUpdatedAt: "2026-12-14T10:00:00.000Z",
                jurisdictionId: "us-tx",
              },
            },
            // Manual verification / match waiting for review -> medium
            whitepages: {
              lastRunAt: "2026-12-16T10:00:00.000Z",
              lastStatus: "requires_manual_verification",
            },
            // intelius never checked -> notCheckedOrDue
          },
          dismissedCandidates: [],
        },
      ],
      relationships: [],
      excludedBrokers: [
        { brokerId: "radaris", reason: "Asks too much", excludedAt: "2026-12-01T00:00:00.000Z" },
      ],
    };

    const summary = buildHouseholdDashboard(household, {
      tierABrokerIds: ["spokeo", "whitepages", "intelius", "radaris"],
      now: NOW,
    });

    expect(summary.peopleCount).toBe(2);
    expect(summary.activeTierABrokersCount).toBe(3);
    expect(summary.excludedBrokersCount).toBe(1);

    // Elena: 3 active Tier A (spokeo=needsAction, whitepages=needsAction, intelius=removedOrClear)
    //      + 1 tracked Tier B (cppa-0001=inProgress) = 4 pairs
    // Marcus: 3 active Tier A (spokeo=needsAction, whitepages=needsAction, intelius=notCheckedOrDue) = 3 pairs
    // Total = 7 pairs
    expect(summary.pipeline.totalTrackedPairs).toBe(7);
    expect(summary.pipeline.removedOrClear).toBe(1);
    expect(summary.pipeline.inProgress).toBe(1);
    expect(summary.pipeline.needsAction).toBe(4);
    expect(summary.pipeline.notCheckedOrDue).toBe(1);
    expect(
      summary.pipeline.removedOrClear +
        summary.pipeline.inProgress +
        summary.pipeline.needsAction +
        summary.pipeline.notCheckedOrDue,
    ).toBe(summary.pipeline.totalTrackedPairs);

    // Excluded broker radaris MUST NOT appear in Needs You
    expect(summary.needsYou.some((i) => i.brokerId === "radaris")).toBe(false);

    // Expected Needs You items:
    // 1. Elena / spokeo -> critical overdue_deadline (45d deletion overdue)
    // 2. Marcus / spokeo -> high broker_pushback (wants_id, older updatedAt than Elena whitepages)
    // 3. Elena / whitepages -> high confirmation_required (click_link)
    // 4. Marcus / whitepages -> medium manual_optout (requires_manual_verification)
    // 5. Elena / ca-drop -> medium ca_drop (CA resident has not submitted DROP)
    expect(summary.totals.needsYou).toBe(5);
    expect(summary.totals.overdueDeadlines).toBe(1);
    expect(summary.needsYou[0]?.severity).toBe("critical");
    expect(summary.needsYou[0]?.category).toBe("overdue_deadline");
    expect(summary.needsYou[0]?.personId).toBe("11111111-1111-4111-8111-111111111111");
    expect(summary.needsYou[0]?.brokerId).toBe("spokeo");
    expect(summary.needsYou[0]?.actionKind).toBe("open_email_followup");

    // Verify strict non-increasing urgency ordering
    const rank = { critical: 0, high: 1, medium: 2, low: 3 };
    for (let i = 1; i < summary.needsYou.length; i++) {
      expect(rank[summary.needsYou[i]!.severity]).toBeGreaterThanOrEqual(
        rank[summary.needsYou[i - 1]!.severity],
      );
    }

    // CA DROP item emitted ONLY for CA resident Elena, NOT TX resident Marcus
    const dropItems = summary.needsYou.filter((i) => i.category === "ca_drop");
    expect(dropItems).toHaveLength(1);
    expect(dropItems[0]?.personId).toBe("11111111-1111-4111-8111-111111111111");
    expect(dropItems[0]?.actionKind).toBe("open_ca_drop");

    // Per-person rollups match
    expect(summary.people).toHaveLength(2);
    expect(summary.people[0]?.formerNamesCount).toBe(1);
    expect(summary.people[0]?.isCaliforniaResident).toBe(true);
    expect(summary.people[0]?.overdueEmailRequests).toBe(1);
    expect(summary.people[1]?.isCaliforniaResident).toBe(false);
    expect(summary.people[1]?.dueChecksCount).toBe(1); // intelius never run
  });

  it("AC-2: honors validly recorded 90-day statutory extensions before marking critical overdue", () => {
    const basePerson = {
      id: "33333333-3333-4333-8333-333333333333",
      firstName: "Nora",
      lastName: "Hayes",
      formerNames: [],
      addresses: [
        {
          street: "100 Main St",
          city: "Sacramento",
          state: "CA",
          zip: "95814",
          country: "US",
          current: true,
        },
      ],
      phones: [],
      emails: [],
      dismissedCandidates: [],
      dropTracking: { submittedAt: "2026-09-01T10:00:00.000Z", status: "submitted" as const },
      brokerRunHistory: {
        spokeo: {
          lastRunAt: "2026-09-01T10:00:00.000Z",
          lastStatus: "matched",
          emailRequest: {
            ref: "req-99887766",
            state: "received" as const,
            sentAt: "2026-09-01T10:00:00.000Z",
            // Extended 90-day deadline (Cal. Civ. Code § 1798.130(a)(2) allows 45d + 45d with notice)
            dueAt: "2026-11-30T10:00:00.000Z",
            refusalCount: 0,
            lastUpdatedAt: "2026-09-10T10:00:00.000Z",
            jurisdictionId: "us-ca",
          },
        },
      },
    };
    const household = HouseholdSchema.parse({ people: [basePerson] });

    // Day 60 (past primary 45d, within valid CA 90d extension) -> NOT critical deletion overdue
    // (only the separate 15bd opt-out-of-sale clock surfaces at 'high' severity)
    const day60 = buildHouseholdDashboard(household, {
      tierABrokerIds: ["spokeo"],
      now: new Date("2026-10-31T10:00:00.000Z"),
    });
    expect(day60.needsYou).toHaveLength(1);
    expect(day60.needsYou[0]?.severity).toBe("high");
    expect(day60.needsYou[0]?.title).toContain("15-business-day opt-out deadline");

    // Day 95 (past extended 90d deadline) -> escalates to critical overdue_deadline
    const day95 = buildHouseholdDashboard(household, {
      tierABrokerIds: ["spokeo"],
      now: new Date("2026-12-05T10:00:00.000Z"),
    });
    expect(day95.pipeline.needsAction).toBe(1);
    expect(day95.needsYou).toHaveLength(1);
    expect(day95.needsYou[0]?.severity).toBe("critical");
    expect(day95.needsYou[0]?.category).toBe("overdue_deadline");
    expect(day95.needsYou[0]?.title).toContain("Extended deletion deadline overdue");
  });
});
