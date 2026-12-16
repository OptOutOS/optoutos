import type { Page } from "playwright";
import * as cheerio from "cheerio";
import type { PiiProfile } from "../pii.js";
import type { SearchCandidate } from "./matching.js";
import {
  SearchBlockedError,
  type BrokerAdapter,
  type RemovalResult,
  type SearchRequestDescription,
} from "./types.js";
import {
  hasAntiBotMarkerOnPage,
  isBlockingInterstitialHtml,
  isExplicitRateLimitResponse,
  resolveSafeBrokerListingUrl,
} from "./detection.js";
import { toUsStateCode } from "./us-states.js";

function slugPart(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

/**
 * Builds TruthFinder's public people-search URL using name plus optional
 * 2-letter state code only. Never transmits street, city, ZIP, DOB, email,
 * or phone during search.
 */
export function buildTruthFinderSearchUrl(minimalProfile: Partial<PiiProfile>): string {
  const nameSlug = `${slugPart(minimalProfile.firstName ?? "")}-${slugPart(minimalProfile.lastName ?? "")}`;
  const stateCode = toUsStateCode(minimalProfile.addresses?.[0]?.state);
  if (stateCode) {
    return `https://www.truthfinder.com/people-search/${encodeURIComponent(nameSlug)}/${stateCode.toLowerCase()}/`;
  }
  return `https://www.truthfinder.com/people-search/${encodeURIComponent(nameSlug)}/`;
}

function parsedUrl(href: string | undefined): URL | undefined {
  if (!href) return undefined;
  try {
    return new URL(href, "https://www.truthfinder.com");
  } catch {
    return undefined;
  }
}

/** Parses TruthFinder public `article.rg-result-card` directory entries. */
export function parseTruthFinderResults(html: string): SearchCandidate[] {
  const $ = cheerio.load(html);
  const candidates: SearchCandidate[] = [];

  $("article.rg-result-card").each((idx, el) => {
    const $card = $(el);
    const ctaHref = $card.find("a.rg-result-card__cta[href]").first().attr("href")?.trim();
    const nameHref = $card.find("a.rg-result-card__name-link[href]").first().attr("href")?.trim();
    const safeCtaUrl = resolveSafeBrokerListingUrl(ctaHref, "https://www.truthfinder.com", [
      "/search/",
      "/people-search/",
    ]);
    const safeNameUrl = resolveSafeBrokerListingUrl(nameHref, "https://www.truthfinder.com", [
      "/search/",
      "/people-search/",
    ]);
    const profileUrl = safeCtaUrl ?? safeNameUrl;
    const ctaParsed = parsedUrl(safeCtaUrl);
    const nameParsed = parsedUrl(safeNameUrl);
    const pid =
      ctaParsed?.searchParams.get("pid")?.trim() ||
      nameParsed?.searchParams.get("pid")?.trim();
    const candidateId =
      $card.attr("data-report-id")?.trim() ||
      pid ||
      $card.attr("id")?.trim() ||
      `truthfinder-${idx}`;

    const nameText =
      $card.find("a.rg-result-card__name-link").first().text().replace(/\s+/g, " ").trim() ||
      $card.find("h3.rg-result-card__name").first().text().replace(/\s+/g, " ").trim();
    const observedName = nameText.replace(/\s*\([^()]*,\s*[A-Z]{2}\)\s*$/, "").trim() || undefined;

    const age = $card.attr("data-age")?.trim() ||
      $card.find(".rg-result-card__age-badge-value").first().text().trim();

    const locationUrl = nameParsed ?? ctaParsed;
    let observedCity = locationUrl?.searchParams.get("city")?.trim() || undefined;
    let observedState = toUsStateCode(locationUrl?.searchParams.get("state")?.trim());
    if (!observedCity || !observedState) {
      const textLocation = /\(([^(),]+),\s*([A-Z]{2})\)\s*$/.exec(nameText);
      if (!observedCity && textLocation?.[1]) observedCity = textLocation[1].trim();
      if (!observedState && textLocation?.[2]) observedState = toUsStateCode(textLocation[2]);
    }
    if (!observedCity) {
      observedCity = $card.find(".rg-result-card__loc-text").first().text().trim() || undefined;
    }
    if (!observedState) {
      const stateText = $card.find(".rg-dir-link").first().text().trim();
      observedState = toUsStateCode(stateText);
    }

    const observedRelatives: string[] = [];
    const seenRelatives = new Set<string>();
    const selfNameKey = observedName?.replace(/\s+/g, " ").trim().toLowerCase();
    $card.find(".rg-result-card__info-line--relatives .rg-result-card__info-line-text").each((_i, relEl) => {
      const text = $(relEl).text().replace(/\s+/g, " ").trim();
      for (const relative of text.split(",")) {
        const cleaned = relative.replace(/\s+/g, " ").trim();
        const key = cleaned.toLowerCase();
        if (cleaned && key !== selfNameKey && !seenRelatives.has(key)) {
          seenRelatives.add(key);
          observedRelatives.push(cleaned);
        }
      }
    });

    candidates.push({
      candidateId,
      ...(profileUrl ? { profileUrl } : {}),
      observedName,
      observedAgeRange: age || undefined,
      observedCity,
      observedState,
      observedRelatives: observedRelatives.length > 0 ? observedRelatives : undefined,
    });
  });

  return candidates;
}

/** TruthFinder / PeopleConnect public-search and manual opt-out adapter. */
export class TruthFinderAdapter implements BrokerAdapter {
  readonly brokerId = "truthfinder";
  readonly brokerName = "TruthFinder";
  readonly complianceEmail = "privacy@truthfinder.com";
  readonly legalEntityName = "TruthFinder, LLC";
  readonly complianceSource = "truthfinder.com/privacy-policy/, verified 2026-12-15";
  readonly sharedPortalFamily = {
    portalName: "PeopleConnect Suppression Center",
    portalUrl: "https://suppression.peopleconnect.us/",
    relatedBrands: ["Intelius", "InstantCheckmate", "TruthFinder", "ZabaSearch", "US Search"],
    exclusions: ["Classmates.com"],
  } as const;
  readonly method = "form" as const;
  readonly searchUrl = "https://www.truthfinder.com/people-search/";
  readonly optOutUrl = "https://suppression.peopleconnect.us/login";
  readonly requiredFields = [] as const;
  readonly searchFields = ["firstName", "lastName", "addresses"] as const;
  readonly searchCapability = "working" as const;
  readonly searchCapabilityReason = "Live Playwright people-search directory (name + state) on www.truthfinder.com.";
  readonly optOutCapability = "manual_account" as const;
  readonly optOutCapabilityReason =
    "PeopleConnect Suppression Center requires signing in with your own account at suppression.peopleconnect.us/login, or use the match-gated compliance email workflow (privacy@truthfinder.com).";

  describeSearchRequest(minimalProfile: Partial<PiiProfile>): SearchRequestDescription {
    const stateCode = toUsStateCode(minimalProfile.addresses?.[0]?.state);
    const valuesSent: Record<string, string> = {};
    if (minimalProfile.firstName) valuesSent.firstName = minimalProfile.firstName;
    if (minimalProfile.lastName) valuesSent.lastName = minimalProfile.lastName;
    if (stateCode) valuesSent.state = stateCode;
    return {
      targetUrl: buildTruthFinderSearchUrl(minimalProfile),
      transport: "playwright",
      fieldsSent: stateCode ? ["firstName", "lastName", "addresses"] : ["firstName", "lastName"],
      valuesSent,
    };
  }

  async search(page: Page, minimalProfile: Partial<PiiProfile>): Promise<SearchCandidate[]> {
    const firstName = minimalProfile.firstName?.trim();
    const lastName = minimalProfile.lastName?.trim();
    if (!firstName || !lastName) return [];

    const targetUrl = buildTruthFinderSearchUrl(minimalProfile);
    try {
      const response = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
      const status = response?.status() ?? 0;
      const html = await page.content();

      if (isExplicitRateLimitResponse(status, html)) {
        throw new SearchBlockedError(
          "WAF_RATE_LIMITED",
          `TruthFinder search was rate limited (HTTP ${status || "response"}).`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 403 || isBlockingInterstitialHtml(html)) {
        throw new SearchBlockedError(
          "ANTIBOT_BLOCKED",
          `TruthFinder search was blocked (HTTP ${status || "anti-bot challenge"}).`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 0 || status >= 500 || (status !== 200 && status !== 404)) {
        throw new SearchBlockedError(
          "SEARCH_FAILED",
          `TruthFinder returned unexpected HTTP ${status || "no-response"} on search.`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 404) return [];
      const parsed = parseTruthFinderResults(html);
      if (parsed.length > 0) return parsed;
      if (await hasAntiBotMarkerOnPage(page)) {
        throw new SearchBlockedError(
          "ANTIBOT_BLOCKED",
          "TruthFinder returned an anti-bot marker without search results.",
          { transport: "playwright", targetUrl },
        );
      }
      if (/\bno results\b|\b0 results\b|\bnot found\b|couldn(?:'|&#39;|&#x27;)t find/i.test(html)) {
        return [];
      }
      throw new SearchBlockedError(
        "UNVERIFIED_RESULT_DOM",
        "TruthFinder returned HTTP 200 without recognizable result cards or a verified no-results state.",
        { transport: "playwright", targetUrl },
      );
    } catch (err) {
      if (err instanceof SearchBlockedError) throw err;
      throw new SearchBlockedError(
        "SEARCH_FAILED",
        "TruthFinder search navigation failed.",
        { transport: "playwright", targetUrl, cause: err },
      );
    }
  }

  async optOut(_page: Page, _profile: Partial<PiiProfile>): Promise<RemovalResult> {
    return {
      broker: this.brokerId,
      status: "requires_manual_verification",
      timestamp: new Date().toISOString(),
      evidence: {
        reason: "PeopleConnect Suppression Center requires signing in with your own account; automated account creation, login, and identity verification are not attempted",
        optOutUrl: this.optOutUrl,
        complianceEmailAvailable: true,
      },
    };
  }
}
