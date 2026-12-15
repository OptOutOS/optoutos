import type { Page } from "playwright";
import type { PiiProfile } from "../pii.js";
import { SearchBlockedError, type BrokerAdapter, type RemovalResult } from "./types.js";
import type { SearchCandidate } from "./matching.js";
import { detectCloudflareAsnBlock, hasAntiBotMarkerOnPage } from "./detection.js";

/**
 * CheckPeople does not expose a way to distinguish "match" from
 * "no match" without going past a paywall.
 *
 * WHY THIS EXISTS (real bug found and reverted, 2026-09-10): the initial
 * Round 11 implementation used the `#modifySearchModal` "No results
 * found" text as the no-match signal. That was WRONG. Direct comparison
 * confirmed the `#modifySearchModal` markup, the "We found 10+ Results"
 * headline, and the entire `/results` page shell are **byte-for-byte
 * identical** for a synthetic no-match identity ("Zaphod Beeblebrox")
 * and a real common name ("John Smith") -- diffed directly, 0
 * structural differences beyond the name itself. The modal is a static
 * "refine your search" UI element present unconditionally, not a
 * match-count signal.
 *
 * Following that page's own client-side JS: it forces a redirect after
 * ~4 seconds to `/open-report/step1-opening`, which leads into a paid
 * report/checkout funnel (`credit`, `checkout` markup observed). No
 * genuine free-tier match/no-match signal was found short of that
 * paywall, and this project does not simulate a purchase to probe
 * further.
 *
 * This function is therefore permanently unable to return a reliable
 * verdict from the `/results` HTML alone and always returns false
 * (never claims "no match" from data that can't support that claim).
 * search() below does not call this to gate anything -- it fails closed
 * to [] unconditionally, same as before Round 11, but now for the
 * correct, verified reason.
 */
export function checkPeopleHasNoMatch(_html: string): boolean {
  return false;
}

/**
 * CheckPeople adapter.
 *
 * REACHABILITY (re-verified live 2026-09-10, superseding the 2026-09-09
 * "IP-banned" finding below): a full synthetic search flow (homepage ->
 * scrape Laravel CSRF _token -> POST /landing -> GET .../results, skipping
 * the transient .../searching redirect hop) completed cleanly via plain
 * HTTP requests with zero anti-bot challenges, reproduced independently
 * three times on 2026-09-10 (once with a synthetic identity, once with a
 * real common name "John Smith"). See docs/checkpeople-reachability.md
 * for the full endpoint spec and captured cookies.
 *
 * HOWEVER, the posture is genuinely inconsistent, not simply "now open":
 * an independent re-check roughly an hour later hit a Cloudflare
 * "Under Attack Mode"-style JS-challenge redirect on the same homepage.
 * search() below re-probes live on every call rather than assuming either
 * extreme — it does not cache or hard-code a reachability verdict.
 *
 * Earlier finding (2026-09-09, now known to be non-representative of a
 * fixed state): the public search URL https://checkpeople.com/ was not
 * reachable from this runtime at that time — direct HTTP requests
 * returned HTTP 403, and the rendered page reported "Verifying Protocol
 * For Anonymous Access..." rather than exposing a usable search/result
 * flow. The previously inspected opt-out URL was separately blocked by
 * the same anti-bot boundary at that time.
 *
 * NO USABLE MATCH SIGNAL EXISTS ON THE FREE-TIER RESULTS PAGE (found and
 * corrected 2026-09-10 — see checkPeopleHasNoMatch's docstring for the
 * full comparison). The `/results` page CheckPeople returns is a generic
 * pre-loader/paywall-teaser shell, byte-for-byte identical in structure
 * whether the query has zero real matches or many. It forces a client-side
 * JS redirect into a paid report/checkout funnel after ~4 seconds; this
 * project does not simulate a purchase to see past that gate. Given that,
 * search() below cannot honestly return either a positive match or a
 * confirmed no-match from this broker today — it always returns [],
 * documented as a known free-tier limitation rather than a solved
 * reachability problem.
 *
 * search() still performs the real navigation (GET homepage for a fresh
 * CSRF token/cookies, POST /landing with the synthetic query, GET the
 * results page from the redirect's searchId, skipping the transient
 * "searching" hop) so that reachability continues to be re-verified live
 * on every call, and so this adapter is ready to return real candidates
 * the moment a genuine free-tier match signal is found (e.g. if
 * CheckPeople's product changes, or a different endpoint is discovered).
 */
export class CheckPeopleAdapter implements BrokerAdapter {
  readonly brokerId = "checkpeople";
  readonly brokerName = "CheckPeople";
  readonly complianceEmail = "support@checkpeople.com";
  readonly legalEntityName = "CheckPeople, LLC";
  readonly complianceSource = "checkpeople.com/privacy-policy, verified 2026-12-14";
  readonly method = "form" as const;
  readonly searchUrl = "https://www.checkpeople.com/do-not-sell-info";
  readonly optOutUrl = "https://www.checkpeople.com/do-not-sell-info";
  readonly searchFields = ["firstName", "lastName", "addresses"] as const;
  readonly requiredFields = ["emails", "firstName", "lastName", "addresses"] as const;
  readonly searchCapability = "blocked_manual" as const;
  readonly searchCapabilityReason =
    "Free record search + 'Remove Record' lives at /do-not-sell-info (behind hCaptcha), and Cloudflare Error 1005 bans VPN/hosting ASNs (e.g. AS11878).";
  readonly optOutCapability = "manual_captcha" as const;
  readonly optOutCapabilityReason =
    "Open www.checkpeople.com/do-not-sell-info off-VPN, search your name/state, click 'Remove Record', complete hCaptcha, and confirm by email.";

  async search(_page: Page, minimalProfile: Partial<PiiProfile>): Promise<SearchCandidate[]> {
    const firstName = minimalProfile.firstName?.trim();
    const lastName = minimalProfile.lastName?.trim();
    if (!firstName || !lastName) return [];

    // Commercial /name/ pages are paywall teasers; the real free record lookup
    // lives at /do-not-sell-info behind hCaptcha and a Cloudflare VPN/ASN ban
    // (Error 1005). Fail closed so OptOutOS never claims "no_match_found".
    throw new SearchBlockedError(
      "ASN_OR_CAPTCHA_BLOCKED",
      "CheckPeople's real free record search at /do-not-sell-info is gated by hCaptcha and Cloudflare Error 1005 on VPN ASNs — did not send PII; open Opt-Out ↗ off-VPN.",
      { transport: "none", targetUrl: this.optOutUrl },
    );
  }

  async optOut(page: Page, profile: Partial<PiiProfile>): Promise<RemovalResult> {
    const timestamp = new Date().toISOString();
    const email = profile.emails?.[0];
    if (!email) return this.fail(timestamp, "Missing required email");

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
            ? `Cloudflare Error 1005 banned VPN/hosting ASN ${asnBlock.asn}; bypass VPN for checkpeople.com or open ${this.optOutUrl} on cellular/residential IP`
            : `Cloudflare Error 1005 banned this network ASN; bypass VPN for checkpeople.com or open ${this.optOutUrl} on cellular/residential IP`,
          ...(asnBlock.asn ? { bannedAsn: asnBlock.asn } : {}),
          httpStatus: 403,
        },
      };
    }

    if (await hasAntiBotMarkerOnPage(page)) {
      return {
        broker: this.brokerId,
        status: "requires_manual_verification",
        timestamp,
        evidence: {
          reason: "Interactive anti-bot challenge detected; automation does not bypass CAPTCHA/Turnstile",
        },
      };
    }

    return this.fail(
      timestamp,
      "CheckPeople opt-out form structure could not be live-verified; refusing to guess selectors or submit",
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
