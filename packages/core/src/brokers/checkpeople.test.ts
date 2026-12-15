import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { checkPeopleHasNoMatch, CheckPeopleAdapter } from "./checkpeople.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): string {
  return readFileSync(join(__dirname, "__fixtures__", name), "utf-8");
}

describe("checkPeopleHasNoMatch", () => {
  // REGRESSION TEST for a real bug found and fixed 2026-09-10: the first
  // implementation treated the #modifySearchModal "No results found" text
  // as a no-match signal. Direct comparison of a synthetic no-match
  // identity's fixture against a real common name's live response proved
  // that modal is present UNCONDITIONALLY -- it is not a match-count
  // signal at all. This function must never claim "no match" from that
  // markup again.

  it("returns false even on the synthetic no-match fixture (the modal is not a real signal)", () => {
    const html = loadFixture("checkpeople-no-match.html");
    expect(checkPeopleHasNoMatch(html)).toBe(false);
  });

  it("returns false for a real common-name response with the identical modal markup", () => {
    // Captured live 2026-09-10 against "John Smith" -- structurally
    // byte-for-byte identical to the synthetic no-match fixture aside
    // from the name itself. Proves the modal can't distinguish the two.
    const html = `
      <div class="results-container">
        <h1 class="results-headline-title">We found 10+ Results for <span>John Smith</span></h1>
      </div>
      <div class="modal" id="modifySearchModal">
        <h4 class="modal-title">No results found. Please refine your search</h4>
      </div>
    `;
    expect(checkPeopleHasNoMatch(html)).toBe(false);
  });

  it("returns false for empty or malformed HTML (fails closed, never throws)", () => {
    expect(() => checkPeopleHasNoMatch("")).not.toThrow();
    expect(checkPeopleHasNoMatch("")).toBe(false);
    expect(checkPeopleHasNoMatch("<html></html>")).toBe(false);
  });
});

describe("CheckPeopleAdapter.search", () => {
  it("returns [] when required name fields are missing", async () => {
    const adapter = new CheckPeopleAdapter();
    const result = await adapter.search(null as never, { firstName: "Only" });
    expect(result).toEqual([]);
  });

  it("points optOutUrl to the real free /do-not-sell-info record-search workflow", () => {
    const adapter = new CheckPeopleAdapter();
    expect(adapter.optOutUrl).toBe("https://www.checkpeople.com/do-not-sell-info");
  });

  it("detects Cloudflare Error 1005 ASN ban cleanly during optOut()", async () => {
    const adapter = new CheckPeopleAdapter();
    const html =
      "<title>Access denied</title><body>Error 1005: banned the autonomous system number (ASN) your IP address is in (11878)</body>";
    const page = {
      goto: vi.fn(async () => {}),
      content: vi.fn(async () => html),
      locator: vi.fn(() => ({ count: vi.fn(async () => 0) })),
    };

    const result = await adapter.optOut(page as never, { emails: ["john@example.com"] });
    expect(result.status).toBe("requires_manual_verification");
    expect(result.evidence.bannedAsn).toBe("11878");
    expect(String(result.evidence.reason)).toMatch(/ASN 11878/i);
  });
});
