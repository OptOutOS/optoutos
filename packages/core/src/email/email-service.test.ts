import { describe, expect, it, vi } from "vitest";
import type { BrokerEmailRequest, Household } from "../people/types.js";
import {
  resolveEffectiveSettings,
  sanitizeHouseholdSettingsForClient,
} from "../people/settings.js";
import { draftRemovalEmail } from "./letter-generator.js";
import {
  EmailRateLimitError,
  sendRemovalEmailViaTransport,
  syncBrokerRepliesViaImap,
  type ResolvedEmailTransportConfig,
} from "./email-service.js";

const SAMPLE_HOUSEHOLD: Household = {
  people: [
    {
      id: "00000000-0000-4000-8000-000000000001",
      firstName: "Jane",
      lastName: "Doe",
      emails: ["jane@example.com"],
      phones: [],
      addresses: [{ street: "100 Main St", city: "Seattle", state: "WA", zip: "98101", country: "US" }],
      brokerRunHistory: {},
      dismissedCandidates: [],
    },
  ],
  relationships: [],
};

const SAMPLE_PROFILE = {
  ...SAMPLE_HOUSEHOLD.people[0]!,
  relatives: [],
};

const SAMPLE_TRANSPORT: ResolvedEmailTransportConfig = {
  smtpConfigured: true,
  imapConfigured: true,
  smtp: {
    host: "smtp.purelymail.com",
    port: 465,
    security: "tls",
    username: "optout@example.com",
    password: "test-pw",
  },
  imap: {
    host: "imap.purelymail.com",
    port: 993,
    username: "optout@example.com",
    password: "test-pw",
  },
  fromAddress: "optout@example.com",
  aliasStrategy: "symbolic_subaddress",
  maxEmailsPerDay: 2,
};

describe("email-service", () => {
  it("routes outbound mail with per-broker alias, Message-ID, and follow-up threading", async () => {
    const draft = draftRemovalEmail({
      brokerId: "spokeo",
      brokerName: "Spokeo",
      complianceEmail: "privacy@spokeo.com",
      person: SAMPLE_PROFILE,
      replyToEmail: "optout_spokeo@example.com",
      match: {
        candidate: {
          candidateId: "spokeo-p123",
          observedName: "Jane Doe",
          observedCity: "Seattle",
          observedState: "WA",
          profileUrl: "https://www.spokeo.com/Jane-Doe/Washington/Seattle/p123",
        },
        score: 0.9,
        matchedFields: ["name", "city", "state"],
        signals: [],
      },
      referenceId: "req-a1b2c3d4",
    });

    expect(draft.body).toContain("optout_spokeo@example.com");
    expect(draft.valuesIncluded.email).toBe("optout_spokeo@example.com");

    const sendFn = vi.fn().mockResolvedValue({
      messageId: "<req-a1b2c3d4.11223344@example.com>",
      acceptedAt: "2026-12-15T05:00:00.000Z",
      serverResponse: "250 OK",
    });

    const sent = await sendRemovalEmailViaTransport({
      draft,
      brokerId: "spokeo",
      transport: SAMPLE_TRANSPORT,
      household: SAMPLE_HOUSEHOLD,
      existingRequest: {
        ref: "req-a1b2c3d4",
        state: "sent",
        sentAt: "2026-12-01T00:00:00.000Z",
        dueAt: "2027-01-15T00:00:00.000Z",
        refusalCount: 0,
        lastUpdatedAt: "2026-12-01T00:00:00.000Z",
        messageId: "<initial-msg@example.com>",
      },
      sendFn,
    });

    expect(sent.replyAlias).toBe("optout_spokeo@example.com");
    expect(sendFn).toHaveBeenCalledWith(
      SAMPLE_TRANSPORT.smtp,
      expect.objectContaining({
        from: "optout_spokeo@example.com",
        replyTo: "optout_spokeo@example.com",
        to: "privacy@spokeo.com",
        inReplyTo: "<initial-msg@example.com>",
        references: ["<initial-msg@example.com>"],
      }),
    );
  });

  it("enforces the household-wide 24-hour SMTP send rate cap", async () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    const busyHousehold: Household = {
      ...SAMPLE_HOUSEHOLD,
      people: [
        {
          ...SAMPLE_HOUSEHOLD.people[0]!,
          brokerRunHistory: {
            spokeo: {
              lastRunAt: "2026-12-15T10:00:00.000Z",
              lastStatus: "submitted",
              emailRequest: {
                ref: "req-11111111",
                state: "sent",
                sentAt: "2026-12-15T10:00:00.000Z",
                dueAt: "2027-01-29T10:00:00.000Z",
                refusalCount: 0,
                lastUpdatedAt: "2026-12-15T10:00:00.000Z",
                transport: "smtp",
              },
            },
            whitepages: {
              lastRunAt: "2026-12-15T11:00:00.000Z",
              lastStatus: "submitted",
              emailRequest: {
                ref: "req-22222222",
                state: "sent",
                sentAt: "2026-12-15T11:00:00.000Z",
                dueAt: "2027-01-29T11:00:00.000Z",
                refusalCount: 0,
                lastUpdatedAt: "2026-12-15T11:00:00.000Z",
                transport: "smtp",
              },
            },
          },
        },
      ],
    };

    const draft = draftRemovalEmail({
      brokerId: "beenverified",
      brokerName: "BeenVerified",
      complianceEmail: "privacy@beenverified.com",
      person: SAMPLE_PROFILE,
      match: {
        candidate: {
          candidateId: "bv-123",
          observedName: "Jane Doe",
          observedCity: "Seattle",
          observedState: "WA",
        },
        score: 0.9,
        matchedFields: ["name", "city", "state"],
        signals: [],
      },
      referenceId: "req-33333333",
    });

    await expect(
      sendRemovalEmailViaTransport({
        draft,
        brokerId: "beenverified",
        transport: SAMPLE_TRANSPORT,
        household: busyHousehold,
        now,
        sendFn: vi.fn(),
      }),
    ).rejects.toThrow(EmailRateLimitError);
  });

  it("classifies unseen IMAP broker replies and deduplicates repeated polls", async () => {
    const existing: BrokerEmailRequest = {
      ref: "req-a1b2c3d4",
      state: "sent",
      sentAt: "2026-12-14T10:00:00.000Z",
      dueAt: "2027-01-28T10:00:00.000Z",
      refusalCount: 0,
      lastUpdatedAt: "2026-12-14T10:00:00.000Z",
      transport: "smtp",
      replyAlias: "optout_spokeo@example.com",
      messageId: "<req-a1b2c3d4.01@example.com>",
    };

    const fetchFn = vi.fn().mockResolvedValue([
      {
        seq: 42,
        messageId: "<broker-reply-1@spokeo.example.com>",
        from: "privacy@spokeo.com",
        to: "optout_spokeo@example.com",
        subject: "Re: Deletion Request [Ref: req-a1b2c3d4]",
        text: "Please provide a copy of your government-issued photo ID to verify your identity. Case #CASE-7788.",
      },
    ]);

    const first = await syncBrokerRepliesViaImap({
      transport: SAMPLE_TRANSPORT,
      brokerComplianceEmail: "privacy@spokeo.com",
      existingRequest: existing,
      fetchFn,
    });

    expect(first.newRepliesCount).toBe(1);
    expect(first.classification?.category).toBe("wants_id");
    expect(first.updatedRequest.state).toBe("wants_id");
    expect(first.updatedRequest.refusalCount).toBe(1);
    expect(first.updatedRequest.brokerTicketId).toBe("CASE-7788");
    expect(first.updatedRequest.lastReplyMessageId).toBe("<broker-reply-1@spokeo.example.com>");

    // Second poll sees the same Message-ID — must NOT increment refusalCount twice!
    const second = await syncBrokerRepliesViaImap({
      transport: SAMPLE_TRANSPORT,
      brokerComplianceEmail: "privacy@spokeo.com",
      existingRequest: first.updatedRequest,
      fetchFn,
    });

    expect(second.newRepliesCount).toBe(0);
    expect(second.updatedRequest.refusalCount).toBe(1);
  });

  it("never exposes plaintext SMTP/IMAP passwords in client-sanitized or effective settings", () => {
    const rawSettings = {
      emailTransport: {
        providerPreset: "purelymail" as const,
        smtpHost: "smtp.purelymail.com",
        smtpPort: 465,
        smtpSecurity: "tls" as const,
        imapHost: "imap.purelymail.com",
        imapPort: 993,
        username: "optout@example.com",
        fromAddress: "optout@example.com",
        password: "secret-pw",
        imapPassword: "imap-pw",
      },
    };

    const sanitized = sanitizeHouseholdSettingsForClient(rawSettings);
    expect(JSON.stringify(sanitized)).not.toContain("secret-pw");
    expect(JSON.stringify(sanitized)).not.toContain("imap-pw");
    expect(sanitized.emailTransport?.hasPassword).toBe(true);
    expect(sanitized.emailTransport?.hasImapPassword).toBe(true);

    const effective = resolveEffectiveSettings(rawSettings, {});
    expect(JSON.stringify(effective)).not.toContain("secret-pw");
    expect(JSON.stringify(effective)).not.toContain("imap-pw");
    expect(effective.emailTransport.smtpConfigured).toBe(true);
    expect(effective.emailTransport.imapConfigured).toBe(true);
  });
});
