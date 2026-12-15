import type { Page } from "playwright";
import type { PiiProfile } from "../pii.js";
import type { BrokerAdapter, RemovalResult } from "./types.js";

/**
 * ClustrMaps opt-out adapter placeholder (verified offline globally).
 *
 * LIVE DNS VERIFICATION (2026-12-14):
 * - Queried public Cloudflare DoH (1.1.1.1) directly: authoritative DNS
 *   (srv53.org) returns A = 127.0.0.1 for both clustrmaps.com and
 *   www.clustrmaps.com (site offline globally since October 2026; local LAN
 *   blocklists also sinkhole to 0.0.0.0).
 * - Domain registration remains active through 2027-06-17, so ClustrMaps is
 *   tracked explicitly as unavailable rather than silently omitted; if DNS
 *   ever points back to a real web host, search and opt-out must be re-verified
 *   live before sending any PII.
 */
export class ClustrMapsAdapter implements BrokerAdapter {
  readonly brokerId = "clustrmaps";
  readonly brokerName = "ClustrMaps";
  readonly method = "form" as const;
  readonly searchUrl = "https://clustrmaps.com/";
  readonly optOutUrl = "https://clustrmaps.com/bl/opt-out";
  readonly requiredFields = [] as const;
  readonly searchCapability = "blocked_manual" as const;
  readonly searchCapabilityReason =
    "Site offline globally: authoritative DNS (srv53.org) resolves clustrmaps.com to 127.0.0.1 (verified live 2026-12-14 via 1.1.1.1 DoH).";
  readonly optOutCapability = "unavailable" as const;
  readonly optOutCapabilityReason =
    "Domain currently points to 127.0.0.1 globally (offline since Oct 2026); nothing live to opt out of today.";

  async optOut(_page: Page, _profile: Partial<PiiProfile>): Promise<RemovalResult> {
    const timestamp = new Date().toISOString();
    return {
      broker: this.brokerId,
      status: "failed",
      timestamp,
      evidence: {
        dnsStatus: "DNS_LOOPBACK_OFFLINE",
      },
      error:
        "Domain offline globally: clustrmaps.com authoritative DNS returned 127.0.0.1 via 1.1.1.1 DoH on 2026-12-14; no active site or opt-out flow to submit.",
    };
  }
}
