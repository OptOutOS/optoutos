import { describe, expect, it } from "vitest";
import {
  getJurisdiction,
  inferJurisdiction,
  isJurisdictionInForce,
  listJurisdictions,
  resolveJurisdiction,
} from "./jurisdictions.js";

describe("jurisdiction registry", () => {
  it("includes the verified state privacy-law jurisdictions and shared fallbacks", () => {
    const ids = listJurisdictions().map(({ id }) => id);

    expect(ids).toEqual([
      "us-ca",
      "us-co",
      "us-ct",
      "us-de",
      "us-ia",
      "us-in",
      "us-ky",
      "us-la",
      "us-md",
      "us-mn",
      "us-mt",
      "us-ne",
      "us-nh",
      "us-nj",
      "us-ok",
      "us-or",
      "us-ri",
      "us-tn",
      "us-tx",
      "us-ut",
      "us-va",
      "us-general",
      "eu",
      "uk",
      "ca-pipeda",
      "ca-qc",
      "general",
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("returns undefined for unknown explicit IDs", () => {
    expect(getJurisdiction("us-xx")).toBeUndefined();
  });

  it("keeps statutory citations, deadlines, regulator URLs, and California DROP details", () => {
    const byId = new Map(listJurisdictions().map((entry) => [entry.id, entry]));

    expect(byId.get("us-ca")).toMatchObject({
      statuteName: "California Consumer Privacy Act (CCPA / CPRA) & Delete Act",
      citation:
        "Cal. Civ. Code §§ 1798.105, 1798.120, 1798.121, 1798.130, 1798.99.80-89; 11 CCR §§ 7021, 7026, 7027, 7612-7621",
      responseDeadlineDays: 45,
      confirmReceiptBusinessDays: 10,
      optOutBusinessDays: 15,
      extendedDeadlineDays: 90,
      regulatorUrl: "https://cppa.ca.gov/webapplications/complaint",
      extraPortalNote: "California DROP: https://privacy.ca.gov/drop/",
    });
    expect(byId.get("us-co")).toMatchObject({
      citation: "C.R.S. § 6-1-1306",
      responseDeadlineDays: 45,
      regulatorUrl: "https://coag.gov/file-complaint/",
    });
    expect(byId.get("us-tx")).toMatchObject({
      citation: "Tex. Bus. & Com. Code § 541.051",
      responseDeadlineDays: 45,
      regulatorUrl: "https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint",
    });
    expect(byId.get("us-general")).toMatchObject({
      citation: expect.stringContaining("FTC Act § 5"),
      responseDeadlineDays: 30,
      regulatorUrl: "https://reportfraud.ftc.gov/",
    });
    expect(byId.get("eu")).toMatchObject({
      citation: expect.stringContaining("3(2), 17, 19, and 21"),
      responseDeadlineDays: 30,
      regulatorUrl: "https://www.edpb.europa.eu/about-edpb/about-edpb/members_en",
    });
    expect(byId.get("uk")).toMatchObject({
      statuteName: "UK General Data Protection Regulation (UK GDPR)",
      responseDeadlineDays: 30,
      regulatorUrl: "https://ico.org.uk/make-a-complaint/",
    });
    expect(byId.get("ca-pipeda")).toMatchObject({
      statuteName: expect.stringContaining("PIPEDA"),
      responseDeadlineDays: 30,
      regulatorUrl: "https://www.priv.gc.ca/en/report-a-concern/file-a-formal-privacy-complaint/",
    });
    expect(byId.get("ca-qc")).toMatchObject({
      statuteName: expect.stringContaining("Quebec Law 25"),
      responseDeadlineDays: 30,
      regulatorUrl: "https://www.cai.gouv.qc.ca/en/",
    });

    for (const jurisdiction of listJurisdictions()) {
      expect(jurisdiction.label.length).toBeGreaterThan(0);
      expect(jurisdiction.legalDemandText.length).toBeGreaterThan(0);
      expect(jurisdiction.idRefusalText.length).toBeGreaterThan(0);
      expect(jurisdiction.regulatorUrl).toMatch(/^https:\/\//);
      expect(jurisdiction.responseDeadlineDays).toBeGreaterThan(0);
    }
  });
});

describe("inferJurisdiction", () => {
  it.each([
    ["CA", "us-ca"],
    ["California", "us-ca"],
    ["CO", "us-co"],
    ["Colorado", "us-co"],
    ["TX", "us-tx"],
    ["Texas", "us-tx"],
    ["WA", "us-general"],
  ])("maps US state %s to %s", (state, expectedId) => {
    expect(inferJurisdiction([{ state }]).id).toBe(expectedId);
  });

  it.each(["US", "USA", "United States"])("recognizes country %s", (country) => {
    expect(inferJurisdiction([{ state: "Texas", country }]).id).toBe("us-tx");
  });

  it("uses only the first address", () => {
    expect(
      inferJurisdiction([
        { state: "Texas", country: "US" },
        { state: "Quebec", country: "Canada" },
      ]).id,
    ).toBe("us-tx");
  });

  it.each([
    ["CA", "ca-pipeda"],
    ["Canada", "ca-pipeda"],
    ["QC", "ca-qc"],
    ["Quebec", "ca-qc"],
  ])("maps Canadian address state %s to %s", (state, expectedId) => {
    expect(inferJurisdiction([{ state, country: "Canada" }]).id).toBe(expectedId);
  });

  it("recognizes Quebec by state even when country is omitted", () => {
    expect(inferJurisdiction([{ state: "Quebec" }]).id).toBe("ca-qc");
  });

  it.each(["UK", "GB", "United Kingdom"])("recognizes UK country %s", (country) => {
    expect(inferJurisdiction([{ country }]).id).toBe("uk");
  });

  it.each(["DE", "FR", "NL", "IE", "ES", "IT", "SE", "NO", "IS", "LI", "PL", "BE", "AT", "DK", "FI", "PT", "CZ", "RO", "GR", "HU"])(
    "recognizes EU/EEA country %s",
    (country) => {
      expect(inferJurisdiction([{ country }]).id).toBe("eu");
    },
  );

  it("activates newly enacted Jan 1, 2027 state statutes (LA, OK) at local CST midnight, never early or on invalid dates", () => {
    // 2027-01-01T00:00:00Z is Dec 31 18:00 CST (still 2026 in America/Chicago);
    // 2027-01-01T05:59:59Z is Dec 31 23:59:59 CST;
    // 2027-01-01T06:00:00Z is Jan 1 00:00:00 CST (effective).
    const utcMidnightDec31Local = new Date("2027-01-01T00:00:00.000Z");
    const oneSecBeforeCstMidnight = new Date("2027-01-01T05:59:59.000Z");
    const cstMidnightJan12027 = new Date("2027-01-01T06:00:00.000Z");
    const invalidDate = new Date("not-a-date");

    const la = getJurisdiction("us-la")!;
    const ok = getJurisdiction("us-ok")!;
    expect(la.citation).toBe("La. R.S. 51:1780.1–1780.5");
    expect(ok.citation).toBe("75A O.S. §§ 300–320");
    expect(la.effectiveTimeZone).toBe("America/Chicago");
    expect(ok.effectiveTimeZone).toBe("America/Chicago");

    expect(isJurisdictionInForce(la, utcMidnightDec31Local)).toBe(false);
    expect(isJurisdictionInForce(ok, utcMidnightDec31Local)).toBe(false);
    expect(isJurisdictionInForce(la, oneSecBeforeCstMidnight)).toBe(false);
    expect(isJurisdictionInForce(ok, oneSecBeforeCstMidnight)).toBe(false);
    expect(isJurisdictionInForce(la, invalidDate)).toBe(false);
    expect(isJurisdictionInForce(ok, invalidDate)).toBe(false);

    expect(isJurisdictionInForce(la, cstMidnightJan12027)).toBe(true);
    expect(isJurisdictionInForce(ok, cstMidnightJan12027)).toBe(true);

    expect(inferJurisdiction([{ state: "LA", country: "US" }], oneSecBeforeCstMidnight).id).toBe("us-general");
    expect(inferJurisdiction([{ state: "Oklahoma", country: "US" }], oneSecBeforeCstMidnight).id).toBe("us-general");
    expect(inferJurisdiction([{ state: "LA", country: "US" }], invalidDate).id).toBe("us-general");
    expect(inferJurisdiction([{ state: "LA", country: "US" }], cstMidnightJan12027).id).toBe("us-la");
    expect(inferJurisdiction([{ state: "Oklahoma", country: "US" }], cstMidnightJan12027).id).toBe("us-ok");

    // Explicit future selection must not bypass effective-date guard
    expect(resolveJurisdiction("us-la", [{ state: "LA", country: "US" }], oneSecBeforeCstMidnight).id).toBe("us-general");
    expect(resolveJurisdiction("us-ok", [{ state: "OK", country: "US" }], oneSecBeforeCstMidnight).id).toBe("us-general");
    expect(resolveJurisdiction("us-la", [{ state: "TX", country: "US" }], cstMidnightJan12027).id).toBe("us-la");
    expect(resolveJurisdiction("us-ok", [{ state: "TX", country: "US" }], cstMidnightJan12027).id).toBe("us-ok");
  });

  it("uses general fallback for empty and unknown addresses", () => {
    expect(inferJurisdiction().id).toBe("general");
    expect(inferJurisdiction([]).id).toBe("general");
    expect(inferJurisdiction([{ country: "Atlantis" }]).id).toBe("general");
  });
});

describe("resolveJurisdiction", () => {
  it("prefers a valid explicit ID over inferred addresses", () => {
    expect(resolveJurisdiction("uk", [{ state: "Texas", country: "US" }]).id).toBe("uk");
  });

  it("falls back to inferred addresses for an unknown explicit ID", () => {
    expect(resolveJurisdiction("not-a-jurisdiction", [{ state: "Texas" }]).id).toBe("us-tx");
  });

  it("infers when the explicit ID is omitted", () => {
    expect(resolveJurisdiction(undefined, [{ country: "Canada", state: "QC" }]).id).toBe("ca-qc");
  });
});
