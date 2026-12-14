import { describe, expect, it } from "vitest";
import {
  MAX_REPLY_CHARS,
  SHARED_MAIL_DOMAINS,
  classifyBrokerReply,
  stripQuotedReply,
} from "./reply-classifier.js";

describe("classifyBrokerReply", () => {
  it("exports the reply size limit and shared mail domains", () => {
    expect(MAX_REPLY_CHARS).toBe(32_768);
    expect(SHARED_MAIL_DOMAINS.has("gmail.com")).toBe(true);
    expect(SHARED_MAIL_DOMAINS.has("zendesk.com")).toBe(true);
  });

  it("classifies delivery failures before other signals", () => {
    expect(classifyBrokerReply("Your request was received, but delivery failed: 550 5.1.1 user unknown").category).toBe("bounced");
    expect(classifyBrokerReply("Mailer-Daemon: address not found; message undeliverable").category).toBe("bounced");
  });

  it("extracts moved-to contact addresses and defaults to manual verification", () => {
    const result = classifyBrokerReply("Please send your request to privacy@other.example.com");
    expect(result.category).toBe("moved");
    expect(result.redirectEmail).toBe("privacy@other.example.com");
    expect(result.redirectDomainTrusted).toBe(false);
    expect(result.requiresManualDomainVerification).toBe(true);
  });

  it("recognizes alternate moved contact wording", () => {
    expect(classifyBrokerReply("Contact privacy@other.example.com instead").category).toBe("moved");
    expect(classifyBrokerReply("Our new privacy email is privacy@other.example.com").category).toBe("moved");
    expect(classifyBrokerReply("We moved to privacy@other.example.com").category).toBe("moved");
  });

  it("trusts a same-registered-domain redirect only when a broker email is known", () => {
    const result = classifyBrokerReply("Please send your request to privacy@www.acme.example.com", {
      brokerComplianceEmail: "compliance@acme.example.com",
    });
    expect(result.redirectDomainTrusted).toBe(true);
    expect(result.requiresManualDomainVerification).toBe(false);
  });

  it("does not trust shared-domain redirects, even when broker and redirect match", () => {
    const zendesk = "mtalley." + "zendesk.com";
    const result = classifyBrokerReply(`Please send your request to privacy@${zendesk}`, {
      brokerComplianceEmail: `support@${zendesk}`,
    });
    expect(result.redirectDomainTrusted).toBe(false);
    expect(result.requiresManualDomainVerification).toBe(true);
  });

  it("does not trust a Gmail redirect", () => {
    const gmail = "gmail" + ".com";
    const result = classifyBrokerReply(`Please send your request to redirect@${gmail}`, {
      brokerComplianceEmail: `broker@${gmail}`,
    });
    expect(result.redirectDomainTrusted).toBe(false);
    expect(result.requiresManualDomainVerification).toBe(true);
  });

  it("does not classify a redirect to the broker's exact current address as moved", () => {
    expect(classifyBrokerReply("Send your request to privacy@broker.example.com", {
      brokerComplianceEmail: "privacy@broker.example.com",
    }).category).not.toBe("moved");
  });

  it("classifies government ID demands and recommends refuse_id initially", () => {
    const result = classifyBrokerReply("Please provide a government ID to verify your request.");
    expect(result.category).toBe("wants_id");
    expect(result.recommendedFollowUp).toBe("refuse_id");
    expect(result.isRefusalOrPushback).toBe(true);
  });

  it("recognizes driver's license, passport, state ID, photo ID, and notarized affidavit demands", () => {
    for (const text of ["Send a driver's license.", "Provide your passport.", "We require a state ID.", "Attach photo ID.", "Return a notarized affidavit."]) {
      expect(classifyBrokerReply(text).category).toBe("wants_id");
    }
  });

  it("does not treat negated ID requirements as demands", () => {
    for (const text of ["We do not require a government ID.", "No ID is needed.", "Proceed without providing photo ID."]) {
      expect(classifyBrokerReply(text).category).not.toBe("wants_id");
    }
  });

  it("classifies excess personal detail demands", () => {
    for (const text of ["Please provide your date of birth.", "We need your DOB.", "Send your SSN.", "Provide your social security number.", "We need your full street address.", "Attach a utility bill.", "Provide your phone number."]) {
      expect(classifyBrokerReply(text).category).toBe("wants_details");
    }
  });

  it("does not treat negated personal detail requests as demands", () => {
    expect(classifyBrokerReply("Do not send your SSN or DOB.").category).not.toBe("wants_details");
  });

  it("escalates repeated ID or detail pushback to a final notice", () => {
    expect(classifyBrokerReply("Please provide photo ID", { priorRefusalCount: 1 }).recommendedFollowUp).toBe("final_notice");
    expect(classifyBrokerReply("Please provide your phone number", { priorRefusalCount: 2 }).recommendedFollowUp).toBe("final_notice");
  });

  it("classifies requests to click a confirmation link and provides a warning", () => {
    const result = classifyBrokerReply("Click the link to confirm your request.");
    expect(result.category).toBe("click_link");
    expect(result.linkWarning).toContain("never clicks email links automatically");
  });

  it("recognizes verification-by-click and URL confirmation instructions", () => {
    expect(classifyBrokerReply("Verify your email by clicking the button.").category).toBe("click_link");
    expect(classifyBrokerReply("Confirm your request at https://broker.example.com/confirm").category).toBe("click_link");
  });

  it("classifies a direction to use an opt-out form or privacy portal", () => {
    for (const text of ["Please use our opt-out form.", "Submit your request through our online portal.", "We only accept requests via our web form."]) {
      expect(classifyBrokerReply(text).category).toBe("use_form");
    }
  });

  it("classifies a denial as refused and recommends a final notice", () => {
    const result = classifyBrokerReply("Your request has been denied because this information is publicly available and exempt.");
    expect(result.category).toBe("refused");
    expect(result.recommendedFollowUp).toBe("final_notice");
    expect(result.isRefusalOrPushback).toBe(true);
  });

  it("classifies inability or refusal to process", () => {
    expect(classifyBrokerReply("We are unable to fulfill this request.").category).toBe("refused");
    expect(classifyBrokerReply("We cannot process your request.").category).toBe("refused");
    expect(classifyBrokerReply("We decline your deletion request.").category).toBe("refused");
  });

  it("classifies no matching records", () => {
    for (const text of ["We found no records matching you.", "There is no matching listing.", "We do not hold any personal information about you."]) {
      expect(classifyBrokerReply(text).category).toBe("no_record");
    }
  });

  it("does not confuse an unlocated request with no person record", () => {
    for (const text of ["There is no record of your request.", "We cannot locate your request.", "Your request was not found yet."]) {
      expect(classifyBrokerReply(text).category).not.toBe("no_record");
    }
  });

  it("classifies completed deletion and uses the required cautious summary", () => {
    const result = classifyBrokerReply("Your information has been deleted.");
    expect(result.category).toBe("done_claimed");
    expect(result.summary).toBe("Broker claims your record was removed — not yet independently verified. Re-run search to confirm.");
  });

  it("recognizes removed, suppressed, and completed opt-out records", () => {
    expect(classifyBrokerReply("Your record has been removed.").category).toBe("done_claimed");
    expect(classifyBrokerReply("Your listing has been suppressed.").category).toBe("done_claimed");
    expect(classifyBrokerReply("Your opt-out request is complete.").category).toBe("done_claimed");
  });

  it("does not claim completion for future, conditional, or negated deletion", () => {
    for (const text of ["Once deleted, we will notify you.", "We will notify you when removed.", "We have not deleted your record.", "Your record is not yet removed.", "Your record cannot be deleted."]) {
      expect(classifyBrokerReply(text).category).not.toBe("done_claimed");
    }
  });

  it("classifies acknowledgements and extracts broker ticket IDs", () => {
    const result = classifyBrokerReply("We have received your request. Ticket #12345 is open.");
    expect(result.category).toBe("received");
    expect(result.brokerTicketId).toBe("12345");
  });

  it("extracts case, request, and reference IDs", () => {
    expect(classifyBrokerReply("Case ID: ABC-99").brokerTicketId).toBe("ABC-99");
    expect(classifyBrokerReply("Request #REQ-123").brokerTicketId).toBe("REQ-123");
    expect(classifyBrokerReply("Reference number: XY-778").brokerTicketId).toBe("XY-778");
  });

  it("does not mistake an OptOutOS req-hex reference for a broker ticket", () => {
    expect(classifyBrokerReply("We have received request req-deadbeef.").brokerTicketId).toBeUndefined();
  });

  it("recognizes review timelines and thank-you acknowledgements", () => {
    expect(classifyBrokerReply("Thank you for contacting our privacy team.").category).toBe("received");
    expect(classifyBrokerReply("We are currently reviewing your request and will respond within 30 days.").category).toBe("received");
  });

  it("falls back to unclear for unrecognized text", () => {
    expect(classifyBrokerReply("Hello, we received your newsletter preference.").category).toBe("unclear");
  });

  it("does not misclassify negated denial statements as refused", () => {
    const result = classifyBrokerReply(
      "We have not denied your request; we have received your privacy request and it remains under review.",
    );
    expect(result.category).toBe("received");
    expect(result.isRefusalOrPushback).toBe(false);
    expect(result.recommendedFollowUp).toBeNull();
  });

  it("uses pushback flags and no follow-up on unrelated categories", () => {
    const result = classifyBrokerReply("We have received your request.");
    expect(result.isRefusalOrPushback).toBe(false);
    expect(result.recommendedFollowUp).toBeNull();
  });
});

describe("stripQuotedReply", () => {
  it("strips quoted lines and keeps the new reply", () => {
    expect(stripQuotedReply("We received your request.\n> Please delete my data.\n> More old text")).toBe("We received your request.");
  });

  it("strips an On ... wrote header and everything below it", () => {
    expect(stripQuotedReply("Thanks, we are reviewing this.\nOn Monday, someone wrote:\nold quoted content")).toBe("Thanks, we are reviewing this.");
  });

  it("strips an Original Message separator", () => {
    expect(stripQuotedReply("Your ticket is open.\n----- Original Message -----\nold text")).toBe("Your ticket is open.");
  });

  it("strips From headers only when followed by a sent/date/subject header", () => {
    expect(stripQuotedReply("Received.\nFrom: sender@example.com\nSent: Monday\nold text")).toBe("Received.");
    expect(stripQuotedReply("From: a normal sentence\nWe will review this.")).toContain("We will review this.");
  });

  it("falls back to trimmed input when stripping would empty the reply", () => {
    expect(stripQuotedReply("> only quoted content\n> still quoted")).toBe("> only quoted content\n> still quoted");
  });

  it("truncates before classification and quote stripping", () => {
    const oversized = "x".repeat(MAX_REPLY_CHARS) + "\nYour information has been deleted.";
    expect(stripQuotedReply(oversized)).toHaveLength(MAX_REPLY_CHARS);
    expect(classifyBrokerReply(oversized).category).not.toBe("done_claimed");
  });
});
