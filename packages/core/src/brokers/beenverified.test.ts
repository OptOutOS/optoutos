import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  BeenVerifiedAdapter,
  BEENVERIFIED_PUBLIC_DIRECTORY_STATES,
  buildBeenVerifiedSearchUrl,
  parseBeenVerifiedResults,
} from "./beenverified.js";
import { SearchBlockedError } from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(): string {
  return readFileSync(join(__dirname, "__fixtures__", "beenverified-john-smith-ak.html"), "utf-8");
}

describe("parseBeenVerifiedResults", () => {
  it("parses all 30 synthetic Person records from sanitized BeenVerified /people/ HTML", () => {
    const candidates = parseBeenVerifiedResults(loadFixture());
    expect(candidates).toHaveLength(30);
  });

  it("extracts canonical profileUrl, candidateId, name, city, state, zip, age, phone, relatives, and prior locations", () => {
    const candidates = parseBeenVerifiedResults(loadFixture());
    const first = candidates[0];

    expect(first).toBeDefined();
    expect(first?.observedName).toBe("John A Smith");
    expect(first?.candidateId).toBe("john-a-smith-900000001");
    expect(first?.profileUrl).toBe("https://www.beenverified.com/people/john-a-smith-900000001/");
    expect(first?.observedCity).toBe("Fairbanks");
    expect(first?.observedState).toBe("AK");
    expect(first?.observedZip).toBe("99701");
    expect(first?.observedAgeRange).toBe("35");
    expect(first?.observedPhone).toBe("907-555-0101");
    expect(first?.observedRelatives).toEqual(["Alex A Smith", "Jordan A Smith"]);

    const second = candidates[1];
    expect(second?.observedName).toBe("John Synthetic Smith");
    expect(second?.observedAgeRange).toBe("42");
    expect(second?.observedCity).toBe("Wasilla");
    expect(second?.observedState).toBe("AK");
    expect(second?.extra?.priorLocations).toContain("Exampleville, MI");
  });

  it("returns an empty array for HTML with no Person JSON-LD or search-result cards", () => {
    expect(parseBeenVerifiedResults("<html><body><h1>404 Not Found</h1></body></html>")).toEqual([]);
  });

  it("does not throw on malformed JSON-LD or partial cards", () => {
    const html = `
      <script type="application/ld+json">{broken json</script>
      <li class="search-result" data-pos="1">
        <div class="search-result__title"><b>Jane Doe</b></div>
      </li>
    `;
    expect(() => parseBeenVerifiedResults(html)).not.toThrow();
    const parsed = parseBeenVerifiedResults(html);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.observedName).toBe("Jane Doe");
  });
});

describe("buildBeenVerifiedSearchUrl", () => {
  it("scopes to 2-letter lowercase state for states in the public /people/ directory", () => {
    expect(BEENVERIFIED_PUBLIC_DIRECTORY_STATES.has("AK")).toBe(true);
    expect(BEENVERIFIED_PUBLIC_DIRECTORY_STATES.has("CO")).toBe(true);
    expect(BEENVERIFIED_PUBLIC_DIRECTORY_STATES.has("WA")).toBe(false);

    expect(
      buildBeenVerifiedSearchUrl({
        firstName: "John",
        lastName: "Smith",
        addresses: [{ street: "1 Main", city: "Fairbanks", state: "Alaska", zip: "99706", country: "US" }],
      }),
    ).toBe("https://www.beenverified.com/people/john-smith/ak/");
  });

  it("uses the nationwide /people/<first>-<last>/ URL when no state is provided", () => {
    expect(buildBeenVerifiedSearchUrl({ firstName: "John", lastName: "Smith" })).toBe(
      "https://www.beenverified.com/people/john-smith/",
    );
  });
});

describe("BeenVerifiedAdapter.search", () => {
  it("returns [] when required name fields are missing", async () => {
    const adapter = new BeenVerifiedAdapter();
    expect(await adapter.search(null as never, { firstName: "John" })).toEqual([]);
  });

  it("fails closed with STATE_NOT_IN_PUBLIC_DIRECTORY when the state is omitted from /people/ (e.g. WA)", async () => {
    const adapter = new BeenVerifiedAdapter();
    const page = { goto: vi.fn() };

    await expect(
      adapter.search(page as never, {
        firstName: "John",
        lastName: "Smith",
        addresses: [{ street: "1 Main", city: "Seattle", state: "WA", zip: "98101", country: "US" }],
      }),
    ).rejects.toMatchObject({
      name: "SearchBlockedError",
      code: "STATE_NOT_IN_PUBLIC_DIRECTORY",
      transport: "none",
      targetUrl: "https://www.beenverified.com/svc/optout/search/",
    });
    expect(page.goto).not.toHaveBeenCalled();
  });

  it("returns parsed candidates from Playwright for an indexed state (AK)", async () => {
    const adapter = new BeenVerifiedAdapter();
    const fixture = loadFixture();
    const page = {
      goto: vi.fn(async () => ({ status: () => 200 })),
      waitForTimeout: vi.fn(async () => {}),
      content: vi.fn(async () => fixture),
      locator: vi.fn(() => ({ count: vi.fn(async () => 0) })),
    };

    const results = await adapter.search(page as never, {
      firstName: "John",
      lastName: "Smith",
      addresses: [{ street: "", city: "Fairbanks", state: "AK", zip: "", country: "US" }],
    });

    expect(page.goto).toHaveBeenCalledWith(
      "https://www.beenverified.com/people/john-smith/ak/",
      expect.any(Object),
    );
    expect(results).toHaveLength(30);
    expect(results[0]?.observedName).toBe("John A Smith");
  });

  it("returns [] on a genuine HTTP 404 directory miss (verified fake-name behavior)", async () => {
    const adapter = new BeenVerifiedAdapter();
    const page = {
      goto: vi.fn(async () => ({ status: () => 404 })),
      waitForTimeout: vi.fn(async () => {}),
      content: vi.fn(async () => "<html><title>Page Not Found</title><body>Not found</body></html>"),
      locator: vi.fn(() => ({ count: vi.fn(async () => 0) })),
    };

    const results = await adapter.search(page as never, {
      firstName: "Zqxjkv",
      lastName: "Pqrstuv",
      addresses: [{ street: "", city: "Fairbanks", state: "AK", zip: "", country: "US" }],
    });

    expect(results).toEqual([]);
  });

  it("fails closed with SearchBlockedError when anti-bot / HTTP 403 blocks search", async () => {
    const adapter = new BeenVerifiedAdapter();
    const page = {
      goto: vi.fn(async () => ({ status: () => 403 })),
      waitForTimeout: vi.fn(async () => {}),
      content: vi.fn(async () => "<html><title>Just a moment...</title><body>cf-turnstile</body></html>"),
      locator: vi.fn(() => ({ count: vi.fn(async () => 1) })),
    };

    await expect(
      adapter.search(page as never, {
        firstName: "John",
        lastName: "Smith",
        addresses: [{ street: "", city: "Fairbanks", state: "AK", zip: "", country: "US" }],
      }),
    ).rejects.toBeInstanceOf(SearchBlockedError);
  });

  it("exposes accurate describeSearchRequest metadata for indexed vs unindexed states", () => {
    const adapter = new BeenVerifiedAdapter();
    const indexed = adapter.describeSearchRequest({
      firstName: "John",
      lastName: "Smith",
      addresses: [{ street: "", city: "Denver", state: "CO", zip: "", country: "US" }],
    });
    expect(indexed.transport).toBe("playwright");
    expect(indexed.targetUrl).toBe("https://www.beenverified.com/people/john-smith/co/");

    const unindexed = adapter.describeSearchRequest({
      firstName: "John",
      lastName: "Smith",
      addresses: [{ street: "", city: "Seattle", state: "WA", zip: "", country: "US" }],
    });
    expect(unindexed.transport).toBe("none");
    expect(unindexed.targetUrl).toBe("https://www.beenverified.com/svc/optout/search/");
  });
});
