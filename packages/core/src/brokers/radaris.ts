import type { Page } from "playwright";
import type { BrokerAdapter, RemovalResult } from "./types.js";
import type { PiiProfile } from "../pii.js";

/**
 * Radaris opt-out adapter.
 *
 * CURRENT STATUS (verified live 2026-12-14): radaris.com was transferred by
 * New Jersey Superior Court default judgment on 2026-08-27 in *Atlas Data
 * Privacy Corp v. Radaris.com* (Daniel's Law). It is no longer operated as a
 * live people-search broker; this adapter therefore exposes no compliance
 * email and does not present its former removal flow as currently available.
 *
 * Historical verification (2026-09-09) found instructions at
 * https://radaris.com/page/how-to-remove and the linked flow description at
 * https://radaris.com/control-privacy. Those instructions described selecting
 * a personal Radaris page, starting removal, entering an email address, and
 * completing emailed verification. That historical process is no longer a
 * verified live opt-out path after the court-ordered transfer.
 *
 * No stable form selectors are claimed here. The adapter does not guess
 * selectors or submit a removal request for a site that is no longer operated
 * as a live people-search broker.
 */
export class RadarisAdapter implements BrokerAdapter {
  readonly brokerId = "radaris";
  readonly brokerName = "Radaris";
  readonly method = "form" as const;
  readonly searchUrl = "https://radaris.com/";
  readonly optOutUrl = "https://radaris.com/control-privacy";
  readonly requiredFields = ["firstName", "lastName", "addresses", "emails", "phones"] as const;
  readonly searchCapability = "blocked_manual" as const;
  readonly searchCapabilityReason =
    "No longer operating as a people-search broker (2026-08-27 NJ court-ordered transfer).";
  readonly optOutCapability = "unavailable" as const;
  readonly optOutCapabilityReason =
    "Domain transferred by NJ court order (2026-08-27); former removal flow is no longer active.";

  async optOut(_page: Page, profile: Partial<PiiProfile>): Promise<RemovalResult> {
    const timestamp = new Date().toISOString();

    if (!profile.firstName || !profile.lastName) {
      return this.fail(timestamp, "Missing required name fields");
    }

    const email = profile.emails?.[0];
    if (!email) {
      return this.fail(timestamp, "Missing email required for Radaris verification");
    }

    // Do not navigate to radaris.com: the domain was transferred by NJ Superior
    // Court default judgment on 2026-08-27 (Atlas Data Privacy Corp v. Radaris.com)
    // and is no longer operated as a live people-search broker.
    return {
      broker: this.brokerId,
      status: "requires_manual_verification",
      timestamp,
      evidence: {
        dryRun: true,
        unavailable: true,
        nextStep: "radaris.com was transferred by court order on 2026-08-27 (Atlas Data Privacy Corp v. Radaris.com, NJ Daniel's Law) and is no longer operating as a live people-search broker.",
        optOutUrl: this.optOutUrl,
      },
    };
  }

  private fail(timestamp: string, error: string): RemovalResult {
    return {
      broker: this.brokerId,
      status: "failed",
      timestamp,
      evidence: {},
      error,
    };
  }
}
