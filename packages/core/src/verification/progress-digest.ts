import { buildHouseholdDashboard } from "../dashboard/summary.js";
import type { RegulatorComplaintPacket } from "../email/cppa-compliance.js";
import { summarizeHouseholdCompliance } from "../email/cppa-compliance.js";
import { assertNoPiiInMcpOutput } from "../mcp/pii-boundary.js";
import type { BrokerVerificationRecord, Household } from "../people/types.js";

export interface ZeroPiiProgressDigest {
  schemaVersion: 1;
  generatedAt: string;
  peopleCount: number;
  activeTierABrokersCount: number;
  excludedBrokersCount: number;
  totals: {
    removedOrClear: number;
    verifiedGone: number;
    cascadeCovered: number;
    reappearedAlerts: number;
    stillListedAlerts: number;
    inProgress: number;
    needsYou: number;
    overdueDeadlines: number;
    dueChecks: number;
    activeEmailRequests: number;
    coveragePct: number;
    resolvedPct: number;
  };
  compliance: {
    californiaResidentsCount: number;
    dropSubmittedCount: number;
    overdueAckCount: number;
    overdueOptOutCount: number;
    overdueDeletionCount: number;
    activeDropCycleDays: 45 | 30;
  };
  needsYouByCategory: Record<string, number>;
  needsYouBySeverity: Record<string, number>;
  /** Strictly non-PII top alert broker IDs (never names, emails, or URLs). */
  reappearedBrokerIds: string[];
  stillListedBrokerIds: string[];
  markdown: string;
}

export interface BuildProgressDigestOptions {
  tierABrokerIds?: readonly string[];
  recheckIntervalDays?: number;
  now?: Date;
}

/**
 * Generates a strictly zero-PII household privacy posture digest (JSON +
 * Markdown) suitable for automated notifications, Tier 1 MCP, and periodic
 * reviews. Explicitly verified against `assertMcpPayloadIsPiiFree()` before
 * returning so zero household PII can ever leak.
 */
export function buildZeroPiiProgressDigest(
  household: Household,
  options: BuildProgressDigestOptions = {},
): ZeroPiiProgressDigest {
  const now = options.now ?? new Date();
  const dashboard = buildHouseholdDashboard(household, {
    tierABrokerIds: options.tierABrokerIds,
    recheckIntervalDays: options.recheckIntervalDays,
    now,
  });
  const compliance = summarizeHouseholdCompliance(household, now);

  let verifiedGone = 0;
  let cascadeCovered = 0;
  let reappearedAlerts = 0;
  let stillListedAlerts = 0;
  const reappearedBrokerSet = new Set<string>();
  const stillListedBrokerSet = new Set<string>();

  for (const person of household.people) {
    for (const [brokerId, entry] of Object.entries(person.brokerRunHistory)) {
      const state = entry.verification?.state;
      if (state === "verified_gone") verifiedGone += 1;
      else if (state === "cascade_covered") cascadeCovered += 1;
      else if (state === "reappeared") {
        reappearedAlerts += 1;
        reappearedBrokerSet.add(brokerId);
      } else if (state === "still_listed") {
        stillListedAlerts += 1;
        stillListedBrokerSet.add(brokerId);
      }
    }
  }

  const reappearedBrokerIds = [...reappearedBrokerSet].sort((a, b) => a.localeCompare(b));
  const stillListedBrokerIds = [...stillListedBrokerSet].sort((a, b) => a.localeCompare(b));

  const mdLines: string[] = [
    "# Abrogare Household Privacy Digest (Zero-PII)",
    "",
    `- **Generated:** \`${dashboard.generatedAt}\``,
    `- **Tracked Household Profiles:** ${dashboard.peopleCount}`,
    `- **Active Tier A Brokers:** ${dashboard.activeTierABrokersCount} (${dashboard.excludedBrokersCount} excluded)`,
    "",
    "## Removal & Verification Progress",
    "",
    `- **Coverage:** ${dashboard.pipeline.coveragePct}% (${dashboard.pipeline.resolvedPct}% resolved)`,
    `- **Removed / Clear:** ${dashboard.pipeline.removedOrClear}`,
    `- **Independently Verified Gone:** ${verifiedGone}`,
    `- **Cascade-Covered Sister Brands:** ${cascadeCovered}`,
    `- **In Progress:** ${dashboard.pipeline.inProgress}`,
    `- **Needs Action:** ${dashboard.totals.needsYou}`,
    `- **Reappeared Alerts (Critical):** ${reappearedAlerts}${reappearedBrokerIds.length > 0 ? ` (${reappearedBrokerIds.join(", ")})` : ""}`,
    `- **Still Listed After Claim (High):** ${stillListedAlerts}${stillListedBrokerIds.length > 0 ? ` (${stillListedBrokerIds.join(", ")})` : ""}`,
    `- **Overdue Statutory Deadlines:** ${dashboard.totals.overdueDeadlines}`,
    `- **Due Re-Checks:** ${dashboard.totals.dueChecks}`,
    "",
    "## Statutory Compliance Snapshot",
    "",
    `- **Active Email Requests:** ${dashboard.totals.activeEmailRequests}`,
    `- **California Residents Tracked:** ${compliance.californiaResidentsCount} (DROP submitted: ${compliance.dropSubmittedCount}; active cycle: ${compliance.activeDropCycleDays} days)`,
    `- **Overdue Receipt Acknowledgements:** ${compliance.overdueAckCount}`,
    `- **Overdue Opt-Out Deadlines:** ${compliance.overdueOptOutCount}`,
    `- **Overdue Deletion Deadlines:** ${compliance.overdueDeletionCount}`,
    "",
  ];

  const digest: ZeroPiiProgressDigest = {
    schemaVersion: 1,
    generatedAt: dashboard.generatedAt,
    peopleCount: dashboard.peopleCount,
    activeTierABrokersCount: dashboard.activeTierABrokersCount,
    excludedBrokersCount: dashboard.excludedBrokersCount,
    totals: {
      removedOrClear: dashboard.pipeline.removedOrClear,
      verifiedGone,
      cascadeCovered,
      reappearedAlerts,
      stillListedAlerts,
      inProgress: dashboard.pipeline.inProgress,
      needsYou: dashboard.totals.needsYou,
      overdueDeadlines: dashboard.totals.overdueDeadlines,
      dueChecks: dashboard.totals.dueChecks,
      activeEmailRequests: dashboard.totals.activeEmailRequests,
      coveragePct: dashboard.pipeline.coveragePct,
      resolvedPct: dashboard.pipeline.resolvedPct,
    },
    compliance,
    needsYouByCategory: { ...dashboard.needsYouByCategory },
    needsYouBySeverity: { ...dashboard.needsYouBySeverity },
    reappearedBrokerIds,
    stillListedBrokerIds,
    markdown: mdLines.join("\n"),
  };

  assertNoPiiInMcpOutput(digest, household);
  return digest;
}

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface RenderRegulatorHtmlOptions {
  /** Optional independent re-scan verification record to embed as proof of non-compliance / reappearance. */
  verification?: BrokerVerificationRecord;
}

/**
 * Renders a standalone, zero-CDN, print-to-PDF HTML Regulator Complaint Packet
 * from a `RegulatorComplaintPacket` with strict HTML escaping on every dynamic
 * field. Includes primary state/federal regulator info plus FTC companion
 * filing guidance (`https://reportfraud.ftc.gov/`) and independent re-scan
 * verification proof when present.
 */
export function renderRegulatorComplaintHtml(
  packet: RegulatorComplaintPacket,
  options?: RenderRegulatorHtmlOptions,
): string {
  const j = packet.json;
  const v = options?.verification;
  const e = (val: string | number | null | undefined): string =>
    val === null || val === undefined ? "<em>None</em>" : escapeHtml(String(val));

  const deadlineStatus = (dueAt: string | null, overdue: boolean): string => {
    if (!dueAt) return "<td>N/A</td><td>—</td>";
    const badge = overdue
      ? '<span class="badge badge-overdue">OVERDUE</span>'
      : '<span class="badge badge-ok">Within window</span>';
    return `<td><code>${escapeHtml(dueAt)}</code></td><td>${badge}</td>`;
  };

  const verificationSection = v
    ? `
    <section>
      <h2>Independent Re-Scan Verification Proof</h2>
      <table>
        <tbody>
          <tr><th>Verification State</th><td><code>${e(v.state)}</code></td></tr>
          <tr><th>Last Verified At</th><td><code>${e(v.verifiedAt)}</code></td></tr>
          <tr><th>Verification Runs</th><td>${e(v.verificationCount)}</td></tr>
          <tr><th>Reappearance Count</th><td>${e(v.reappearanceCount)}</td></tr>
          ${v.verifiedGoneAt ? `<tr><th>Previously Verified Gone</th><td><code>${e(v.verifiedGoneAt)}</code></td></tr>` : ""}
          ${v.reappearedAt ? `<tr><th>Reappeared At</th><td><code>${e(v.reappearedAt)}</code></td></tr>` : ""}
          ${v.proofSha256 ? `<tr><th>Encrypted Proof Artifact SHA-256</th><td><code>${e(v.proofSha256)}</code></td></tr>` : ""}
        </tbody>
      </table>
    </section>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Privacy Regulator Complaint Evidence Packet — ${escapeHtml(j.requestRef)}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #111827; max-width: 860px; margin: 24px auto; padding: 0 20px; line-height: 1.5; }
    header { border-bottom: 2px solid #111827; padding-bottom: 12px; margin-bottom: 20px; }
    h1 { font-size: 1.45rem; margin: 0 0 6px; }
    h2 { font-size: 1.1rem; margin: 20px 0 8px; border-bottom: 1px solid #d1d5db; padding-bottom: 4px; }
    .meta { font-size: 0.9rem; color: #374151; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; font-size: 0.92rem; }
    th, td { text-align: left; padding: 6px 8px; border: 1px solid #d1d5db; vertical-align: top; }
    th { background: #f3f4f6; width: 34%; font-weight: 600; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.86em; word-break: break-all; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 4px; font-size: 0.78rem; font-weight: 700; }
    .badge-overdue { background: #fee2e2; color: #991b1b; }
    .badge-ok { background: #dcfce7; color: #166534; }
    .notice { background: #f9fafb; border-left: 4px solid #374151; padding: 10px 12px; font-size: 0.88rem; }
    @media print { body { margin: 0; max-width: none; } }
  </style>
</head>
<body>
  <header>
    <h1>Privacy Regulator Enforcement Evidence Packet (<code>${escapeHtml(j.requestRef)}</code>)</h1>
    <div class="meta">
      Generated: <code>${escapeHtml(j.generatedAt)}</code> ·
      Privacy Mode: <strong>${j.redacted ? "Redacted (consumer PII omitted)" : "Consumer filing copy (minimal name, city/state, and contact email)"}</strong>
    </div>
  </header>

  <section>
    <h2>Filing Authorities &amp; Statutory Basis</h2>
    <table>
      <tbody>
        <tr><th>Jurisdiction</th><td>${e(j.jurisdiction.label)} — ${e(j.jurisdiction.statuteName)}</td></tr>
        <tr><th>Statutory Citations</th><td>${e(j.jurisdiction.citation)}</td></tr>
        <tr><th>Primary Regulator</th><td>${e(j.regulator.name)} — <code>${e(j.regulator.url)}</code></td></tr>
        ${j.regulator.dropPortalUrl ? `<tr><th>California DROP Portal</th><td><code>${e(j.regulator.dropPortalUrl)}</code></td></tr>` : ""}
        <tr><th>Federal Companion Filing (FTC)</th><td>Federal Trade Commission (deceptive or unfair privacy/opt-out practices under FTC Act § 5) — <code>https://reportfraud.ftc.gov/</code></td></tr>
      </tbody>
    </table>
  </section>

  <section>
    <h2>Target Data Broker</h2>
    <table>
      <tbody>
        <tr><th>Broker Name</th><td>${e(j.broker.brokerName)}</td></tr>
        <tr><th>Broker ID</th><td><code>${e(j.broker.brokerId)}</code></td></tr>
        <tr><th>Legal Entity</th><td>${e(j.broker.legalEntityName)}</td></tr>
        <tr><th>Compliance Email</th><td>${j.broker.complianceEmail ? `<code>${escapeHtml(j.broker.complianceEmail)}</code>` : "<em>None</em>"}</td></tr>
        ${j.broker.cppaBrokerId ? `<tr><th>CA CPPA Registry ID</th><td><code>${e(j.broker.cppaBrokerId)}</code></td></tr>` : ""}
      </tbody>
    </table>
  </section>

  <section>
    <h2>Request &amp; Delivery Record</h2>
    <table>
      <tbody>
        <tr><th>Request Reference</th><td><code>${e(j.requestRef)}</code></td></tr>
        <tr><th>Current State</th><td><code>${e(j.request.state)}</code></td></tr>
        <tr><th>Sent At</th><td><code>${e(j.request.sentAt)}</code></td></tr>
        <tr><th>Last Updated</th><td><code>${e(j.request.lastUpdatedAt)}</code></td></tr>
        <tr><th>Transport</th><td><code>${e(j.request.transport ?? "unspecified")}</code></td></tr>
        <tr><th>Outbound RFC 5322 Message-ID</th><td>${j.request.messageId ? `<code>${escapeHtml(j.request.messageId)}</code>` : "<em>Redacted / Not recorded</em>"}</td></tr>
        <tr><th>Broker Ticket ID</th><td>${j.request.brokerTicketId ? `<code>${escapeHtml(j.request.brokerTicketId)}</code>` : "<em>Redacted / None</em>"}</td></tr>
        <tr><th>Logged Refusals</th><td>${e(j.request.refusalCount)}</td></tr>
      </tbody>
    </table>
  </section>

  <section>
    <h2>Statutory Deadline Audit</h2>
    <table>
      <thead>
        <tr><th>Statutory Milestone</th><th>Deadline (UTC)</th><th>Status</th></tr>
      </thead>
      <tbody>
        <tr><td>Receipt Confirmation (10 business days, 11 CCR § 7021(a))</td>${deadlineStatus(j.deadlines.confirmReceiptDueAt, j.deadlines.ackOverdue)}</tr>
        <tr><td>Opt-Out of Sale/Sharing (15 business days, 11 CCR § 7026(f))</td>${deadlineStatus(j.deadlines.optOutDueAt, j.deadlines.optOutOverdue)}</tr>
        <tr><td>Primary Deletion Deadline</td>${deadlineStatus(j.deadlines.deletionDueAt, j.deadlines.deletionOverdue)}</tr>
      </tbody>
    </table>
  </section>

  ${verificationSection}

  <section>
    <h2>Consumer &amp; Authorization Record</h2>
    <table>
      <tbody>
        <tr><th>Authorization Capacity</th><td><code>${e(j.consumer.authorizationRole)}</code></td></tr>
        <tr><th>Consumer Name</th><td>${e(j.consumer.fullName)}</td></tr>
        <tr><th>City / State</th><td>${e(j.consumer.cityState)}</td></tr>
        <tr><th>Reply Contact Email</th><td>${j.consumer.contactEmail ? `<code>${escapeHtml(j.consumer.contactEmail)}</code>` : "<em>Omitted</em>"}</td></tr>
      </tbody>
    </table>
  </section>

  <div class="notice">
    Prepared locally by Abrogare (zero-telemetry, FOSS). Print to PDF from your browser (Ctrl+P / Cmd+P) to attach to regulator complaint portals.
  </div>
</body>
</html>`;
}
