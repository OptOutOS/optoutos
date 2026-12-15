import type { Page } from "playwright";
import type { PiiProfile } from "../pii.js";
import { SearchBlockedError, type BrokerAdapter, type RemovalResult } from "./types.js";
import type { SearchCandidate } from "./matching.js";

/**
 * InfoTracer opt-out adapter.
 *
 * Live verification on 2026-09-09:
 * - DNS resolved infotracer.com.
 * - The distinct public search page https://infotracer.com/ was reachable
 *   (HTTP 200) and visibly exposed a name form with the observed fields
 *   firstname, lastname, optional city, state, and a POST action under
 *   /loading/?ltid=home&mercSubId=home-name&type=name&searchTab=name.
 * - A dummy John Smith / Seattle, WA submission did not produce a verified
 *   public result listing in this runtime: the POST was rejected with HTTP
 *   400. Therefore no result-listing structure or candidate fields were
 *   observed, and search() fails closed with [].
 * - The opt-out URL separately displays InfoTracer's "Are you human?" gate
 *   with #are-you and bot-token-* fields; this adapter never bypasses it.
 *
 * The reachable search form is not sufficient to claim a match: only broker-
 * observed result records may be returned, so this adapter does not fabricate
 * candidates from the form or from the 400 response.
 */
export class InfoTracerAdapter implements BrokerAdapter {
  readonly brokerId = "infotracer";
  readonly brokerName = "InfoTracer";
  readonly complianceEmail = "privacy@infotracer.com";
  readonly legalEntityName = "InfoPay, Inc.";
  readonly complianceSource = "infotracer.com/privacy/ (effective 2026-08-19), verified 2026-12-14";
  readonly sharedPortalFamily = {
    portalName: "InfoPay / InfoTracer",
    relatedBrands: ["InfoTracer", "StateRecords.org"],
  } as const;
  readonly method = "form" as const;
  readonly searchUrl = "https://infotracer.com/do-not-sell-share-my-personal-information/";
  readonly optOutUrl = "https://infotracer.com/do-not-sell-share-my-personal-information/";
  readonly searchFields = ["firstName", "lastName", "addresses"] as const;
  readonly requiredFields = [] as const;
  readonly searchCapability = "blocked_manual" as const;
  readonly searchCapabilityReason =
    "Free record-lookup form exists at members.infotracer.com/removeMyData/ (via /do-not-sell-share-my-personal-information/) gated by Cloudflare Turnstile.";
  readonly optOutCapability = "manual_captcha" as const;
  readonly optOutCapabilityReason =
    "InfoTracer's record lookup & opt-out at /do-not-sell-share-my-personal-information/ is gated by Cloudflare Turnstile (email privacy@infotracer.com also accepted).";

  async search(_page: Page, _minimalProfile: Partial<PiiProfile>): Promise<SearchCandidate[]> {
    throw new SearchBlockedError(
      "TURNSTILE_CHALLENGE",
      "InfoTracer free record search at members.infotracer.com/removeMyData/ requires solving Cloudflare Turnstile — open Opt-Out ↗ or configure Turnstile automation.",
      { transport: "none", targetUrl: this.optOutUrl },
    );
  }

  async optOut(page: Page, _profile: Partial<PiiProfile>): Promise<RemovalResult> {
    const timestamp = new Date().toISOString();
    await page.goto(this.optOutUrl, { waitUntil: "domcontentloaded" });

    const challengeForm = page.locator("#are-you");
    const csrfField = page.locator('[name="_csrf-frontend"]');
    const botTokenField = page.locator('[name^="bot-token-"]');
    const bodyText = await page.locator("body").innerText().catch(() => "");
    const humanVerification = /are you human|extra human verification/i.test(bodyText);

    if (((await challengeForm.count()) > 0 && (await botTokenField.count()) > 0) || humanVerification) {
      return {
        broker: this.brokerId,
        status: "requires_manual_verification",
        timestamp,
        evidence: {
          reason: "InfoTracer interactive human-verification gate detected; automation does not bypass anti-bot checks",
          challengeFormObserved: (await challengeForm.count()) > 0,
          csrfFieldObserved: (await csrfField.count()) > 0,
          botTokenFieldObserved: (await botTokenField.count()) > 0,
        },
      };
    }

    return {
      broker: this.brokerId,
      status: "failed",
      timestamp,
      evidence: {},
      error: "Opt-out page structure changed: neither the verified human-verification gate nor a verified removal form was found",
    };
  }
}
