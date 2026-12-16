import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { Page } from "playwright";
import {
  SpokeoAdapter,
  parseSpokeoResults,
  buildSpokeoSearchUrl,
  resolveSpokeoListingUrl,
  detectSpokeoOptOutRecaptcha,
} from "./spokeo.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(): string {
  return readFileSync(join(__dirname, "__fixtures__", "spokeo-john-smith.html"), "utf-8");
}

describe("parseSpokeoResults", () => {
  it("parses real captured Spokeo search-result HTML into candidates", () => {
    const html = loadFixture();
    const candidates = parseSpokeoResults(html);
    expect(candidates.length).toBeGreaterThan(10);
  });

  it("extracts name, age, city, state, and a profile URL candidateId for the first candidate", () => {
    const html = loadFixture();
    const candidates = parseSpokeoResults(html);
    const first = candidates[0];
    expect(first.observedName).toContain("John");
    expect(first.observedName).toContain("Smith");
    expect(first.observedAgeRange).toMatch(/^\d+\+?$/);
    expect(first.observedCity).toBeTruthy();
    expect(first.observedState).toBeTruthy();
    expect(first.candidateId).toMatch(/^\/John-Smith\//);
  });

  it("extracts observed relative names when present", () => {
    const html = loadFixture();
    const candidates = parseSpokeoResults(html);
    const withRelatives = candidates.find((c) => c.observedRelatives && c.observedRelatives.length > 0);
    expect(withRelatives).toBeDefined();
    expect(withRelatives?.observedRelatives?.[0]).toBeTruthy();
  });

  it("does not include the candidate's own name in observedRelatives", () => {
    const html = loadFixture();
    const candidates = parseSpokeoResults(html);
    for (const c of candidates) {
      if (!c.observedRelatives) continue;
      expect(c.observedRelatives).not.toContain(c.observedName);
    }
  });

  it("uses a 2-letter state abbreviation, not the full state name from the profile URL", () => {
    const html = loadFixture();
    const candidates = parseSpokeoResults(html);
    const withState = candidates.filter((c) => c.observedState);
    expect(withState.length).toBeGreaterThan(0);
    for (const c of withState) {
      expect(c.observedState).toMatch(/^[A-Z]{2}$/);
    }
  });

  it("returns an empty array for HTML with no result list", () => {
    const candidates = parseSpokeoResults("<html><body>No results</body></html>");
    expect(candidates).toEqual([]);
  });

  it("does not throw on malformed/partial listitem markup", () => {
    const html = `<div id="name-search-results-list"><div role="listitem"><h3><a href="/x">Weird Name</a></h3></div></div>`;
    expect(() => parseSpokeoResults(html)).not.toThrow();
  });

  it("populates absolute profileUrl for every parsed candidate", () => {
    const candidates = parseSpokeoResults(loadFixture());
    expect(candidates[0].profileUrl).toMatch(/^https:\/\/www\.spokeo\.com\/John-Smith\//);
  });
});

describe("buildSpokeoSearchUrl", () => {
  it("targets state and city when present in minimalProfile", () => {
    expect(
      buildSpokeoSearchUrl({
        firstName: "John",
        lastName: "Smith",
        addresses: [{ street: "123 Main", city: "Seattle", state: "WA", zip: "98101", country: "US" }],
      }),
    ).toBe("https://www.spokeo.com/John-Smith/Washington/Seattle");
  });

  it("targets state only when city is missing", () => {
    expect(
      buildSpokeoSearchUrl({
        firstName: "Jane",
        lastName: "Doe",
        addresses: [{ street: "", city: "", state: "TX", zip: "", country: "US" }],
      }),
    ).toBe("https://www.spokeo.com/Jane-Doe/Texas");
  });

  it("falls back to nationwide name URL when no address is provided", () => {
    expect(buildSpokeoSearchUrl({ firstName: "John", lastName: "Smith" })).toBe(
      "https://www.spokeo.com/John-Smith",
    );
  });
});

describe("Spokeo opt-out validation and lazy reCAPTCHA v2 fail-closed gate (Issue #7)", () => {
  it("resolves only canonical spokeo.com listing URLs and rejects off-origin or missing candidates", () => {
    expect(
      resolveSpokeoListingUrl({
        candidateId: "/Jane-Sample/Texas/Austin/p12345678",
        profileUrl: "https://www.spokeo.com/Jane-Sample/Texas/Austin/p12345678",
      }),
    ).toBe("https://www.spokeo.com/Jane-Sample/Texas/Austin/p12345678");

    expect(
      resolveSpokeoListingUrl({
        candidateId: "/Jane-Sample/Texas/Austin/p12345678",
      }),
    ).toBe("https://www.spokeo.com/Jane-Sample/Texas/Austin/p12345678");

    expect(
      resolveSpokeoListingUrl({
        candidateId: "p1",
        profileUrl: "https://evil.example/Jane-Sample/Texas/Austin/p12345678",
      }),
    ).toBeUndefined();

    expect(
      resolveSpokeoListingUrl({
        candidateId: "https://spokeo.com.evil.example/p1",
      }),
    ).toBeUndefined();

    expect(resolveSpokeoListingUrl(undefined)).toBeUndefined();
  });

  it("detects both SSR lazy-hydrated recaptchaKey state and mounted reCAPTCHA v2 anchor markup", () => {
    expect(
      detectSpokeoOptOutRecaptcha(
        '<script>window.__PRELOADED_STATE__={"data":{"recaptchaKey":"6LdQr2MUAAAAADm49uBiGJn7bzPIBt8g7dvJPDT-"}}</script>',
      ),
    ).toBe(true);
    expect(
      detectSpokeoOptOutRecaptcha(
        '<form class="optout_container"><iframe src="https://www.google.com/recaptcha/api2/anchor?k=abc"></iframe></form>',
      ),
    ).toBe(true);
    expect(
      detectSpokeoOptOutRecaptcha(
        '<form class="optout_container"><input name="url"><input name="email"></form>',
      ),
    ).toBe(false);
  });

  it("fails closed before navigation when candidate listing URL is missing or off-origin", async () => {
    const adapter = new SpokeoAdapter();
    expect(adapter.optOutCapability).toBe("manual_captcha");
    const goto = vi.fn();
    const page = { goto } as unknown as Page;

    const res = await adapter.optOut(page, { emails: ["person@example.com"] }, undefined);
    expect(res.status).toBe("requires_manual_verification");
    expect(goto).not.toHaveBeenCalled();
    expect(JSON.stringify(res.evidence)).not.toContain("person@example.com");
  });

  it("fails closed to requires_manual_verification with zero PII in evidence when /optout requires interactive reCAPTCHA v2", async () => {
    const adapter = new SpokeoAdapter();
    const ssrHtml = [
      '<html><body><form class="optout_container">',
      '<input type="url" name="url"><input type="email" name="email">',
      '</form><script>window.__PRELOADED_STATE__={"data":{"recaptchaKey":"6LdQr2MUAAAAADm49uBiGJn7bzPIBt8g7dvJPDT-"}}</script></body></html>',
    ].join("");
    const page = {
      goto: vi.fn().mockResolvedValue({ status: () => 200 }),
      content: vi.fn().mockResolvedValue(ssrHtml),
      title: vi.fn().mockResolvedValue("Spokeo | People Search | Opt Out"),
      locator: vi.fn().mockReturnValue({
        count: vi.fn().mockResolvedValue(0),
      }),
    } as unknown as Page;

    const res = await adapter.optOut(
      page,
      { emails: ["sensitive.user@example.com"] },
      {
        candidateId: "/Jane-Doe/Texas/Austin/p99999999",
        profileUrl: "https://www.spokeo.com/Jane-Doe/Texas/Austin/p99999999",
        observedName: "Jane Doe",
      },
    );

    expect(res.status).toBe("requires_manual_verification");
    expect(res.evidence.blocker).toBe("interactive_recaptcha_v2");
    expect(res.evidence.emailConfirmationRequired).toBe(true);
    expect(res.evidence.hasVerifiedListingUrl).toBe(true);
    expect(res.evidence.complianceEmail).toBe("privacy@spokeo.com");
    // Privacy boundary: neither email nor person-bearing listing URL may enter evidence (.runs.jsonl)
    const serialized = JSON.stringify(res.evidence);
    expect(serialized).not.toContain("sensitive.user@example.com");
    expect(serialized).not.toContain("Jane-Doe");
    expect(serialized).not.toContain("Austin");
  });
});
