import { describe, expect, it } from "vitest";
import {
  buildBrokerAliasAddress,
  extractEmailDomain,
  MAIL_PROVIDER_PRESETS,
  validateMailHost,
} from "./aliases.js";

describe("email aliases & presets", () => {
  it("exposes Purelymail, Migadu, Fastmail, and Custom presets with TLS ports", () => {
    expect(MAIL_PROVIDER_PRESETS.purelymail.smtpHost).toBe("smtp.purelymail.com");
    expect(MAIL_PROVIDER_PRESETS.purelymail.smtpPort).toBe(465);
    expect(MAIL_PROVIDER_PRESETS.purelymail.imapHost).toBe("imap.purelymail.com");
    expect(MAIL_PROVIDER_PRESETS.purelymail.imapPort).toBe(993);
    expect(MAIL_PROVIDER_PRESETS.purelymail.defaultAliasStrategy).toBe("symbolic_subaddress");

    expect(MAIL_PROVIDER_PRESETS.migadu.smtpHost).toBe("smtp.migadu.com");
    expect(MAIL_PROVIDER_PRESETS.migadu.recommendedMaxEmailsPerDay).toBeLessThanOrEqual(15);
  });

  it("builds deterministic per-broker aliases for all four routing strategies", () => {
    const base = "optout@example.com";
    expect(
      buildBrokerAliasAddress({ fromAddress: base, aliasStrategy: "none" }, "spokeo"),
    ).toBe("optout@example.com");

    expect(
      buildBrokerAliasAddress({ fromAddress: base, aliasStrategy: "plus_subaddress" }, "whitepages"),
    ).toBe("optout+whitepages@example.com");

    expect(
      buildBrokerAliasAddress(
        { fromAddress: base, aliasStrategy: "symbolic_subaddress" },
        "beenverified",
      ),
    ).toBe("optout_beenverified@example.com");

    expect(
      buildBrokerAliasAddress(
        {
          fromAddress: base,
          aliasStrategy: "domain_prefix",
          aliasDomain: "privacy.example.net",
          aliasPrefix: "remove",
        },
        "truepeoplesearch",
      ),
    ).toBe("remove-truepeoplesearch@privacy.example.net");
  });

  it("strips prior subaddress tags before applying a new broker tag", () => {
    expect(
      buildBrokerAliasAddress(
        { fromAddress: "optout+old@example.com", aliasStrategy: "plus_subaddress" },
        "spokeo",
      ),
    ).toBe("optout+spokeo@example.com");
  });

  it("rejects header injection and control characters in addresses and hosts", () => {
    expect(() =>
      buildBrokerAliasAddress(
        { fromAddress: "optout@example.com\r\nBcc: evil@example.com", aliasStrategy: "none" },
        "spokeo",
      ),
    ).toThrow(/valid fromAddress/i);

    expect(validateMailHost("169.254.169.254").ok).toBe(false);
    expect(validateMailHost("fe80::1").ok).toBe(false);
    expect(validateMailHost("metadata.google.internal").ok).toBe(false);
    expect(validateMailHost("smtp://smtp.purelymail.com").ok).toBe(false);
    expect(validateMailHost("smtp.purelymail.com\r\n").ok).toBe(false);
    expect(validateMailHost("smtp.purelymail.com")).toEqual({
      ok: true,
      host: "smtp.purelymail.com",
    });
  });

  it("extracts lowercase domain from compliance email addresses", () => {
    expect(extractEmailDomain("Privacy@Spokeo.COM")).toBe("spokeo.com");
    expect(extractEmailDomain("not-an-email")).toBeUndefined();
  });
});
