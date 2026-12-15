import { describe, it, expect, vi } from "vitest";
import { ClustrMapsAdapter } from "./clustrmaps.js";

describe("ClustrMapsAdapter", () => {
  it("declares no required fields, no search method, and unavailable opt-out (global DNS 127.0.0.1)", () => {
    const adapter = new ClustrMapsAdapter();

    expect(adapter.brokerId).toBe("clustrmaps");
    expect(adapter.brokerName).toBe("ClustrMaps");
    expect(adapter.method).toBe("form");
    expect(adapter.requiredFields).toEqual([]);
    expect(adapter.search).toBeUndefined();
    expect(adapter.optOutCapability).toBe("unavailable");
  });

  it("fails closed with DNS_LOOPBACK_OFFLINE and never touches the page", async () => {
    const adapter = new ClustrMapsAdapter();
    const page = {
      goto: vi.fn(),
      locator: vi.fn(),
    };

    const result = await adapter.optOut(page as never, {});

    expect(result.status).toBe("failed");
    expect(result.broker).toBe("clustrmaps");
    expect(result.evidence.dnsStatus).toBe("DNS_LOOPBACK_OFFLINE");
    expect(result.error).toMatch(/127\.0\.0\.1/);
    expect(page.goto).not.toHaveBeenCalled();
    expect(page.locator).not.toHaveBeenCalled();
  });
});
