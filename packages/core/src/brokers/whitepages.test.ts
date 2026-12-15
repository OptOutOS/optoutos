import { describe, it, expect, vi } from "vitest";
import { WhitepagesAdapter } from "./whitepages.js";

describe("WhitepagesAdapter", () => {
  it("uses the verified hyphenated suppression-requests URL and privacyrequest@whitepages.com compliance email", () => {
    const adapter = new WhitepagesAdapter();

    expect(adapter.brokerId).toBe("whitepages");
    expect(adapter.searchUrl).toBe("https://www.whitepages.com/");
    expect(adapter.optOutUrl).toBe("https://www.whitepages.com/suppression-requests");
    expect(adapter.complianceEmail).toBe("privacyrequest@whitepages.com");
  });

  it("surfaces VPN/ASN block guidance on search()", async () => {
    const adapter = new WhitepagesAdapter();

    await expect(adapter.search(null as never, { firstName: "John", lastName: "Smith" })).rejects.toMatchObject({
      name: "SearchBlockedError",
      code: "CLOUDFLARE_IP_BLOCK",
    });
  });

  it("detects Cloudflare ASN Error 1005 cleanly during optOut()", async () => {
    const adapter = new WhitepagesAdapter();
    const html =
      "<title>Access denied | www.whitepages.com used Cloudflare</title><body>Error 1005: The owner of this website has banned the autonomous system number (ASN) your IP address is in (11878)</body>";
    const page = {
      goto: vi.fn(async () => {}),
      title: vi.fn(async () => "Access denied | Cloudflare"),
      content: vi.fn(async () => html),
      locator: vi.fn(() => ({
        count: vi.fn(async () => 0),
        innerText: vi.fn(async () => "Error 1005 banned ASN (11878)"),
      })),
    };

    const result = await adapter.optOut(page as never, {});
    expect(result.status).toBe("requires_manual_verification");
    expect(result.evidence.bannedAsn).toBe("11878");
    expect(String(result.evidence.reason)).toMatch(/ASN 11878/i);
  });
});
