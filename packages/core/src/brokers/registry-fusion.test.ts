import { describe, expect, it } from "vitest";
import {
  compactLegalEntityName,
  fuseMultiStateRegistries,
  parseOregonDfrTxt,
  parseTexasSosCsv,
  parseVermontSosCsv,
} from "./registry-fusion.js";
import {
  isPublicRoleComplianceEmail,
  loadBundledTierBCatalog,
  parseCppaRegistryCsv,
  queryBrokerCatalog,
} from "./catalog.js";
import { TierBCatalogSnapshotSchema } from "./catalog-schema.js";

const SYNTHETIC_CA_HEADER = [
  "Broker ID",
  "Data broker name:",
  '"Doing Business As (DBA), if applicable:"',
  "Data broker primary website:",
  "Data broker primary contact email address:",
  "Data broker's primary website that contains details on how consumers can exercise their CA Consumer Privacy rights:",
  "Data broker collects personal information of minors:",
  "Data broker collects consumers' precise geolocation data",
  "Data broker shared or sold consumers' personal information with a developer of a GenAI system or model in the past year",
].join(",");

const SYNTHETIC_TX_HEADERS = [
  "Registration Number",
  "Full Legal Name",
  "Primary Physical Address",
  "Data Broker Email Address",
  "Website",
  "Consumer Rights Link",
  "Telephone Number",
  "Contact Person",
  "Categories of Data Processed and Transferred",
  "Purchaser Credentialing Process",
  "Data of a Known Child",
  "Number of Security Breaches",
  "Submitted On",
].join(",");

describe("Multi-State Statutory Registry Fusion (Spec 013)", () => {
  it("AC-2: parses official Texas SOS Chapter 510 CSV exports including Appian banners, float breach counts, role-email filtering, and fail-closed bounds", () => {
    const csvWithBanner = [
      "Record Name:,Data Broker Registrations",
      "Exported On:,12/17/2026 3:57 PM CST",
      SYNTHETIC_TX_HEADERS,
      [
        "20260036",
        '"Breached Broker, Inc."',
        '"100 Main St, Austin, TX 78701"',
        "privacy@breached-broker.example.com",
        "breached-broker.example.com",
        "https://breached-broker.example.com/privacy",
        "512-555-0100",
        "Pat Employee",
        "Geolocation",
        "Yes",
        "Yes",
        "2.0",
        "2026-01-15",
      ].join(","),
      [
        "20260037",
        "Employee Email Broker LLC",
        '"200 Elm St, Dallas, TX 75201"',
        "alice.smith@emp-broker.example.org",
        "https://emp-broker.example.org",
        "https://emp-broker.example.org/optout",
        "214-555-0199",
        "Alice Smith",
        "Contact info",
        "No",
        "No",
        "0.0",
        "2026-02-01",
      ].join(","),
    ].join("\n");

    const parsed = parseTexasSosCsv(csvWithBanner, { includeNonRoleEmails: false });
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      registrationNumber: "20260036",
      name: "Breached Broker, Inc.",
      complianceEmail: "privacy@breached-broker.example.com",
      privacyUrl: "https://breached-broker.example.com/privacy",
      disclosures: {
        dataOfKnownChild: true,
        purchaserCredentialing: true,
        securityBreaches: 2,
        submittedOn: "2026-01-15",
      },
    });
    // Non-role individual employee mailbox omitted by default
    expect(parsed[1]?.complianceEmail).toBeUndefined();

    // Private local household mode allows retaining non-role mailbox
    const parsedPrivate = parseTexasSosCsv(csvWithBanner, { includeNonRoleEmails: true });
    expect(parsedPrivate[1]?.complianceEmail).toBe("alice.smith@emp-broker.example.org");

    // Fail-closed validation: empty, HTML, missing headers, oversize
    expect(() => parseTexasSosCsv("")).toThrow(/empty/i);
    expect(() => parseTexasSosCsv("<!DOCTYPE html><html>error</html>")).toThrow(/HTML/i);
    expect(() => parseTexasSosCsv("ColA,ColB\n1,2")).toThrow(/missing required headers/i);
    const oversized = `${SYNTHETIC_TX_HEADERS}\n${"a".repeat(5 * 1024 * 1024 + 64)}`;
    expect(() => parseTexasSosCsv(oversized)).toThrow(/exceeds maximum/i);
  });

  it("AC-3: parses official Oregon DFR tab-delimited dfcs_db.txt, deduplicates license rows, extracts domain-like ABNs, and fails closed on invalid input", () => {
    const tsv = [
      "\tDATA-00068\tBEEN VERIFIED LLC\twww.beenverified.com\t123 Main\tNew York\t\tNY\t10001\t5551112222\t20240101\t20261231",
      "\tDATA-00068\tBEEN VERIFIED LLC\twww.beenverified.com\t123 Main\tNew York\t\tNY\t10001\t5551112222\t20240101\t20261231",
      "\tDATA-00266\tPEEKYOU LLC\tPeekYou\t456 Pine\tPortland\t\tOR\t97201\t5553334444\t20240315\t20270315",
      "\tNOT-A-DATA-LIC\tIgnored Entity\t\t\t\t\t\t\t\t20240101\t20261231",
    ].join("\n");

    const parsed = parseOregonDfrTxt(tsv);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      licenseNumber: "DATA-00068",
      name: "BEEN VERIFIED LLC",
      websites: ["https://www.beenverified.com/"],
      registration: {
        licenseNumber: "DATA-00068",
        startDate: "2024-01-01",
        renewalDate: "2026-12-31",
      },
    });
    expect(parsed[1]).toMatchObject({
      licenseNumber: "DATA-00266",
      name: "PEEKYOU LLC",
      dba: ["PeekYou"],
      websites: [],
    });

    expect(() => parseOregonDfrTxt("<html>500 Error</html>")).toThrow(/HTML/i);
    expect(() => parseOregonDfrTxt("header1\theader2\nfoo\tbar")).toThrow(/zero valid/i);
  });

  it("AC-4: parses Vermont Act 138 (2027-01-01) CSV exports with flexible header variants and fuses into vt-* entries", () => {
    const caSnapshot = parseCppaRegistryCsv(
      [
        SYNTHETIC_CA_HEADER,
        "1001,Alpha Data LLC,Alpha,https://alpha-data.example.com,privacy@alpha-data.example.com,https://alpha-data.example.com/optout,No,No,No",
      ].join("\n"),
      { lastModified: "2026-10-30" },
    );

    const vtCsv = [
      "Registration Number,Data Broker Name,Website,Deletion URL,Contact Email,Minors Data,Security Breaches",
      "VT-2027-01,Alpha Data Incorporated,https://alpha-data.example.com,https://alpha-data.example.com/delete,privacy@alpha-data.example.com,No,0",
      "VT-2027-02,Green Mountain Aggregator LLC,https://gm-agg.example.org,https://gm-agg.example.org/optout,optout@gm-agg.example.org,Yes,1",
    ].join("\n");

    const vtRecords = parseVermontSosCsv(vtCsv);
    expect(vtRecords).toHaveLength(2);
    expect(vtRecords[1]).toMatchObject({
      registrationId: "VT-2027-02",
      name: "Green Mountain Aggregator LLC",
      minors: true,
      securityBreaches: 1,
    });

    const fused = fuseMultiStateRegistries({
      caSnapshot,
      vtRecords,
      lastModified: "2027-01-02",
    });
    expect(fused.recordCount).toBe(2);
    const alpha = fused.entries.find((e) => e.id === "cppa-1001");
    expect(alpha?.registries).toEqual(["ca", "vt"]);
    expect(alpha?.registryIds.vt).toBe("VT-2027-01");

    const gm = fused.entries.find((e) => e.id === "vt-vt-2027-02");
    expect(gm).toBeDefined();
    expect(gm?.registries).toEqual(["vt"]);
    expect(gm?.priorityTier).toBe("critical"); // minors = true
    expect(fused.sources?.find((s) => s.state === "vt")?.status).toBe("active");
  });

  it("AC-5: deterministically merges compact legal-name variants, guards shared parent domains from false merges, preserves cppa-* IDs, and computes priority + cascade counts", () => {
    expect(compactLegalEntityName("BeenVerified, LLC")).toBe("beenverified");
    expect(compactLegalEntityName("BEEN VERIFIED LLC")).toBe("beenverified");
    expect(compactLegalEntityName("JD Power, a Corporation of Delaware")).toBe("jdpower");
    expect(compactLegalEntityName("Dun & Bradstreet, Inc.")).toBe("dunandbradstreet");

    const caSnapshot = parseCppaRegistryCsv(
      [
        SYNTHETIC_CA_HEADER,
        // Two distinct subsidiaries sharing the same corporate website — must NOT merge via shared domain
        "2001,Subsidiary One LLC,,https://shared-parent.example.com,privacy@shared-parent.example.com,https://shared-parent.example.com/privacy,No,No,No",
        "2002,Subsidiary Two LLC,,https://shared-parent.example.com,privacy@shared-parent.example.com,https://shared-parent.example.com/privacy,No,No,No",
        // BeenVerified CA entry (should merge with OR "BEEN VERIFIED LLC" + TX entry)
        "2003,BeenVerified LLC,,https://www.beenverified.com,privacy@beenverified.com,https://www.beenverified.com/app/optout/search,No,Yes,No",
      ].join("\n"),
      { lastModified: "2026-10-30" },
    );

    const txRecords = parseTexasSosCsv(
      [
        SYNTHETIC_TX_HEADERS,
        "20260001,Subsidiary Three LLC,Austin TX,privacy@shared-parent.example.com,https://shared-parent.example.com,https://shared-parent.example.com/privacy,555,Staff,All,No,No,0,2026-01-10",
        "20260002,Been Verified Inc.,New York NY,privacy@beenverified.com,https://beenverified.com,https://www.beenverified.com/app/optout/search,555,Staff,All,Yes,No,1.0,2026-01-10",
      ].join("\n"),
    );

    const orRecords = parseOregonDfrTxt(
      [
        "\tDATA-00068\tBEEN VERIFIED LLC\twww.beenverified.com\t123 Main\tNY\t\tNY\t10001\t555\t20240101\t20261231",
        "\tDATA-00266\tPEEKYOU LLC\tPeekYou\t456 Pine\tOR\t\tOR\t97201\t555\t20240101\t20261231",
      ].join("\n"),
    );

    const fused = fuseMultiStateRegistries({
      caSnapshot,
      txRecords,
      orRecords,
      lastModified: "2026-12-17",
    });

    // 3 CA + 1 TX-new (Subsidiary Three did NOT falsely merge on shared-parent.example.com!) + 1 OR-new (PeekYou) = 5
    expect(fused.recordCount).toBe(5);
    expect(fused.entries.find((e) => e.id === "tx-20260001")?.name).toBe("Subsidiary Three LLC");

    // BeenVerified preserved its exact cppa-2003 ID and merged CA + TX + OR!
    const bv = fused.entries.find((e) => e.id === "cppa-2003");
    expect(bv).toBeDefined();
    expect(bv?.registries).toEqual(["ca", "tx", "or"]);
    expect(bv?.registryIds).toEqual({ ca: "2003", tx: "20260002", or: "DATA-00068" });
    expect(bv?.txDisclosures?.securityBreaches).toBe(1);
    expect(bv?.priorityTier).toBe("critical");
    expect(bv?.parentFamilyId).toBe("beenverified");
    expect(bv?.tags).toEqual(expect.arrayContaining(["multi_state", "tx_breach_reported", "cascade_hub"]));

    // PeekYou from Oregon is net-new and matches verified PeekYou critical cascade family
    const peekyou = fused.entries.find((e) => e.id === "or-data-00266");
    expect(peekyou).toBeDefined();
    expect(peekyou?.registries).toEqual(["or"]);
    expect(peekyou?.priorityTier).toBe("critical");
    expect(peekyou?.parentFamilyId).toBe("peekyou");

    // Vermont source hook present as upcoming_2027 when no VT rows supplied
    expect(fused.sources?.find((s) => s.state === "vt")?.status).toBe("upcoming_2027");
  });

  it("AC-6: preserves backward compatibility with legacy v1 cppa-california-data-broker-registry snapshots", () => {
    const legacyV1 = TierBCatalogSnapshotSchema.parse({
      version: 1,
      source: "cppa-california-data-broker-registry",
      sourceUrl: "https://www.cppa.ca.gov/data_broker_registry/registry.csv",
      lastModified: "2026-10-30",
      recordCount: 1,
      entries: [
        {
          id: "cppa-1000",
          cppaBrokerId: "1000",
          name: "Legacy CA Broker LLC",
          dba: [],
          websites: ["https://legacy.example.com/"],
          contactKind: "privacy_portal",
          disclosures: {},
          regulated: {},
          metrics: {},
          tierAAdapterIds: [],
          skipRecommendation: "none",
        },
      ],
    });
    expect(legacyV1.entries[0]?.registries).toEqual(["ca"]);
    expect(legacyV1.entries[0]?.priorityTier).toBe("standard");
    expect(legacyV1.entries[0]?.tags).toEqual([]);
  });

  it("AC-1 & AC-7: bundled master catalog supports state, priority, breach, child-data, and cascade family queries", () => {
    const catalog = loadBundledTierBCatalog();
    expect(catalog.version).toBe(2);
    expect(catalog.source).toBe("abrogare-multi-state-registry-catalog");
    expect(catalog.recordCount).toBeGreaterThanOrEqual(740);
    expect(catalog.sources?.map((s) => s.state)).toEqual(["ca", "tx", "or", "vt"]);

    const txBreached = queryBrokerCatalog(null, { registry: "tx", filterBreached: true, limit: 50 });
    expect(txBreached.totalMatched).toBeGreaterThanOrEqual(5);
    expect(txBreached.items.every((i) => (i.txDisclosures?.securityBreaches ?? 0) > 0)).toBe(true);

    const orOnly = queryBrokerCatalog(null, { registry: "or", limit: 500 });
    expect(orOnly.totalMatched).toBeGreaterThanOrEqual(390);

    const multiState = queryBrokerCatalog(null, { registry: "multi", limit: 50 });
    expect(multiState.totalMatched).toBeGreaterThanOrEqual(400);
    expect(multiState.items.every((i) => (i.registries?.length ?? 0) >= 2)).toBe(true);

    const critical = queryBrokerCatalog(null, { priority: "critical", limit: 100 });
    expect(critical.totalMatched).toBeGreaterThanOrEqual(50);
    expect(critical.items.every((i) => i.priorityTier === "critical")).toBe(true);

    const pcFamily = queryBrokerCatalog(null, { familyId: "peopleconnect", limit: 50 });
    expect(pcFamily.totalMatched).toBeGreaterThanOrEqual(3);
    expect(pcFamily.items.every((i) => i.parentFamilyId === "peopleconnect")).toBe(true);
  });

  it("Adversarial hardening: rejects personal-name+role emails, fails closed on contradictory name vs domain evidence, and deduplicates same-state entities", () => {
    // Personal employee mailbox with two non-role name tokens + role keyword must be rejected
    expect(isPublicRoleComplianceEmail("john.smith.privacy@example.com")).toBe(false);
    expect(isPublicRoleComplianceEmail("alice.jones+optout@example.org")).toBe(false);
    // Legitimate corporate/product role mailboxes remain accepted
    expect(isPublicRoleComplianceEmail("privacy.officer@example.com")).toBe(true);
    expect(isPublicRoleComplianceEmail("placeiq.privacy@example.com")).toBe(true);

    const caSnapshot = parseCppaRegistryCsv(
      [
        SYNTHETIC_CA_HEADER,
        "3001,Alpha Records LLC,,https://alpha-records.example.com,privacy@alpha-records.example.com,https://alpha-records.example.com/optout,No,No,No",
        "3002,Beta Insights LLC,,https://beta-insights.example.com,privacy@beta-insights.example.com,https://beta-insights.example.com/optout,No,No,No",
      ].join("\n"),
      { lastModified: "2026-10-30" },
    );

    const txRecords = parseTexasSosCsv(
      [
        SYNTHETIC_TX_HEADERS,
        // Contradictory evidence: name matches Alpha (3001) but website uniquely matches Beta (3002) -> MUST NOT merge!
        "20260101,Alpha Records LLC,Austin TX,privacy@alpha-records.example.com,https://beta-insights.example.com,https://beta-insights.example.com/privacy,555,Staff,All,No,No,0,2026-01-10",
        // Same-state duplicate entity (two TX rows for Lone Star Data LLC) -> MUST fuse into 1 entry with max breaches!
        "20260102,Lone Star Data LLC,Dallas TX,privacy@lonestardata.example.com,https://lonestardata.example.com,https://lonestardata.example.com/privacy,555,Staff,All,No,No,0,2026-01-10",
        "20260103,Lone Star Data Inc.,Dallas TX,privacy@lonestardata.example.com,https://lonestardata.example.com,https://lonestardata.example.com/privacy,555,Staff,All,No,Yes,2.0,2026-02-10",
      ].join("\n"),
    );

    const fused = fuseMultiStateRegistries({
      caSnapshot,
      txRecords,
      lastModified: "2026-12-17",
    });

    // 2 CA + 1 unmerged contradictory TX + 1 deduplicated Lone Star TX = 4
    expect(fused.recordCount).toBe(4);
    expect(fused.entries.find((e) => e.id === "cppa-3001")?.registries).toEqual(["ca"]);
    expect(fused.entries.find((e) => e.id === "cppa-3002")?.registries).toEqual(["ca"]);
    const loneStar = fused.entries.find((e) => e.id === "tx-20260102");
    expect(loneStar).toBeDefined();
    expect(loneStar?.txDisclosures?.securityBreaches).toBe(2);
    expect(loneStar?.disclosures.minors).toBe(true);
  });
});
