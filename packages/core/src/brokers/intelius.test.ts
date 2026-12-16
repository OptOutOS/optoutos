import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { Page } from "playwright";
import { InteliusAdapter, parseInteliusResults, buildInteliusSearchUrl } from "./intelius.js";
import { SearchBlockedError } from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(): string {
  return readFileSync(join(__dirname, "__fixtures__", "intelius-john-smith-wa.html"), "utf-8");
}

describe("parseInteliusResults", () => {
  it("parses real captured Intelius people-search HTML into candidates", () => {
    const candidates = parseInteliusResults(loadFixture());
    expect(candidates.length).toBeGreaterThan(10);
  });

  it("extracts name, age, city, state, report candidateId, profileUrl, relatives, and fact counts", () => {
    const candidates = parseInteliusResults(loadFixture());
    const withRelatives = candidates.find(
      (c) => c.observedName?.includes("Smith") && c.observedRelatives && c.observedRelatives.length > 0,
    );
    expect(withRelatives).toBeDefined();
    expect(withRelatives?.observedState).toBe("WA");
    expect(withRelatives?.observedCity).toBeTruthy();
    expect(withRelatives?.observedAgeRange).toMatch(/^\d+$/);
    expect(withRelatives?.candidateId).toBeTruthy();
    expect(withRelatives?.profileUrl).toMatch(/^https:\/\/www\.intelius\.com\//);
    expect(withRelatives?.extra?.phoneCount).toBeDefined();
  });

  it("returns an empty array for HTML with no person cards", () => {
    expect(parseInteliusResults("<html><body>No results</body></html>")).toEqual([]);
  });

  it("does not throw on partial/malformed cards", () => {
    const html = `<ul><li class="card result-person" data-name="Jane Doe"><h3>Jane Doe</h3></li></ul>`;
    expect(() => parseInteliusResults(html)).not.toThrow();
  });
});

describe("buildInteliusSearchUrl", () => {
  it("scopes to 2-letter state when an address has a state", () => {
    expect(
      buildInteliusSearchUrl({
        firstName: "John",
        lastName: "Smith",
        addresses: [{ street: "1 Main", city: "Seattle", state: "WA", zip: "98101", country: "US" }],
      }),
    ).toBe("https://www.intelius.com/people-search/john-smith/wa/");
  });

  it("normalizes full state names to 2-letter codes", () => {
    expect(
      buildInteliusSearchUrl({
        firstName: "Jane",
        lastName: "Doe",
        addresses: [{ street: "", city: "Austin", state: "Texas", zip: "", country: "US" }],
      }),
    ).toBe("https://www.intelius.com/people-search/jane-doe/tx/");
  });

  it("falls back to nationwide URL when no address state is provided", () => {
    expect(buildInteliusSearchUrl({ firstName: "John", lastName: "Smith" })).toBe(
      "https://www.intelius.com/people-search/john-smith/",
    );
  });
});

function makeMockPage(options: { status?: number; html?: string; navigationError?: Error }): Page {
  const html = options.html ?? "";
  return {
    goto: async () => {
      if (options.navigationError) throw options.navigationError;
      return { status: () => options.status ?? 200 };
    },
    waitForTimeout: async () => undefined,
    content: async () => html,
    title: async () => /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "",
    locator: (selector: string) => ({
      count: async () => {
        if (selector.includes("recaptcha") && /recaptcha/i.test(html)) return 1;
        if (selector.includes("cf-turnstile") && /cf-turnstile/i.test(html)) return 1;
        return 0;
      },
    }),
  } as unknown as Page;
}

describe("InteliusAdapter.search fail-closed and 404 handling", () => {
  const adapter = new InteliusAdapter();
  const profile = {
    firstName: "Zxqjvkw",
    lastName: "Plmnbvc",
    addresses: [{ street: "", city: "Austin", state: "TX", zip: "", country: "US" }],
  };

  it("treats a clean Intelius HTTP 404 page with passive recaptcha/cloudflare scripts as empty results", async () => {
    const page = makeMockPage({
      status: 404,
      html: `<!doctype html><html><head>
        <title>Something went wrong. That page is not found.</title>
        <script src="https://www.google.com/recaptcha/api.js" integrity="sha384-synthetic-fixture" crossorigin="anonymous"></script>
        <script src="https://static.cloudflareinsights.com/beacon.min.js" integrity="sha384-synthetic-fixture" crossorigin="anonymous"></script>
      </head><body><h1>404 Not Found</h1></body></html>`,
    });

    const results = await adapter.search(page, profile);
    expect(results).toEqual([]);
  });

  it("still fails closed to ANTIBOT_BLOCKED when HTTP 404 serves an active Cloudflare interstitial", async () => {
    const page = makeMockPage({
      status: 404,
      html: `<html><head><title>Just a moment...</title></head><body><div class="cf-turnstile" data-sitekey="abc"></div></body></html>`,
    });

    await expect(adapter.search(page, profile)).rejects.toMatchObject({
      name: "SearchBlockedError",
      code: "ANTIBOT_BLOCKED",
    });
  });

  it("classifies HTTP 429 as WAF_RATE_LIMITED, HTTP 503 as SEARCH_FAILED, and blank 200 as UNVERIFIED_RESULT_DOM", async () => {
    await expect(
      adapter.search(makeMockPage({ status: 429, html: "<html><body>Too Many Requests</body></html>" }), profile),
    ).rejects.toMatchObject({ code: "WAF_RATE_LIMITED" });

    await expect(
      adapter.search(makeMockPage({ status: 503, html: "<html><body>Service Unavailable</body></html>" }), profile),
    ).rejects.toMatchObject({ code: "SEARCH_FAILED" });

    await expect(
      adapter.search(makeMockPage({ status: 200, html: "<html><body></body></html>" }), profile),
    ).rejects.toMatchObject({ code: "UNVERIFIED_RESULT_DOM" });
  });

  it("preserves cause on navigation failures without leaking the search URL in SearchBlockedError.message", async () => {
    const rawErr = new Error(
      "page.goto: net::ERR_TIMED_OUT at https://www.intelius.com/people-search/zxqjvkw-plmnbvc/tx/",
    );
    const page = makeMockPage({ navigationError: rawErr });

    let caught: unknown;
    try {
      await adapter.search(page, profile);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(SearchBlockedError);
    const blocked = caught as SearchBlockedError;
    expect(blocked.code).toBe("SEARCH_FAILED");
    expect(blocked.cause).toBe(rawErr);
    expect(blocked.message).not.toContain("zxqjvkw");
    expect(blocked.message).not.toContain("https://www.intelius.com/people-search/");
  });
});
