import type { Page } from "playwright";
import type { PiiProfile } from "../pii.js";
import { SearchBlockedError, type BrokerAdapter, type RemovalResult } from "./types.js";
import { detectCloudflareAsnBlock, hasAntiBotMarkerOnPage } from "./detection.js";

/**
 * Whitepages opt-out adapter.
 *
 * LIVE VERIFICATION (re-verified 2026-12-14):
 * - Opt-out URL is https://www.whitepages.com/suppression-requests (hyphenated;
 *   previously mis-recorded with an underscore).
 * - Verified compliance deletion email is privacyrequest@whitepages.com per
 *   Whitepages's Consumer Privacy Rights page (updated 2026-12-02; support@
 *   is only for appealing denied requests).
 * - From VPN/hosting ASNs (such as AS11878 TZULO), Cloudflare returns HTTP 403
 *   ("Sorry, you have been blocked" / Error 1005) before search or suppression
 *   forms load; residential non-VPN IPs reach the page directly.
 */
export class WhitepagesAdapter implements BrokerAdapter {
  readonly brokerId = "whitepages";
  readonly brokerName = "Whitepages";
  readonly complianceEmail = "privacyrequest@whitepages.com";
  readonly legalEntityName = "Whitepages, Inc.";
  readonly complianceSource = "whitepages.com/privacy (Consumer Privacy Rights, updated 2026-12-02), verified 2026-12-14";
  readonly sharedPortalFamily = {
    portalName: "Whitepages Family",
    relatedBrands: ["Whitepages", "411.com", "PeopleSearch.com"],
  } as const;
  readonly method = "form" as const;
  readonly searchUrl = "https://www.whitepages.com/";
  readonly optOutUrl = "https://www.whitepages.com/suppression-requests";
  readonly requiredFields = [] as const;
  readonly searchFields = ["firstName", "lastName", "addresses"] as const;
  readonly searchCapability = "blocked_manual" as const;
  readonly searchCapabilityReason =
    "Cloudflare WAF/VPN IP block (HTTP 403 'Sorry, you have been blocked') blocks VPN/automated clients — bypass VPN or open from cellular/residential IP.";
  readonly optOutCapability = "manual_captcha" as const;
  readonly optOutCapabilityReason =
    "Whitepages requires manual profile-URL + phone verification at www.whitepages.com/suppression-requests (or email privacyrequest@whitepages.com).";

  async search(_page: Page, _profile: Partial<PiiProfile>): Promise<import("./matching.js").SearchCandidate[]> {
    throw new SearchBlockedError(
      "CLOUDFLARE_IP_BLOCK",
      "Whitepages blocks VPN/automated clients with Cloudflare HTTP 403 — did not send PII; open Opt-Out ↗ off-VPN or email privacyrequest@whitepages.com.",
      { transport: "none", targetUrl: this.searchUrl },
    );
  }

  async optOut(page: Page, _profile: Partial<PiiProfile>): Promise<RemovalResult> {
    const timestamp = new Date().toISOString();
    await page.goto(this.optOutUrl, { waitUntil: "domcontentloaded" });

    const html = await page.content().catch(() => "");
    const asnBlock = detectCloudflareAsnBlock(html);
    if (asnBlock.blocked) {
      return {
        broker: this.brokerId,
        status: "requires_manual_verification",
        timestamp,
        evidence: {
          reason: asnBlock.asn
            ? `Cloudflare Error 1005 banned VPN/hosting ASN ${asnBlock.asn}; open ${this.optOutUrl} off-VPN or email ${this.complianceEmail}`
            : `Cloudflare Error 1005 banned this network ASN; open ${this.optOutUrl} off-VPN or email ${this.complianceEmail}`,
          ...(asnBlock.asn ? { bannedAsn: asnBlock.asn } : {}),
          httpStatus: 403,
        },
      };
    }

    const title = await page.title();
    const bodyText = await page.locator("body").innerText().catch(() => "");
    const cloudflareBlocked =
      /cloudflare/i.test(title) ||
      /sorry, you have been blocked|unable to access whitepages\.com/i.test(bodyText);
    const hasAntiBotMarker = await hasAntiBotMarkerOnPage(page);

    if (cloudflareBlocked || hasAntiBotMarker) {
      return {
        broker: this.brokerId,
        status: "requires_manual_verification",
        timestamp,
        evidence: {
          reason: cloudflareBlocked
            ? "Cloudflare access/VPN block detected; open off-VPN or email privacyrequest@whitepages.com"
            : "Anti-bot widget detected; automation does not bypass CAPTCHA/Turnstile",
          httpStatus: 403,
        },
      };
    }

    return {
      broker: this.brokerId,
      status: "failed",
      timestamp,
      evidence: {},
      error: "Opt-out form structure was not verified; adapter fails closed rather than guessing selectors",
    };
  }
}
