import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseInteliusResults, buildInteliusSearchUrl } from "./intelius.js";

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
