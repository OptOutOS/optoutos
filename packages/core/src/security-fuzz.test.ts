import * as cheerio from "cheerio";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  buildObservedFormProfile,
  buildObservedRemovalTarget,
  toBrokerReplyContact,
} from "./brokers/anti-enrichment.js";
import { classifyInfoTracerPage } from "./brokers/infotracer.js";
import { validateLocalSolverUrl } from "./people/settings.js";
import { serializeVerifiedEncryptedSyncEnvelope } from "./sync/sync-transports.js";
import type { SyncEnvelopeV1 } from "./sync/e2ee-envelope.js";
import { verifyConfirmationLinkSafety } from "./verification/confirmation-link.js";

/**
 * Property-based security fuzzing suite (`fast-check`).
 *
 * Exercises untrusted-input boundaries with randomized adversarial inputs to
 * enforce fail-closed invariants and satisfy OpenSSF Best Practices
 * (`dynamic_analysis`) and OpenSSF Scorecard (`Fuzzing`) requirements.
 */
describe("property-based security fuzzing (fast-check)", () => {
  it("verifyConfirmationLinkSafety never accepts non-HTTPS, credentialed, IP-literal, or foreign-domain URLs", () => {
    const policy = {
      allowedUrls: ["https://www.spokeo.com/optout"],
    };

    fc.assert(
      fc.property(fc.string({ maxLength: 256 }), (raw: string) => {
        const res = verifyConfirmationLinkSafety(raw, policy);
        if (res.safeToVisit) {
          const parsed = new URL(res.url);
          expect(parsed.protocol).toBe("https:");
          expect(parsed.username).toBe("");
          expect(parsed.password).toBe("");
          expect(res.domainTrusted).toBe(true);
          expect(res.registrableDomain).toBe("spokeo.com");
          expect(
            parsed.hostname === "spokeo.com" || parsed.hostname.endsWith(".spokeo.com"),
          ).toBe(true);
        }
      }),
      { numRuns: 300 },
    );

    // Explicitly fuzz adversarial scheme, userinfo, and host confusion payloads
    fc.assert(
      fc.property(
        fc.constantFrom(
          "http://",
          "javascript:",
          "data:",
          "file://",
          "ftp://",
          "https://user:pass@",
        ),
        fc.string({ minLength: 1, maxLength: 80 }),
        (prefix: string, suffix: string) => {
          const res = verifyConfirmationLinkSafety(`${prefix}${suffix}`, policy);
          expect(res.safeToVisit).toBe(false);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("validateLocalSolverUrl fails closed on non-HTTP(S) schemes, credentials, and public external hosts", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (raw: string) => {
        const res = validateLocalSolverUrl(raw);
        if (res.ok) {
          const parsed = new URL(res.url);
          expect(["http:", "https:"]).toContain(parsed.protocol);
          expect(parsed.username).toBe("");
          expect(parsed.password).toBe("");
        }
      }),
      { numRuns: 300 },
    );

    fc.assert(
      fc.property(
        fc.constantFrom(
          "https://evil.example.com:8191",
          "http://169.254.169.254/latest/meta-data",
          "file:///etc/passwd",
          "javascript:alert(1)",
          "http://user:pass@127.0.0.1:8191",
        ),
        fc.string({ maxLength: 40 }),
        (base: string, tail: string) => {
          const res = validateLocalSolverUrl(`${base}/${encodeURIComponent(tail)}`);
          expect(res.ok).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("buildObservedRemovalTarget and buildObservedFormProfile never fabricate fields absent from SearchCandidate", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 40 }),
        fc.option(fc.string({ minLength: 1, maxLength: 60 }), { nil: undefined }),
        fc.option(fc.string({ minLength: 1, maxLength: 40 }), { nil: undefined }),
        fc.option(fc.string({ minLength: 1, maxLength: 10 }), { nil: undefined }),
        fc.string({ minLength: 8, maxLength: 30 }),
        (
          candidateId: string,
          observedName: string | undefined,
          observedCity: string | undefined,
          observedState: string | undefined,
          unlistedVaultCanary: string,
        ) => {
          const candidate = {
            candidateId,
            observedName,
            observedCity,
            observedState,
            profileUrl: "javascript:alert(1)",
            rawSnippet: "fixture",
          };
          const reply = toBrokerReplyContact("alias@example.com");

          const target = buildObservedRemovalTarget(candidate, reply, {
            allowedProfileHosts: ["spokeo.com"],
          });
          // Unsafe javascript: profileUrl must always be stripped
          expect(target.profileUrl).toBeUndefined();
          expect(target.replyContact).toBe(reply);

          const formProfile = buildObservedFormProfile(candidate, reply);
          // Unlisted vault data is structurally impossible to inject when absent from candidate
          const serialized = JSON.stringify({ target, formProfile });
          if (
            !candidateId.includes(unlistedVaultCanary) &&
            !(observedName ?? "").includes(unlistedVaultCanary) &&
            !(observedCity ?? "").includes(unlistedVaultCanary) &&
            !(observedState ?? "").includes(unlistedVaultCanary) &&
            !reply.includes(unlistedVaultCanary)
          ) {
            expect(serialized).not.toContain(unlistedVaultCanary);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("serializeVerifiedEncryptedSyncEnvelope rejects malformed, non-base64, or plaintext envelopes fail-closed", () => {
    fc.assert(
      fc.property(
        fc.record({
          format: fc.string({ maxLength: 40 }),
          deviceId: fc.string({ maxLength: 40 }),
          revision: fc.integer({ min: -5, max: 5 }),
          parentRevision: fc.integer({ min: -5, max: 5 }),
          updatedAt: fc.string({ maxLength: 40 }),
          plaintextLeak: fc.string({ minLength: 1, maxLength: 40 }),
        }),
        (badEnvelope: Record<string, unknown>) => {
          expect(() =>
            serializeVerifiedEncryptedSyncEnvelope(badEnvelope as unknown as SyncEnvelopeV1),
          ).toThrow();
        },
      ),
      { numRuns: 200 },
    );
  });

  it("broker HTML parsers (Cheerio / css-what v8 and InfoTracer classifier) never throw on arbitrary fuzzed HTML", () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 500 }),
        fc.constantFrom(200, 403, 429, 500, 503),
        (html: string, status: number) => {
          const state = classifyInfoTracerPage(html, status);
          expect([
            "rate_limited",
            "aws_waf",
            "search_form",
            "zero_results",
            "results_or_unknown",
          ]).toContain(state);

          // Verify patched css-what >= 8.1.0 handles complex selectors safely under cheerio
          const $ = cheerio.load(html);
          const links = $("a[href], form#optoutform, table tr:not(.hidden)").length;
          expect(links).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 150 },
    );
  });
});
