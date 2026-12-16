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
  hasAntiBotMarkerOnPage,
  isBlockingInterstitialHtml,
  isExplicitRateLimitResponse,
  resolveSafeBrokerListingUrl,
} from "./detection.js";
import { toUsStateCode } from "./us-states.js";
import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";

const PEOPLEFINDERS_ORIGIN = "https://www.peoplefinders.com";

function slugPart(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

function titleCaseCity(raw: string): string {
  if (raw !== raw.toLowerCase()) return raw;
  return raw.replace(/(^|\s|[-'])\S/g, (letter) => letter.toUpperCase());
}

/** Build a canonical PeopleFinders search URL with name and optional location only. */
export function buildPeopleFindersSearchUrl(minimalProfile: Partial<PiiProfile>): string {
  const first = slugPart(minimalProfile.firstName ?? "");
  const last = slugPart(minimalProfile.lastName ?? "");
  const name = encodeURIComponent(`${first}-${last}`);
  const address = minimalProfile.addresses?.[0];
  const state = toUsStateCode(address?.state)?.toLowerCase();
  const city = address?.city ? slugPart(address.city) : "";
  if (state && city) return `${PEOPLEFINDERS_ORIGIN}/people/${name}/${state}/${encodeURIComponent(city)}`;
  if (state) return `${PEOPLEFINDERS_ORIGIN}/people/${name}/${state}`;
  return `${PEOPLEFINDERS_ORIGIN}/people/${name}`;
}

function unique(values: string[], exclude?: string): string[] {
  const seen = new Set<string>();
  const excludeKey = exclude ? exclude.replace(/\s+/g, " ").trim().toLowerCase() : undefined;
  const out: string[] = [];
  for (const raw of values) {
    const cleaned = raw.replace(/\s+/g, " ").trim();
    const key = cleaned.toLowerCase();
    if (!cleaned || (excludeKey && key === excludeKey) || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function listItemsAfterLabel($: cheerio.CheerioAPI, label: AnyNode): string[] {
  let $list = $(label).nextAll("ul").first();
  if ($list.length === 0) $list = $(label).parent().next().find("ul").first();
  if ($list.length === 0) $list = $(label).parent().nextAll("ul").first();
  if ($list.length === 0) return [];
  return $list.find("li").map((_idx, item) => $(item).text().replace(/\s+/g, " ").trim()).get();
}

function labeledValues($: cheerio.CheerioAPI, $card: cheerio.Cheerio<AnyNode>, pattern: RegExp): string[] {
  const values: string[] = [];
  $card.find(".text-muted").each((_idx, label) => {
    if (!pattern.test($(label).text().replace(/\s+/g, " ").trim())) return;
    values.push(...listItemsAfterLabel($, label));
  });
  return unique(values);
}

/** Parse public PeopleFinders result cards without inferring absent profile fields. */
export function parsePeopleFindersResults(html: string): SearchCandidate[] {
  const $ = cheerio.load(html);
  const candidates: SearchCandidate[] = [];

  $("a.record").each((idx, element) => {
    const $card = $(element);
    const href = $card.attr("href")?.trim();
    const profileUrl = resolveSafeBrokerListingUrl(href, PEOPLEFINDERS_ORIGIN, [
      "/products/",
      "/people/",
    ]);
    let parsedHref: URL | undefined;
    if (profileUrl) {
      try {
        parsedHref = new URL(profileUrl);
      } catch {
        parsedHref = undefined;
      }
    }

    const nameParts = [
      $card.attr("data-first-name")?.trim(),
      $card.attr("data-middle-name")?.trim(),
      $card.attr("data-last-name")?.trim(),
    ].filter((part): part is string => Boolean(part));
    const title = $card.find("h4.record__title").first().text().replace(/,\s*\d+\+?\s*$/, "").trim();
    const observedName = nameParts.length > 0 ? nameParts.join(" ") : title || undefined;

    const titleText = $card.find("h4.record__title").first().text();
    const observedAgeRange = $card.attr("data-age")?.trim() || titleText.match(/,\s*(\d+\+?)\s*$/)?.[1] || undefined;

    const livedIn = labeledValues($, $card, /^Lived in$/i);
    const cityParam = parsedHref?.searchParams.get("city")?.trim();
    const stateParam = parsedHref?.searchParams.get("state")?.trim();
    let observedCity: string | undefined;
    let observedState: string | undefined;
    if (cityParam && stateParam) {
      observedCity = titleCaseCity(cityParam);
      observedState = toUsStateCode(stateParam);
    }
    if (!observedCity || !observedState) {
      const firstLocation = livedIn.find((item) => /^.+?,\s*[A-Z]{2}$/i.test(item));
      const match = firstLocation?.match(/^(.+?),\s*([A-Z]{2})$/i);
      if (match) {
        const normalizedState = toUsStateCode(match[2]);
        if (normalizedState) {
          observedCity ??= titleCaseCity(match[1].trim());
          observedState ??= normalizedState;
        }
      }
    }

    const relatives = unique(labeledValues($, $card, /^Related to$/i), observedName);
    const aliases = labeledValues($, $card, /^(?:AKAs|Also Known As)$/i);
    const extra: Record<string, string> = {};
    if (livedIn.length > 0) extra.priorAddresses = livedIn.join("; ");
    if (aliases.length > 0) extra.aliases = aliases.join("; ");

    const candidateId = parsedHref?.searchParams.get("id")?.trim()
      || $card.attr("data-instance")?.trim()
      || profileUrl
      || `peoplefinders-${idx}`;

    candidates.push({
      candidateId,
      ...(profileUrl ? { profileUrl } : {}),
      ...(observedName ? { observedName } : {}),
      ...(observedAgeRange ? { observedAgeRange } : {}),
      ...(observedCity ? { observedCity } : {}),
      ...(observedState ? { observedState } : {}),
      ...(relatives.length > 0 ? { observedRelatives: relatives } : {}),
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
    });
  });

  return candidates;
}

/** PeopleFinders public search adapter; opt-out remains manual and match-gated. */
export class PeopleFindersAdapter implements BrokerAdapter {
  readonly brokerId = "peoplefinders";
  readonly brokerName = "PeopleFinders";
  readonly complianceEmail = "customercare@peoplefinders.com";
  readonly legalEntityName = "PeopleFinders, LLC";
  readonly complianceSource = "peoplefinders.com/about/privacy, verified 2026-12-15";
  readonly method = "form" as const;
  readonly searchUrl = "https://www.peoplefinders.com/";
  readonly optOutUrl = "https://www.peoplefinders.com/do-not-sell";
  readonly requiredFields = ["firstName", "lastName", "emails"] as const;
  readonly searchFields = ["firstName", "lastName", "addresses"] as const;
  readonly searchCapability = "working" as const;
  readonly searchCapabilityReason = "Live Playwright name + city/state search on www.peoplefinders.com.";
  readonly optOutCapability = "manual_email" as const;
  readonly optOutCapabilityReason =
    "Use the match-gated compliance email workflow (customercare@peoplefinders.com) or manual opt-out at peoplefinders.com/do-not-sell.";

  describeSearchRequest(minimalProfile: Partial<PiiProfile>): SearchRequestDescription {
    const address = minimalProfile.addresses?.[0];
    const state = toUsStateCode(address?.state);
    const city = address?.city?.trim();
    const valuesSent: Record<string, string> = {};
    if (minimalProfile.firstName) valuesSent.firstName = minimalProfile.firstName;
    if (minimalProfile.lastName) valuesSent.lastName = minimalProfile.lastName;
    if (state) valuesSent.state = state;
    if (state && city) valuesSent.city = city;
    return {
      targetUrl: buildPeopleFindersSearchUrl(minimalProfile),
      transport: "playwright",
      fieldsSent: state ? ["firstName", "lastName", "addresses"] : ["firstName", "lastName"],
      valuesSent,
    };
  }

  async search(page: Page, minimalProfile: Partial<PiiProfile>): Promise<SearchCandidate[]> {
    const firstName = minimalProfile.firstName?.trim();
    const lastName = minimalProfile.lastName?.trim();
    if (!firstName || !lastName) return [];

    const primaryUrl = buildPeopleFindersSearchUrl(minimalProfile);
    const address = minimalProfile.addresses?.[0];
    const state = toUsStateCode(address?.state);
    const fallbackUrl = state && address?.city?.trim()
      ? buildPeopleFindersSearchUrl({ firstName, lastName, addresses: [{ street: "", city: "", state, zip: "", country: "US" }] })
      : undefined;

    const tryUrl = async (targetUrl: string): Promise<SearchCandidate[]> => {
      const response = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
      if (typeof page.waitForSelector === "function") {
        await page.waitForSelector("a.record", { timeout: 6000 }).catch(() => undefined);
      }
      await page.waitForTimeout(1000);
      const status = response?.status() ?? 0;
      const html = await page.content();
      if (isExplicitRateLimitResponse(status, html)) {
        throw new SearchBlockedError(
          "WAF_RATE_LIMITED",
          `PeopleFinders returned HTTP ${status || 429} or explicit rate-limit text on search.`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 403 || isBlockingInterstitialHtml(html)) {
        throw new SearchBlockedError(
          "ANTIBOT_BLOCKED",
          `PeopleFinders returned HTTP ${status || "challenge"} or an active anti-bot interstitial on search.`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 0 || status >= 500 || (status !== 200 && status !== 404)) {
        throw new SearchBlockedError(
          "SEARCH_FAILED",
          `PeopleFinders returned unexpected HTTP ${status || "no-response"} on search.`,
          { transport: "playwright", targetUrl },
        );
      }
      if (status === 404) return [];
      const parsed = parsePeopleFindersResults(html);
      if (parsed.length > 0) return parsed;
      const isVerifiedEmptyState =
        /<h1[^>]*>\s*we(?:'|&#39;|&#x27;|&rsquo;)re sorry\.?\s*<\/h1>/i.test(html) ||
        /\bno results\b|\b0 results\b|could not find any matching records/i.test(html);
      if (isVerifiedEmptyState) return [];
      if (await hasAntiBotMarkerOnPage(page)) {
        throw new SearchBlockedError(
          "ANTIBOT_BLOCKED",
          "PeopleFinders returned an anti-bot marker without search results.",
          { transport: "playwright", targetUrl },
        );
      }
      throw new SearchBlockedError(
        "UNVERIFIED_RESULT_DOM",
        "PeopleFinders returned HTTP 200 without recognizable result cards or a verified no-results state.",
        { transport: "playwright", targetUrl },
      );
    };

    try {
      const results = await tryUrl(primaryUrl);
      if (results.length > 0 || !fallbackUrl) return results;
      await page.waitForTimeout(2000 + Math.floor(Math.random() * 2000));
      return await tryUrl(fallbackUrl);
    } catch (err) {
      if (err instanceof SearchBlockedError) throw err;
      throw new SearchBlockedError(
        "SEARCH_FAILED",
        "PeopleFinders search navigation failed.",
        { transport: "playwright", targetUrl: primaryUrl, cause: err },
      );
    }
  }

  async optOut(_page: Page, _profile: Partial<PiiProfile>): Promise<RemovalResult> {
    return {
      broker: this.brokerId,
      status: "requires_manual_verification",
      timestamp: new Date().toISOString(),
      evidence: {
        reason: "Use the match-gated compliance email workflow or manual opt-out page; no removal request was submitted.",
      },
    };
  }
}
