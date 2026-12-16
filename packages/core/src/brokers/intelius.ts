import type { Page } from "playwright";
import type { PiiProfile } from "../pii.js";
import {
  SearchBlockedError,
  type BrokerAdapter,
  type RemovalResult,
  type SearchRequestDescription,
} from "./types.js";
import type { SearchCandidate } from "./matching.js";
import {
  isBlockingInterstitialHtml,
  isExplicitRateLimitResponse,
} from "./detection.js";
import { toUsStateCode } from "./us-states.js";
import * as cheerio from "cheerio";

function slugPart(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

/**
 * Builds Intelius's public people-search directory URL using name plus optional
 * 2-letter state code. Never transmits street address, city, ZIP, DOB, email,
 * or phone during search.
 */
export function buildInteliusSearchUrl(minimalProfile: Partial<PiiProfile>): string {
  const first = slugPart(minimalProfile.firstName ?? "");
  const last = slugPart(minimalProfile.lastName ?? "");
  const nameSlug = `${first}-${last}`;
  const stateCode = toUsStateCode(minimalProfile.addresses?.[0]?.state);
  if (stateCode) {
    return `https://www.intelius.com/people-search/${encodeURIComponent(nameSlug)}/${stateCode.toLowerCase()}/`;
  }
  return `https://www.intelius.com/people-search/${encodeURIComponent(nameSlug)}/`;
}

/**
 * Parses Intelius's public people-search HTML (`li.card.result-person` cards)
 * verified live 2026-12-11 against https://www.intelius.com/people-search/john-smith/wa/
 * (saved at src/brokers/__fixtures__/intelius-john-smith-wa.html).
 */
export function parseInteliusResults(html: string): SearchCandidate[] {
  const $ = cheerio.load(html);
  const candidates: SearchCandidate[] = [];

  $("li.card.result-person").each((idx, el) => {
    const $card = $(el);
    const reportId = $card.attr("data-report-id")?.trim();
    const viewHref = $card.find("a.view[href], a[href*='/search/']").first().attr("href")?.trim();
    const candidateId = reportId || viewHref || $card.attr("id")?.trim() || `intelius-${idx}`;

    const observedName =
      $card.attr("data-name")?.trim() ||
      $card
        .find("h3")
        .first()
        .clone()
        .children()
        .remove()
        .end()
        .text()
        .replace(/,\s*\d+\+?\s*$/, "")
        .trim() ||
      undefined;

    const observedAgeRange = $card.attr("data-age")?.trim() || undefined;
    const observedCity =
      $card.attr("data-city")?.trim() || $card.find(".city-name").first().text().trim() || undefined;
    const observedState = $card.attr("data-state")?.trim()?.toUpperCase() || undefined;

    const observedRelatives: string[] = [];
    $card.find(".result-facts").each((_i, factEl) => {
      const txt = $(factEl).text().replace(/\s+/g, " ").trim();
      const relMatch = /Possible relatives:\s*(.+)$/i.exec(txt);
      if (relMatch) {
        for (const piece of relMatch[1].split(",")) {
          const cleaned = piece.trim();
          if (cleaned && cleaned !== observedName && !observedRelatives.includes(cleaned)) {
            observedRelatives.push(cleaned);
          }
        }
      }
    });

    const extra: Record<string, string> = {};
    $card.find(".result-facts.muted span").each((_i, spanEl) => {
      const txt = $(spanEl).text().replace(/\s+/g, " ").trim();
      const phoneM = /^Phone numbers:\s*(\d+)/i.exec(txt);
      const addrM = /^Addresses:\s*(\d+)/i.exec(txt);
      const emailM = /^Emails:\s*(\d+)/i.exec(txt);
      if (phoneM) extra.phoneCount = phoneM[1];
      if (addrM) extra.addressCount = addrM[1];
      if (emailM) extra.emailCount = emailM[1];
    });

    const profileUrl = viewHref
      ? viewHref.startsWith("http")
        ? viewHref
        : `https://www.intelius.com${viewHref}`
      : "https://www.intelius.com/people-search/";

    candidates.push({
      candidateId,
      profileUrl,
      observedName,
      observedAgeRange,
      observedCity,
      observedState,
      observedRelatives: observedRelatives.length > 0 ? observedRelatives : undefined,
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
    });
  });

  return candidates;
}

/**
 * Intelius / PeopleConnect opt-out adapter.
 *
 * SEARCH (verified live 2026-12-11): `https://www.intelius.com/people-search/{first}-{last}/{st}/`
 * returns public `li.card.result-person` directory listings directly in Playwright.
 * OPT-OUT (verified 2026-09-09): PeopleConnect Suppression Center is login-gated;
 * account creation and login are intentionally not automated.
 */
export class InteliusAdapter implements BrokerAdapter {
  readonly brokerId = "intelius";
  readonly brokerName = "Intelius";
  readonly complianceEmail = "privacy@intelius.com";
  readonly legalEntityName = "Intelius, LLC";
  readonly complianceSource = "intelius.com/privacy-policy (revised 2026-09-29), verified 2026-12-14";
  readonly sharedPortalFamily = {
    portalName: "PeopleConnect Suppression Center",
    portalUrl: "https://suppression.peopleconnect.us/",
    relatedBrands: ["Intelius", "InstantCheckmate", "TruthFinder", "AnyWho", "ZabaSearch", "US Search"],
    exclusions: ["Classmates.com"],
  } as const;
  readonly method = "form" as const;
  readonly searchUrl = "https://www.intelius.com/people-search/";
  readonly optOutUrl = "https://suppression.peopleconnect.us/login";
  readonly requiredFields = [] as const;
  readonly searchFields = ["firstName", "lastName", "addresses"] as const;
  readonly searchCapability = "working" as const;
  readonly searchCapabilityReason = "Live Playwright people-search directory (name + state).";
  readonly optOutCapability = "manual_account" as const;
  readonly optOutCapabilityReason =
    "PeopleConnect Suppression Center requires signing in with your own account at suppression.peopleconnect.us/login.";

  describeSearchRequest(minimalProfile: Partial<PiiProfile>): SearchRequestDescription {
    const stateCode = toUsStateCode(minimalProfile.addresses?.[0]?.state);
    const valuesSent: Record<string, string> = {};
    if (minimalProfile.firstName) valuesSent.firstName = minimalProfile.firstName;
    if (minimalProfile.lastName) valuesSent.lastName = minimalProfile.lastName;
    if (stateCode) valuesSent.state = stateCode;
    return {
      targetUrl: buildInteliusSearchUrl(minimalProfile),
      transport: "playwright",
      fieldsSent: stateCode ? ["firstName", "lastName", "addresses"] : ["firstName", "lastName"],
      valuesSent,
    };
  }

  async search(page: Page, minimalProfile: Partial<PiiProfile>): Promise<SearchCandidate[]> {
    const firstName = minimalProfile.firstName?.trim();
    const lastName = minimalProfile.lastName?.trim();
    if (!firstName || !lastName) return [];

    const targetUrl = buildInteliusSearchUrl(minimalProfile);
    try {
      const res = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
      await page.waitForTimeout(1200);
      const status = res?.status() ?? 0;
      const html = await page.content();

      if (isExplicitRateLimitResponse(status, html)) {
        throw new SearchBlockedError(
          "WAF_RATE_LIMITED",
          `Intelius rate-limited the search request (HTTP ${status || "limit"}).`,
          { transport: "playwright", targetUrl },
        );
      }

      if (status === 403 || isBlockingInterstitialHtml(html)) {
        throw new SearchBlockedError(
          "ANTIBOT_BLOCKED",
          `Intelius returned HTTP ${status || "challenge"} / anti-bot check on search.`,
          { transport: "playwright", targetUrl },
        );
      }

      // Intelius returns a clean HTTP 404 page ("Something went wrong. That page is not found.")
      // when no people-search directory entries exist for the requested name/state.
      if (status === 404) {
        return [];
      }

      if (status < 200 || status >= 400) {
        throw new SearchBlockedError(
          "SEARCH_FAILED",
          `Intelius returned unexpected HTTP ${status || "unknown"} on search.`,
          { transport: "playwright", targetUrl },
        );
      }

      const parsed = parseInteliusResults(html);
      if (parsed.length > 0) {
        return parsed;
      }

      if (/no results|not found|0 results|couldn't find/i.test(html)) {
        return [];
      }

      throw new SearchBlockedError(
        "UNVERIFIED_RESULT_DOM",
        "Intelius returned HTTP 200 without recognizable result cards or an empty-search marker.",
        { transport: "playwright", targetUrl },
      );
    } catch (err) {
      if (err instanceof SearchBlockedError) throw err;
      throw new SearchBlockedError(
        "SEARCH_FAILED",
        "Intelius search navigation failed.",
        { transport: "playwright", targetUrl, cause: err },
      );
    }
  }

  async optOut(_page: Page, _profile: Partial<PiiProfile>): Promise<RemovalResult> {
    const timestamp = new Date().toISOString();

    return {
      broker: this.brokerId,
      status: "requires_manual_verification",
      timestamp,
      evidence: {
        reason:
          "PeopleConnect suppression flow is login-gated: a real account/session is required; no anonymous opt-out form or public API was verified, and account creation/login is intentionally not automated",
        loginUrl: this.optOutUrl,
        antiBot:
          "Cloudflare challenge resources were observed on Intelius and a Cloudflare client-side challenge script was present in the PeopleConnect suppression shell; bypass is not attempted",
      },
    };
  }
}
