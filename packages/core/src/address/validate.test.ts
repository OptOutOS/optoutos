import { describe, it, expect, vi } from "vitest";
import {
  standardizeUsAddressOffline,
  verifyAddressWithCensus,
} from "./validate.js";

describe("standardizeUsAddressOffline (USPS Pub 28 + ZIP/State cross-check)", () => {
  it("standardizes street directionals, USPS C1 suffixes, secondary units, state names, and punctuation", () => {
    const res = standardizeUsAddressOffline({
      street: "123 North Main Street, Apartment 4B",
      city: "seattle",
      state: "Washington",
      zip: "98101",
    });

    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(res.changed).toBe(true);
    expect(res.normalized).toEqual({
      street: "123 N MAIN ST APT 4B",
      city: "SEATTLE",
      state: "WA",
      zip: "98101",
      country: "US",
    });
  });

  it("does not abbreviate a street whose primary name IS a directional word", () => {
    const res = standardizeUsAddressOffline({
      street: "450 North Street",
      city: "Boston",
      state: "MA",
      zip: "02113",
    });
    expect(res.normalized.street).toBe("450 NORTH ST");
  });

  it("warns when a 5-digit ZIP prefix conflicts with the entered state", () => {
    const res = standardizeUsAddressOffline({
      street: "100 Congress Ave",
      city: "Austin",
      state: "WA",
      zip: "78701", // 787xx is Texas, not Washington
    });
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(res.warnings[0]).toMatch(/TX/);
  });

  it("reports validation errors on invalid state or malformed ZIP", () => {
    const res = standardizeUsAddressOffline({
      street: "123 Main St",
      city: "Nowhere",
      state: "ZZ",
      zip: "123",
    });
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });
});

describe("verifyAddressWithCensus (opt-in US Census Bureau Geocoder)", () => {
  it("parses official Census matches and preserves secondary apartment/suite designator", async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        result: {
          addressMatches: [
            {
              matchedAddress: "4600 SILVER HILL RD, WASHINGTON, DC, 20233",
              addressComponents: {
                fromAddress: "4600",
                preDirection: "",
                streetName: "SILVER HILL",
                suffixType: "RD",
                postDirection: "",
                city: "WASHINGTON",
                state: "DC",
                zip: "20233",
              },
            },
          ],
        },
      }),
    })) as unknown as typeof fetch;

    const res = await verifyAddressWithCensus(
      {
        street: "4600 Silver Hill Road Apt 2A",
        city: "Washington",
        state: "DC",
        zip: "20233",
      },
      mockFetch,
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(res.matched).toBe(true);
    expect(res.suggestions).toHaveLength(1);
    expect(res.suggestions[0].address).toEqual({
      street: "4600 SILVER HILL RD APT 2A",
      city: "WASHINGTON",
      state: "DC",
      zip: "20233",
      country: "US",
    });
  });

  it("returns matched: false gracefully when Census returns no matches", async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ result: { addressMatches: [] } }),
    })) as unknown as typeof fetch;

    const res = await verifyAddressWithCensus(
      { street: "99999 Fake Blvd", city: "Nowhere", state: "TX", zip: "78701" },
      mockFetch,
    );

    expect(res.matched).toBe(false);
    expect(res.suggestions).toEqual([]);
  });
});
