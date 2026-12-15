import type { Page } from "playwright";
import * as cheerio from "cheerio";
import {
  SearchBlockedError,
  type BrokerAdapter,
  type RemovalResult,
  type SearchRequestDescription,
} from "./types.js";
import type { SearchCandidate } from "./matching.js";
import type { PiiProfile } from "../pii.js";
import { getTurnstileSolverClientFromEnv, TurnstileSolverError } from "../turnstile-solver.js";
import { solveTurnstileOnPage } from "../turnstile-page-helper.js";
import { toUsStateCode } from "./us-states.js";

function slugPart(value: string): string {
  return value.trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
}

/**
 * Builds That'sThem's public people-search URL using name plus optional
 * city + 2-letter US state code. Never transmits street, ZIP, DOB, email, or
 * phone during search.
 */
export function buildThatsThemSearchUrl(minimalProfile: Partial<PiiProfile>): string {
  const firstName = minimalProfile.firstName?.trim();
  const lastName = minimalProfile.lastName?.trim();
  if (!firstName || !lastName) return "https://thatsthem.com/";

  const nameSlug = `${slugPart(firstName)}-${slugPart(lastName)}`;
  const address = minimalProfile.addresses?.[0];
  const stateCode = toUsStateCode(address?.state);
  if (address?.city?.trim() && stateCode) {
    return `https://thatsthem.com/name/${encodeURIComponent(nameSlug)}/${encodeURIComponent(`${slugPart(address.city)}-${stateCode}`)}`;
  }
  return `https://thatsthem.com/name/${encodeURIComponent(nameSlug)}`;
}

export type ThatsThemWafState = "ok" | "checking" | "turnstile" | "rate_limited";

/**
 * Classifies That'sThem's Sentinel WAF interstitial states observed live on
 * 2026-12-14:
 * - "rate_limited": "Access denied — blocked due to unusual activity" (rapid
 *   hits / VPN IP reputation escalation)
 * - "turnstile": "Confirm you're human" / `/sentinel/s.js` + Turnstile widget
 * - "checking": transient "Checking your browser" / "Verification complete
 *   Redirecting..." auto-pass interstitial
 * - "ok": normal search results or zero-results page
 */
export function detectThatsThemWafState(html: string): ThatsThemWafState {
  if (!html) return "ok";
  if (/access denied/i.test(html) && /unusual activity|request was blocked/i.test(html)) {
    return "rate_limited";
  }
  if (
    /confirm you['’]?re human/i.test(html) ||
    /cf-turnstile|challenges\.cloudflare\.com\/turnstile/i.test(html) ||
    /\/sentinel\/s\.js/i.test(html)
  ) {
    return "turnstile";
  }
  if (/checking your browser/i.test(html) || /verification complete.*redirecting/i.test(html)) {
    return "checking";
  }
  return "ok";
}

/**
 * Parses That'sThem `.record` cards from public search results HTML.
 * Verified live 2026-12-14 against https://thatsthem.com/name/John-Smith/Seattle-WA.
 */
export function parseThatsThemResults(html: string): SearchCandidate[] {
  const $ = cheerio.load(html);
  const candidates: SearchCandidate[] = [];

  $(".record").each((idx, el) => {
    const $card = $(el);
    const nameLink = $card.find(".name a").first();
    const observedName =
      nameLink.text().replace(/\s+/g, " ").trim() ||
      $card.find(".name, [itemprop='name']").first().text().replace(/\s+/g, " ").trim() ||
      undefined;
    if (!observedName) return;

    const href = nameLink.attr("href")?.trim();
    const profileUrl = href
      ? href.startsWith("http")
        ? href
        : `https://thatsthem.com${href.startsWith("/") ? "" : "/"}${href}`
      : undefined;

    const ageText = $card.find(".age").first().text().replace(/\s+/g, " ").trim();
    const ageMatch = /\b(\d{1,3})\b/.exec(ageText);
    const observedAgeRange = ageMatch?.[1];

    let observedStreet = $card.find(".street, [itemprop='streetAddress']").first().text().trim() || undefined;
    let observedCity = $card.find(".city, [itemprop='addressLocality']").first().text().trim() || undefined;
    let observedState = $card.find(".state, [itemprop='addressRegion']").first().text().trim().toUpperCase() || undefined;
    let observedZip = $card.find(".zip, [itemprop='postalCode']").first().text().trim() || undefined;

    if (!observedCity || !observedState) {
      const locText = $card.find(".location, .address").first().text().replace(/\s+/g, " ").trim();
      const locMatch = /^(?:(.+?),\s*)?([^,]+),\s*([A-Z]{2})\s*(\d{5}(?:-\d{4})?)?$/.exec(locText);
      if (locMatch) {
        if (!observedStreet && locMatch[1]) observedStreet = locMatch[1].trim();
        if (!observedCity && locMatch[2]) observedCity = locMatch[2].trim();
        if (!observedState && locMatch[3]) observedState = locMatch[3].trim().toUpperCase();
        if (!observedZip && locMatch[4]) observedZip = locMatch[4].trim();
      }
    }

    const observedPhone =
      $card.find(".phone a, .phone, [itemprop='telephone']").first().text().replace(/\s+/g, " ").trim() || undefined;
    const observedEmail =
      $card.find(".email a, .email, [itemprop='email']").first().text().replace(/\s+/g, " ").trim() || undefined;

    const aliasesText = $card.find(".aliases").first().text().replace(/\s+/g, " ").trim();
    const extra: Record<string, string> = {};
    if (aliasesText) extra.aliases = aliasesText.replace(/^Known as:\s*/i, "").trim();

    const candidateId =
      $card.attr("id")?.trim() ||
      href ||
      `thatsthem-${slugPart(observedName)}-${observedZip || observedCity || idx}`;

    candidates.push({
      candidateId,
      profileUrl,
      observedName,
      observedAgeRange,
      observedStreet,
      observedCity,
      observedState,
      observedZip,
      observedPhone,
      observedEmail,
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
    });
  });

  return candidates;
}

/**
 * That'sThem opt-out adapter.
 *
 * LIVE SEARCH VERIFICATION (2026-12-14):
 * - A clean Playwright visit to https://thatsthem.com/name/John-Smith/Seattle-WA
 *   returned HTTP 200 with real public `.record` cards and zero CAPTCHA.
 * - Repeated/rapid hits from VPN ASNs escalate through Sentinel WAF
 *   ("Checking your browser" -> "Confirm you're human" Turnstile -> "Access
 *   denied / unusual activity"). `search()` navigates live, waits through
 *   transient checking interstitials, parses `.record` cards when served, and
 *   fails closed with distinct `TURNSTILE_CHALLENGE` or `WAF_RATE_LIMITED`
 *   errors when Sentinel intervenes.
 *
 * OPT-OUT FORM (verified against https://thatsthem.com/optout):
 *   #name, #street, #city, #state, #zip, #email, #phone
 *   Submit button text: "Submit Opt-Out Request"
 */
export class ThatsThemAdapter implements BrokerAdapter {
  readonly brokerId = "thatsthem";
  readonly brokerName = "That'sThem";
  readonly complianceEmail = "privacy@spokeo.com";
  readonly legalEntityName = "Spokeo, Inc.";
  readonly complianceSource = "thatsthem.com/privacy-policy -> spokeo.com/privacy-policy (revised 2026-10-20), verified 2026-12-14";
  readonly method = "form" as const;
  readonly searchUrl = "https://thatsthem.com/";
  readonly optOutUrl = "https://thatsthem.com/optout";
  readonly requiredFields = ["firstName", "lastName", "addresses", "emails", "phones"] as const;
  readonly searchFields = ["firstName", "lastName", "addresses"] as const;
  readonly searchCapability = "working" as const;
  readonly searchCapabilityReason =
    "Live Playwright search at /name/{First}-{Last}/{City}-{ST}; rapid hits or VPN IPs may trigger Sentinel Turnstile / rate WAF.";
  readonly optOutCapability = "manual_captcha" as const;
  readonly optOutCapabilityReason =
    "That'sThem /optout uses a browser/Turnstile check (auto-passes on clean sessions, or configure TURNSTILE_SOLVER_URL).";

  describeSearchRequest(minimalProfile: Partial<PiiProfile>): SearchRequestDescription {
    const address = minimalProfile.addresses?.[0];
    const stateCode = toUsStateCode(address?.state);
    const valuesSent: Record<string, string> = {};
    if (minimalProfile.firstName) valuesSent.firstName = minimalProfile.firstName;
    if (minimalProfile.lastName) valuesSent.lastName = minimalProfile.lastName;
    if (address?.city) valuesSent.city = address.city;
    if (stateCode) valuesSent.state = stateCode;

    return {
      targetUrl: buildThatsThemSearchUrl(minimalProfile),
      transport: "playwright",
      fieldsSent: address?.city && stateCode ? ["firstName", "lastName", "addresses"] : ["firstName", "lastName"],
      valuesSent,
    };
  }

  async search(page: Page, minimalProfile: Partial<PiiProfile>): Promise<SearchCandidate[]> {
    const firstName = minimalProfile.firstName?.trim();
    const lastName = minimalProfile.lastName?.trim();
    if (!firstName || !lastName) return [];

    const targetUrl = buildThatsThemSearchUrl(minimalProfile);
    try {
      const res = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
      await page.waitForTimeout(1500);

      let html = await page.content();
      let wafState = detectThatsThemWafState(html);

      // Give transient auto-pass "Checking your browser / Redirecting..." interstitial time to settle.
      if (wafState === "checking") {
        await page.waitForTimeout(4500);
        html = await page.content();
        wafState = detectThatsThemWafState(html);
      }

      if (wafState === "rate_limited") {
        throw new SearchBlockedError(
          "WAF_RATE_LIMITED",
          "That'sThem returned 'Access denied (unusual activity)' — VPN IP reputation or burst rate limit triggered; retry later or space requests.",
          { transport: "playwright", targetUrl },
        );
      }

      if (wafState === "turnstile") {
        const solverClient = getTurnstileSolverClientFromEnv();
        if (solverClient) {
          try {
            await solveTurnstileOnPage(page, solverClient);
            await page.waitForTimeout(2500);
            html = await page.content();
            wafState = detectThatsThemWafState(html);
          } catch (err) {
            throw new SearchBlockedError(
              "TURNSTILE_CHALLENGE",
              `That'sThem Sentinel Turnstile solver failed: ${err instanceof Error ? err.message : String(err)}`,
              { transport: "playwright", targetUrl },
            );
          }
        }
        if (wafState === "turnstile" || wafState === "checking") {
          throw new SearchBlockedError(
            "TURNSTILE_CHALLENGE",
            "That'sThem served Sentinel 'Confirm you're human' Turnstile — configure TURNSTILE_SOLVER_URL or search manually.",
            { transport: "playwright", targetUrl },
          );
        }
        if (wafState === "rate_limited") {
          throw new SearchBlockedError(
            "WAF_RATE_LIMITED",
            "That'sThem returned 'Access denied (unusual activity)' after verification.",
            { transport: "playwright", targetUrl },
          );
        }
      }

      const parsed = parseThatsThemResults(html);
      if (parsed.length > 0) return parsed;

      const status = res?.status() ?? 0;
      if (status === 403 || status === 429) {
        throw new SearchBlockedError(
          "WAF_RATE_LIMITED",
          `That'sThem returned HTTP ${status} on search.`,
          { transport: "playwright", targetUrl },
        );
      }

      if (/found\s+0\s+results|no\s+records?\s+found|couldn['’]t\s+find/i.test(html) || status === 404) {
        return [];
      }

      if (wafState === "checking") {
        throw new SearchBlockedError(
          "WAF_INTERSTITIAL_TIMEOUT",
          "That'sThem browser check did not finish redirecting in time.",
          { transport: "playwright", targetUrl },
        );
      }

      return [];
    } catch (err) {
      if (err instanceof SearchBlockedError) throw err;
      throw new SearchBlockedError(
        "SEARCH_FAILED",
        `That'sThem search navigation failed: ${err instanceof Error ? err.message : String(err)}`,
        { transport: "playwright", targetUrl },
      );
    }
  }

  async optOut(page: Page, profile: Partial<PiiProfile>): Promise<RemovalResult> {
    const timestamp = new Date().toISOString();

    if (!profile.firstName || !profile.lastName) {
      return this.fail(timestamp, "Missing required name fields");
    }
    const address = profile.addresses?.[0];
    if (!address) {
      return this.fail(timestamp, "Missing required address");
    }
    const email = profile.emails?.[0];
    const phone = profile.phones?.[0];
    if (!email || !phone) {
      return this.fail(timestamp, "Missing required email or phone");
    }

    await page.goto(this.optOutUrl, { waitUntil: "domcontentloaded" });

    const turnstileChallenge = page.locator(".cf-turnstile, #cf-turnstile, [class*='cf-chl-widget']");
    if (await turnstileChallenge.count()) {
      const solverClient = getTurnstileSolverClientFromEnv();
      if (!solverClient) {
        return {
          broker: this.brokerId,
          status: "requires_manual_verification",
          timestamp,
          evidence: {
            reason:
              "Cloudflare Turnstile challenge detected and no TURNSTILE_SOLVER_URL configured — cannot attempt bypass",
          },
        };
      }

      try {
        await solveTurnstileOnPage(page, solverClient);
      } catch (err) {
        return {
          broker: this.brokerId,
          status: "requires_manual_verification",
          timestamp,
          evidence: {
            reason:
              err instanceof TurnstileSolverError
                ? `Turnstile solver failed: ${err.message}`
                : `Turnstile solver failed with an unexpected error: ${err instanceof Error ? err.message : String(err)}`,
          },
        };
      }
    }

    const nameField = page.locator("#name");
    if (!(await nameField.count())) {
      return this.fail(
        timestamp,
        "Form structure changed: #name field not found — adapter needs re-verification",
      );
    }

    const fullName = [profile.firstName, profile.middleName, profile.lastName]
      .filter(Boolean)
      .join(" ");

    await nameField.fill(fullName);
    await page.locator("#street").fill(address.street);
    await page.locator("#city").fill(address.city);
    await page.locator("#state").selectOption({ label: this.stateNameFromAbbrOrName(address.state) });
    await page.locator("#zip").fill(address.zip);
    await page.locator("#email").fill(email);
    await page.locator("#phone").fill(phone);

    const dryRun = true;
    if (dryRun) {
      return {
        broker: this.brokerId,
        status: "requires_manual_verification",
        timestamp,
        evidence: {
          dryRun: true,
          note: "Form filled but not submitted (dry-run spike mode)",
        },
      };
    }

    await page.locator("button:has-text('Submit Opt-Out Request')").click();
    await page.waitForLoadState("networkidle");

    return {
      broker: this.brokerId,
      status: "submitted",
      timestamp,
      evidence: {
        submittedUrl: page.url(),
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

  /** That'sThem's <select> uses full state names, not abbreviations. */
  private stateNameFromAbbrOrName(state: string): string {
    const abbrMap: Record<string, string> = {
      AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
      CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
      FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
      IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
      ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
      MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
      NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
      NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
      OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
      RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
      TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
      WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
    };
    return abbrMap[state.toUpperCase()] ?? state;
  }
}
