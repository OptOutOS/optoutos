import type { Page } from "playwright";
import type { PiiProfile } from "../pii.js";
import { SearchBlockedError, type BrokerAdapter, type RemovalResult } from "./types.js";
import type { SearchCandidate } from "./matching.js";
import { hasAntiBotMarkerOnPage } from "./detection.js";

/**
 * BeenVerified opt-out adapter.
 *
 * LIVE VERIFICATION (2026-09-09): DNS for beenverified.com resolved to
 * 104.16.45.7/104.16.44.7 and Cloudflare IPv6 addresses. Both requested URLs
 * loaded successfully over HTTPS but redirected to
 * https://www.beenverified.com/rf/ (HTTP 200, title "Search - BeenVerified").
 * The returned application shell explicitly exposed HCAPTCHA_SITE_KEY and
 * TURNSTILE_SITE_KEY environment values. The requested opt-out routes did not
 * expose a directly inspectable server-rendered form; JavaScript renders the
 * application after load. No public opt-out API was identified in the loaded
 * application shell or the inspected bundle.
 *
 * ANTI-BOT STATUS (verified 2026-09-09): Because the live application
 * advertises hCaptcha and Cloudflare Turnstile, this adapter detects active
 * challenge markers in the rendered HTML and fails closed with
 * "requires_manual_verification". It never attempts to solve or bypass a
 * challenge. Since BeenVerified requires searching for a matching listing
 * before opting out, search() is implemented as the first step. A listing URL
 * and form field selectors could not be verified without passing the site's
 * anti-bot/application gate, so the adapter deliberately does not guess them.
 *
 * Required fields are the minimum identity data needed to begin the documented
 * name/address search flow. No final submission is automated: this adapter is
 * dry-run-only and returns before clicking any submit control.
 */
export class BeenVerifiedAdapter implements BrokerAdapter {
  readonly brokerId = "beenverified";
  readonly brokerName = "BeenVerified";
  readonly complianceEmail = "privacy@beenverified.com";
  readonly legalEntityName = "BeenVerified, LLC (The Lifetime Value Co. LLC)";
  readonly complianceSource = "beenverified.com/faq/privacy/ (updated 2026-09-09), verified 2026-12-14";
  readonly sharedPortalFamily = {
    portalName: "BeenVerified Family",
    relatedBrands: ["BeenVerified", "NumberGuru", "PeopleSmart", "Bumper"],
  } as const;
  readonly method = "form" as const;
  readonly searchUrl = "https://beenverified.com/app/optout/search";
  readonly optOutUrl = "https://beenverified.com/app/optout/address-search";
  readonly requiredFields = ["firstName", "lastName", "addresses"] as const;
  readonly searchCapability = "blocked_manual" as const;
  readonly searchCapabilityReason =
    "Cloudflare JS check + hCaptcha/Turnstile SPA blocks automated search; search manually via Opt-Out ↗.";
  readonly optOutCapability = "manual_captcha" as const;
  readonly optOutCapabilityReason =
    "BeenVerified opt-out search requires solving hCaptcha/Turnstile and confirming by email.";

  async search(_page: Page, _profile: Partial<PiiProfile>): Promise<SearchCandidate[]> {
    throw new SearchBlockedError(
      "ANTIBOT_BLOCKED",
      "BeenVerified search is protected by Cloudflare + hCaptcha/Turnstile — did not send PII; open Opt-Out ↗ manually.",
      { transport: "none", targetUrl: this.searchUrl },
    );
  }

  async optOut(page: Page, profile: Partial<PiiProfile>): Promise<RemovalResult> {
    const timestamp = new Date().toISOString();
    if (!profile.firstName || !profile.lastName || !profile.addresses?.[0]) {
      return this.fail(timestamp, "Missing required name or address fields");
    }

    await page.goto(this.optOutUrl, { waitUntil: "domcontentloaded" });
    if (await hasAntiBotMarkerOnPage(page)) {
      return {
        broker: this.brokerId,
        status: "requires_manual_verification",
        timestamp,
        evidence: {
          reason: "BeenVerified hCaptcha/Cloudflare Turnstile challenge markers detected; automation does not bypass anti-bot controls",
          dryRun: true,
        },
      };
    }

    return this.fail(
      timestamp,
      "BeenVerified opt-out form/listing selectors were not safely verifiable; no request submitted",
    );
  }

  private fail(timestamp: string, error: string): RemovalResult {
    return {
      broker: this.brokerId,
      status: "failed",
      timestamp,
      evidence: { dryRun: true },
      error,
    };
  }
}
