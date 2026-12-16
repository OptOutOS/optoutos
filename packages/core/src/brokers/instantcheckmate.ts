import type { Page } from "playwright";
import * as cheerio from "cheerio";
import type { PiiProfile } from "../pii.js";
import type { SearchCandidate } from "./matching.js";
import {
  hasAntiBotMarkerOnPage,
  isBlockingInterstitialHtml,
  isExplicitRateLimitResponse,
  resolveSafeBrokerListingUrl,
} from "./detection.js";
import { toUsStateCode } from "./us-states.js";
import {
  SearchBlockedError,
  type BrokerAdapter,
  type RemovalResult,
  type SearchRequestDescription,
} from "./types.js";

function slugPart(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

/**
 * Builds Instant Checkmate's public people-search URL with name and optional
 * state only. Street, city, ZIP, DOB, email, and phone are never transmitted.
 */
export function buildInstantCheckmateSearchUrl(minimalProfile: Partial<PiiProfile>): string {
  const nameSlug = `${slugPart(minimalProfile.firstName ?? "")}-${slugPart(minimalProfile.lastName ?? "")}`;
  const stateCode = toUsStateCode(minimalProfile.addresses?.[0]?.state);
  return stateCode
    ? `https://www.instantcheckmate.com/people/${encodeURIComponent(nameSlug)}/${stateCode.toLowerCase()}/`
    : `https://www.instantcheckmate.com/people/${encodeURIComponent(nameSlug)}/`;
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function stateFromHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const match = /\/states\/([a-z]{2})(?:\/|$)/i.exec(href);
  return match?.[1]?.toUpperCase();
}

function cityStateFromText(value: string): { city?: string; state?: string } {
  const text = cleanText(value);
  const match = /^(.*?)(?:,\s*|\s+)([A-Z]{2})$/i.exec(text);
  if (!match) return {};
  return {
    ...(cleanText(match[1]) ? { city: cleanText(match[1]) } : {}),
    state: match[2].toUpperCase(),
  };
}

/** Parses Instant Checkmate's public `article.rgv2-result` directory cards. */
export function parseInstantCheckmateResults(html: string): SearchCandidate[] {
  const $ = cheerio.load(html);
  const candidates: SearchCandidate[] = [];

  $("article.rgv2-result").each((idx, element) => {
    const $card = $(element);
    const $cta = $card.find("a.rgv2-rec__cta[href]").first();
    const ctaHref = $cta.attr("href")?.trim();
    const profileUrl = resolveSafeBrokerListingUrl(ctaHref, "https://www.instantcheckmate.com", [
      "/search/",
      "/people/",
    ]);
    const reportId = $card.attr("data-report-id")?.trim();
    const elementId = $card.attr("id")?.trim();
    const candidateId = reportId || elementId || profileUrl || `instantcheckmate-${idx}`;

    const $name = $card.find("h2.rgv2-rec__name").first();
    const nameText = cleanText($name.text());
    const ageInName = /,\s*(?:Age\s*)?(\d+\+?)\s*$/i.exec(nameText)?.[1];
    const observedName = nameText
      .replace(/,\s*(?:Age\s*)?\d+\+?\s*$/i, "")
      .trim();

    let observedAgeRange = $card.attr("data-age")?.trim() || ageInName;
    let queryCity: string | undefined;
    let queryState: string | undefined;
    if (profileUrl) {
      try {
        const ctaUrl = new URL(profileUrl);
        queryCity = ctaUrl.searchParams.get("city")?.trim() || undefined;
        queryState = toUsStateCode(ctaUrl.searchParams.get("state")?.trim());
        observedAgeRange ||= ctaUrl.searchParams.get("age")?.trim() || undefined;
      } catch {
        // Ignore unexpected URL parse errors after validation.
      }
    }

    let observedCity = queryCity;
    let observedState = queryState;
    if (!observedCity || !observedState) {
      $card.find(".rgv2-rec__fact").each((_factIndex, factElement) => {
        const $fact = $(factElement);
        if (!/Lives in/i.test($fact.find(".rgv2-rec__fact-label").first().text())) return;
        const $value = $fact.find(".rgv2-rec__fact-value").first();
        const linkedState = toUsStateCode(stateFromHref($value.find('a[href*="/states/"]').first().attr("href")));
        const fromText = cityStateFromText($value.text());
        observedCity ||= fromText.city;
        observedState ||= linkedState || toUsStateCode(fromText.state);
      });
    }
    if (!observedCity || !observedState) {
      const $meta = $card.find(".rgv2-rec__meta").first();
      const metaText = cleanText($meta.text());
      const stateLink = toUsStateCode(stateFromHref($meta.find('a[href*="/states/"]').first().attr("href")));
      const fromText = cityStateFromText(metaText);
      observedCity ||= fromText.city;
      observedState ||= stateLink || toUsStateCode(fromText.state);
    }

    const observedRelatives: string[] = [];
    const seenRelatives = new Set<string>();
    const selfNameKey = observedName ? observedName.replace(/\s+/g, " ").trim().toLowerCase() : undefined;
    $card.find(".rgv2-rec__fact").each((_factIndex, factElement) => {
      const $fact = $(factElement);
      if (!/Related to/i.test($fact.find(".rgv2-rec__fact-label").first().text())) return;
      const names = $fact.find(".rgv2-rec__rel").map((_i, rel) => cleanText($(rel).text())).get();
      const values = names.length > 0
        ? names
        : $fact.find(".rgv2-rec__fact-value").first().text().split(",").map(cleanText);
      for (const relative of values) {
        const key = relative.toLowerCase();
        if (relative && key !== selfNameKey && !seenRelatives.has(key)) {
          seenRelatives.add(key);
          observedRelatives.push(relative);
        }
      }
    });

    const aliasMatch = /Also known as\s+(.+)$/i.exec(cleanText($card.find(".rgv2-rec__meta").text()));
    const aliases = aliasMatch?.[1]?.trim();
    candidates.push({
      candidateId,
      ...(profileUrl ? { profileUrl } : {}),
      ...(observedName ? { observedName } : {}),
      ...(observedAgeRange ? { observedAgeRange } : {}),
      ...(observedCity ? { observedCity } : {}),
      ...(observedState ? { observedState } : {}),
      ...(observedRelatives.length > 0 ? { observedRelatives } : {}),
      ...(aliases ? { extra: { aliases } } : {}),
    });
  });

  return candidates;
}

/** Instant Checkmate public-search and PeopleConnect manual opt-out adapter. */
export class InstantCheckmateAdapter implements BrokerAdapter {
  readonly brokerId = "instantcheckmate";
  readonly brokerName = "Instant Checkmate";
  readonly complianceEmail = "privacy@instantcheckmate.com";
  readonly legalEntityName = "Instant Checkmate, LLC";
  readonly complianceSource = "instantcheckmate.com/privacy-policy/, verified 2026-12-15";
  readonly sharedPortalFamily = {
    portalName: "PeopleConnect Suppression Center",
    portalUrl: "https://suppression.peopleconnect.us/",
    relatedBrands: ["Intelius", "InstantCheckmate", "TruthFinder", "ZabaSearch", "US Search"],
    exclusions: ["Classmates.com"],
  } as const;
  readonly method = "form" as const;
  readonly searchUrl = "https://www.instantcheckmate.com/people/";
  readonly optOutUrl = "https://suppression.peopleconnect.us/login";
  readonly requiredFields = [] as const;
  readonly searchFields = ["firstName", "lastName", "addresses"] as const;
  readonly searchCapability = "working" as const;
  readonly searchCapabilityReason = "Live Playwright people-search directory (name + state) on www.instantcheckmate.com.";
  readonly optOutCapability = "manual_account" as const;
  readonly optOutCapabilityReason =
    "PeopleConnect Suppression Center requires signing in with your own account at suppression.peopleconnect.us/login, or use the match-gated compliance email workflow (privacy@instantcheckmate.com).";

  describeSearchRequest(minimalProfile: Partial<PiiProfile>): SearchRequestDescription {
    const stateCode = toUsStateCode(minimalProfile.addresses?.[0]?.state);
    const valuesSent: Record<string, string> = {};
    if (minimalProfile.firstName) valuesSent.firstName = minimalProfile.firstName;
    if (minimalProfile.lastName) valuesSent.lastName = minimalProfile.lastName;
    if (stateCode) valuesSent.state = stateCode;
    return {
      targetUrl: buildInstantCheckmateSearchUrl(minimalProfile),
      transport: "playwright",
      fieldsSent: stateCode ? ["firstName", "lastName", "addresses"] : ["firstName", "lastName"],
      valuesSent,
    };
  }

  async search(page: Page, minimalProfile: Partial<PiiProfile>): Promise<SearchCandidate[]> {
    if (!minimalProfile.firstName?.trim() || !minimalProfile.lastName?.trim()) return [];
    const targetUrl = buildInstantCheckmateSearchUrl(minimalProfile);
    try {
      const response = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
      await page.waitForTimeout(1200);
      const status = response?.status() ?? 0;
      const html = await page.content();
      if (isExplicitRateLimitResponse(status, html)) {
        throw new SearchBlockedError(
          "WAF_RATE_LIMITED",
          `Instant Checkmate returned HTTP ${status || "unknown"} or an explicit rate-limit response.`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 403 || isBlockingInterstitialHtml(html)) {
        throw new SearchBlockedError(
          "ANTIBOT_BLOCKED",
          `Instant Checkmate returned HTTP ${status || "challenge"} or an active anti-bot interstitial.`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 0 || status >= 500 || (status !== 200 && status !== 404)) {
        throw new SearchBlockedError(
          "SEARCH_FAILED",
          `Instant Checkmate returned unexpected HTTP ${status || "no-response"} on search.`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 404) return [];
      const results = parseInstantCheckmateResults(html);
      if (results.length > 0) return results;
      if (await hasAntiBotMarkerOnPage(page)) {
        throw new SearchBlockedError(
          "ANTIBOT_BLOCKED",
          "Instant Checkmate returned an anti-bot marker without search results.",
          { transport: "playwright", targetUrl },
        );
      }
      if (/\bno results\b|\b0 results\b|\bnot found\b|couldn(?:'|&#39;|&#x27;)t find/i.test(html)) {
        return [];
      }
      throw new SearchBlockedError(
        "UNVERIFIED_RESULT_DOM",
        "Instant Checkmate returned HTTP 200 without recognizable result cards or a verified no-results state.",
        { transport: "playwright", targetUrl },
      );
    } catch (err) {
      if (err instanceof SearchBlockedError) throw err;
      throw new SearchBlockedError(
        "SEARCH_FAILED",
        "Instant Checkmate search navigation failed.",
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
        reason: "PeopleConnect Suppression Center requires an account; automated login and removal are not performed",
        loginUrl: this.optOutUrl,
      },
    };
  }
}
